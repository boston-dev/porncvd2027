"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomInt, randomUUID, createHash } = require("node:crypto");
const Entry = require("../models/GuestEntry");
const qr = require("./deposit-qr.json");
const contract = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const transfer = "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const sha = x => createHash("sha256").update(x).digest();
function hex(address) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) throw Error("address");
  let n=0n;
  for(const ch of address) n=n*58n+BigInt("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(ch));
  const b=Buffer.from(n.toString(16),"hex");
  if(b.length!==25 || b[0]!==65 || !sha(sha(b.subarray(0,21))).subarray(0,4).equals(b.subarray(21))) throw Error("checksum");
  return b.subarray(1,21).toString("hex");
}
function config(){
  const c=JSON.parse(fs.readFileSync(path.join(__dirname,"../tron.json"),"utf8").replace(/^\uFEFF/,""));
  hex(c.walletAddress);
  if(c.network!=="TRC20" || !c.tronGridApiKey || !Number.isInteger(c.orderExpireMinutes) ||
     c.orderExpireMinutes<5 || c.orderExpireMinutes>120 || !Number.isInteger(c.checkIntervalSeconds) ||
     c.checkIntervalSeconds<10 || c.checkIntervalSeconds>300) throw Error("config");
  return c;
}
async function grid(c,route,body){
  const res=await fetch("https://api.trongrid.io"+route,{
    method:body?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(10000),
    headers:{"TRON-PRO-API-KEY":c.tronGridApiKey,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined
  });
  if(!res.ok) throw Error("grid");
  return res.json();
}
function service(Model=Entry, read=config, query=grid) {
  let indexes, timer, healthy=0, running;
  const ready=()=> indexes ||= Model.createIndexes().catch(e=>{indexes=null;throw e;});
  const publicOrder=o=>o && ({id:o.eventId,amount:(o.micros/1e6).toFixed(6),address:o.wallet,
    qr:qr.address===o.wallet?qr.rows:undefined,
    expiresAt:o.expiresAt,status:o.kind,txId:o.txId,serverTime:Date.now()});
  async function status(account,id){
    if(id && !/^[a-f0-9-]{36}$/.test(id)) return null;
    const filter=id?{account,eventId:id,wallet:{$exists:true}}:{activeAccount:account};
    return publicOrder(await Model.findOne(filter).lean());
  }
  async function create(account,amount){
    if(typeof amount!=="string" || !/^[1-9]\d{1,2}(\.\d{1,2})?$/.test(amount)) throw Error("amount");
    const [whole,fraction=""]=amount.split(".");
    const cents=Number(whole)*100+Number(fraction.padEnd(2,"0"));
    if(cents<1000 || cents>50000) throw Error("amount");
    const c=read();
    if(c.enabled!==true) throw Error("disabled");
    await ready();
    // Keep old orders eligible for settlement if payment was sent before expiry.
    await Model.updateOne({activeAccount:account,kind:"pending",expiresAt:{$lte:new Date()}},{$unset:{activeAccount:1}});
    const current=await status(account);
    if(current){
      if(current.address!==c.walletAddress) throw Error("wallet");
      return current;
    }
    if(Date.now()-healthy>60000) await scan(true);
    if(Date.now()-healthy>60000) throw Error("offline");
    const openedAt=new Date();
    const expiresAt=new Date(+openedAt+c.orderExpireMinutes*60000);
    const wallet=c.walletAddress;
    for(let i=0;i<12;i++){
      // Never reuse an exact amount for this wallet, including expired orders.
      const micros=cents*10000+randomInt(1,10000);
      try {
        return publicOrder(await Model.create({account,activeAccount:account,eventId:randomUUID(),
          kind:"pending",wallet,micros,amountKey:wallet+":"+micros,openedAt,expiresAt}));
      } catch(e) {
        if(e.code!==11000) throw e;
        const other=await status(account);
        if(other) return other;
      }
    }
    throw Error("busy");
  }
  async function settle(c,tx){
    if(tx.type!=="Transfer" || tx.to!==c.walletAddress || tx.from===tx.to ||
       tx.token_info?.address!==contract || tx.token_info.decimals!==6 ||
       !/^[0-9a-f]{64}$/.test(tx.transaction_id) || !/^\d{1,10}$/.test(tx.value) ||
       !Number.isSafeInteger(tx.block_timestamp)) return;
    const when=new Date(tx.block_timestamp);
    const filter={kind:"pending",wallet:c.walletAddress,micros:Number(tx.value),
      amountKey:tx.to+":"+tx.value,openedAt:{$lte:when},expiresAt:{$gt:when}};
    if(!await Model.exists(filter)) return;
    const info=await query(c,"/walletsolidity/gettransactioninfobyid",{value:tx.transaction_id});
    if(info.id!==tx.transaction_id || info.blockTimeStamp!==tx.block_timestamp ||
       info.receipt?.result!=="SUCCESS" || !info.log?.some(log=>log.address===hex(contract) &&
        log.topics?.[0]===transfer && log.topics[1]===hex(tx.from).padStart(64,"0") &&
        log.topics[2]===hex(tx.to).padStart(64,"0") && log.data===BigInt(tx.value).toString(16).padStart(64,"0"))) return;
    try {
      await Model.updateOne(filter,{$set:{kind:"credit",postedAt:when,txId:tx.transaction_id},$unset:{activeAccount:1}});
    } catch(err) {
      if(err.code!==11000 || !err.keyPattern?.txId) throw err;
      // Another scanner already settled this transaction. Keep checking other orders.
    }
  }
  async function poll(force){
    const c=read();
    await ready();
    const now=Date.now();
    await Model.updateMany({kind:"pending",activeAccount:{$exists:true},expiresAt:{$lte:new Date(now)}},{$unset:{activeAccount:1}});
    const oldest=await Model.findOne({kind:"pending",wallet:c.walletAddress}).sort({openedAt:1}).lean();
    if(!oldest && !force) return;
    const params=new URLSearchParams({only_confirmed:"true",only_to:"true",contract_address:contract,
      limit:"200",min_timestamp:String(oldest?+oldest.openedAt:now-60000),max_timestamp:String(now)});
    for(let page=0;page<100;page++){
      const result=await query(c,"/v1/accounts/"+c.walletAddress+"/transactions/trc20?"+params);
      if(!result.success || !Array.isArray(result.data)) throw Error("grid");
      for(const tx of result.data) await settle(c,tx);
      if(!result.meta?.fingerprint || !result.data.length) {
        healthy=Date.now();
        // Allow delayed confirmations and retry after outages before retiring an unpaid order.
        await Model.updateMany({kind:"pending",wallet:c.walletAddress,expiresAt:{$lte:new Date(now-3600000)}},{$set:{kind:"expired"}});
        return;
      }
      params.set("fingerprint",result.meta.fingerprint);
    }
    throw Error("pagination");
  }
  function scan(force=false){
    return running ||= poll(force).finally(()=>{running=null;});
  }
  async function check(account,id){
    const order=await status(account,id);
    if(!order || order.status!=="pending") return order;
    if(order.address!==read().walletAddress) throw Error("wallet");
    await scan(true);
    return status(account,order.id);
  }
  function start(){
    async function tick(){
      let delay=30;
      try {delay=read().checkIntervalSeconds;await scan();}
      catch {console.warn("[TRC20] 暂无法核验，请检查配置、数据库索引或 TronGrid");}
      timer=setTimeout(tick,delay*1000);
      timer.unref();
    }
    void tick();
  }
  function enabled(){try{return read().enabled===true;}catch{return false;}}
  return {create,status,check,scan,start,enabled};
}
module.exports={...service(),service};
