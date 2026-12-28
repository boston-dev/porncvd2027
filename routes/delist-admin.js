"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {randomBytes}=require("node:crypto");
const {rateLimit}=require("express-rate-limit");
function privatePath(){
  const file=path.resolve(__dirname,"../.delist-key");
  try{fs.writeFileSync(file,randomBytes(32).toString("hex"),{flag:"wx",mode:0o600});}
  catch(e){if(e.code!=="EEXIST") throw e;}
  const key=fs.readFileSync(file,"utf8").trim();
  if(!/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid .delist-key");
  return "/manage/removals/"+key;
}
module.exports=function admin(Entry=require("../models/GuestEntry"),User=require("../models/Customer"),Video=require("../models/Jav"),url=privatePath()){
  const router=require("express").Router({caseSensitive:true,strict:true});
  const service=require("../utils/delist")(Entry,Video);
  router.use("/manage/removals",rateLimit({windowMs:60000,limit:90}),(req,res,next)=>{
    res.set({"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow, noarchive",
      "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    if(req.originalUrl!==url || (!req.secure && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.get("host")))) return res.sendStatus(404);
    next();
  });
  router.get(url,(_,res)=>res.render("delist-admin"));
  router.post(url,async(req,res)=>{
    if(req.get("origin")!==req.protocol+"://"+req.get("host") || req.get("X-Removal-Admin")!=="1" ||
      !req.is("application/json") || (req.get("Sec-Fetch-Site") && req.get("Sec-Fetch-Site")!=="same-origin")) return res.sendStatus(403);
    const {action,record,page=1}=req.body||{};
    try{
      if(action==="restore"){
        if(typeof record!=="string" || !/^[a-f0-9]{24}$/.test(record)) return res.sendStatus(400);
        if(!await service.restore(record)) return res.sendStatus(409);
        return res.json({ok:true});
      }
      if(action!=="list" || !Number.isSafeInteger(page) || page<1 || page>1000000) return res.sendStatus(400);
      const query={kind:"debit",product:"delist"};
      const rows=await Entry.find(query).select("account item title micros postedAt restoredAt pendingDelist restoring +reportReason")
        .sort({postedAt:-1,_id:-1}).skip((page-1)*20).limit(21).lean();
      const users=await User.find({ledger:{$in:rows.map(r=>r.account)}}).select("_id ledger").lean();
      const ids=new Map(users.map(u=>[u.ledger,u._id]));
      res.json({more:rows.length>20,rows:rows.slice(0,20).map(({account,...row})=>({...row,guest:ids.get(account)||"—"}))});
    }catch{return res.sendStatus(503);}
  });
  return router;
};
if(require.main===module){
  require("dotenv").config({quiet:true});
  console.log("http://127.0.0.1:"+(process.env.PORT||4350)+privatePath());
}
