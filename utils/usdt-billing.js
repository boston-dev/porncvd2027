"use strict";
// One-time entitlements. Use only server-defined product names, resource IDs and integer micro-USDT.
function createBilling(Entry) {
  let indexes;
  function product(namespace,price){
    if(!/^[a-z][a-z0-9_-]{0,39}$/.test(namespace) || !Number.isSafeInteger(price) || price<=0) throw Error("product");
    function event(account,item){
      if(typeof account!=="string" || !/^[\w-]{1,128}$/.test(account) || typeof item!=="string" || !/^[\w-]{1,128}$/.test(item)) throw Error("item");
      return namespace==="delist" ? "delist:"+item : namespace+":"+account+":"+item;
    }
    async function owns(account,item){
      return !!await Entry.exists({account,kind:"debit",eventId:event(account,item)});
    }
    async function quote(account,item){
      // A concurrent debit reflected in the balance must also be visible to the entitlement check.
      const {balance}=await Entry.summary(account);
      const owned=await owns(account,item);
      return {owned,balance,price};
    }
    async function buy(account,item,title,reason,cycle){
      const eventId=event(account,item);
      const removal=namespace==="delist";
      if(removal && (!/^[a-f0-9]{24}$/.test(item) || typeof cycle!=="string" ||
          (cycle!=="" && !/^[a-f0-9]{24}$/.test(cycle)) || !reason?.trim())) throw Error("removal");
      const delistCycle=removal?item+":"+cycle:undefined;
      await (indexes ||= Entry.createIndexes().catch(e=>{indexes=null;throw e;}));
      // Unique debit slots serialize all products against the same append-only ledger.
      for(let i=0;i<8;i++){
        if(await owns(account,item)) return false;
        const {balance,debitCount}=await Entry.summary(account);
        if(balance<price){
          if(await owns(account,item)) return false;
          throw Error("funds");
        }
        try{
          const debit=await Entry.create({account,eventId,product:namespace,item,title,kind:"debit",micros:price,delistCycle,
            pendingDelist:namespace==="delist"?true:undefined,
            reportReason:namespace==="delist"?reason:undefined,
            video:namespace==="download"?item:undefined,debitSlot:account+":"+(debitCount+1)});
          return removal?debit._id:true;
        } catch(e){
          if(e.code!==11000) throw e;
          if(removal && await Entry.exists({$or:[{eventId},{delistCycle}]})) return false;
        }
      }
      throw Error("busy");
    }
    return {owns,quote,buy,price};
  }
  return {product,summary:account=>Entry.summary(account)};
}
module.exports={createBilling};
