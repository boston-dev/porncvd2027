"use strict";
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { randomBytes, createHmac, timingSafeEqual } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const ttl = 30 * 86400000;
const deposits = require("../utils/deposits");
const {PRICE,purchases}=require("../utils/purchases");
const media=require("../utils/paid-media");
const {paidRecord}=require("../utils/delist");
const Jav=require("../models/Jav");

function secret() {
  const file = path.join(__dirname, "..", ".download-secret");
  try { fs.writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 }); }
  catch (err) { if (err.code !== "EEXIST") throw err; }
  const key = fs.readFileSync(file);
  if (key.length !== 32) throw new Error("Invalid download secret");
  return key;
}

const derive = require("node:util").promisify(require("node:crypto").scrypt);
const random = () => randomBytes(24).toString("base64url");
let hashing = 0;
async function passwordHash(value, salt = random()) {
  if (hashing >= 2) throw Error("busy");
  hashing++;
  try {
    const bytes = await derive(value, salt, 32, {N:32768,r:8,p:3,maxmem:64*1024*1024});
    return salt + "." + bytes.toString("hex");
  } finally { hashing--; }
}
const equal = (a,b) => Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a),Buffer.from(b));

module.exports = function guestRouter(key = secret(), ledger = require("../models/GuestEntry"), User = require("../models/Customer")) {
  const router = express.Router();
  const sign = value => createHmac("sha256", key).update(value).digest("hex");
  const limiter = (limit, windowMs, extra={}) => rateLimit({windowMs,limit,legacyHeaders:false,standardHeaders:true,...extra});
  let emailIndex;
  const ensureIndex=()=>emailIndex ||= User.collection.createIndex({email:1},{unique:true,sparse:true}).catch(err=>{emailIndex=null;throw err;});
  const createLimit = limiter(5,3600000);
  const authLimit = limiter(10,600000);
  const perUser = limiter(10,600000,{keyGenerator:req=>req.body.guest,skipSuccessfulRequests:true});
  const base = "/api/download/";
  const paid=purchases(ledger);
  const delist=require("../utils/delist")(ledger,Jav);
  const reasonOf=body=>{
    const value=(body.reason||"").trim();
    return value.length<=120 && !/[\x00-\x09\x0b\x0c\x0e-\x1f]/.test(value)?value:"";
  };
  async function removalScope(raw,account,id,video){
    const last=await ledger.findOne({product:"delist",item:id,restoredAt:{$exists:true}}).sort({restoredAt:-1}).select("_id").lean();
    return ["delist",raw,account,id,delist.price,video.title,video.source,video.url,last?String(last._id):""];
  }
  router.get("/mp4-worker.mjs",(req,res,next)=>{
    res.set("Content-Security-Policy","default-src 'none'; script-src 'self'; connect-src "+media.origins.join(" "));
    next();
  });
  function auth(req){
    const name=req.secure?"__Host-download_guest":"local_download_guest";
    const raw=(req.headers.cookie||"").split(/;\s*/).find(v=>v.startsWith(name+"="))?.slice(name.length+1)||"";
    const session=/^([A-F0-9]{16})\.([\w-]{32})$/.exec(raw);
    const active=session && {_id:session[1],sessions:{$elemMatch:{hash:sign("session:"+session[2]),until:{$gt:new Date()}}}};
    return {name,raw,session,active};
  }
  // Cached detail pages retain only a video ID. A GET or a copied hash must never authorize spending.
  function ticket(scope,ms){
    const expires=Date.now()+ms;
    return expires+"."+sign(JSON.stringify([...scope,expires]));
  }
  function valid(value,scope){
    const parts=/^(\d{13})\.([a-f0-9]{64})$/.exec(value || "");
    return !!parts && +parts[1]>Date.now() && equal(parts[2],sign(JSON.stringify([...scope,+parts[1]])));
  }
  router.use(base,(req,res,next)=>{
    res.set({"Cache-Control":"private, no-store","CDN-Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex"});
    const local=/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.get("host"));
    if(req.method!=="POST" || (!req.secure && !local) ||
      req.get("origin")!==req.protocol+"://"+req.get("host") ||
      (req.get("Sec-Fetch-Site") && req.get("Sec-Fetch-Site")!=="same-origin") ||
      !req.is("application/json") || req.get("X-Download-Guest")!=="1") return res.sendStatus(403);
    if(!/^\/[a-z-]+$/.test(req.path) || !req.body || Array.isArray(req.body) ||
       Object.keys(req.body).length>10 || Object.values(req.body).some(v=>typeof v!=="string" || v.length>128)) return res.sendStatus(400);
    next();
  });
  router.post(base+"entry",limiter(90,60000),async(req,res)=>{
    const {video}=req.body;
    if(video!==undefined && !/^[a-f0-9]{24}$/.test(video)) return res.sendStatus(400);
    try {
      const {active}=auth(req);
      const user=active && await User.findOne(active).select("ledger").lean();
      const visible=!!(user && await ledger.exists({account:user.ledger,kind:"credit",micros:{$gt:0}}));
      if(!video) return res.json({visible});
      const rollout=process.env.DOWNLOAD_FREE_GUESTS;
      const enabled=!rollout || rollout==="*" || rollout.split(",").some(id=>id.trim()===user?._id);
      const owned=!!(enabled && user && await paid.owns(user.ledger,video));
      return res.json({visible,owned});
    } catch { return res.sendStatus(503); }
  });
  router.post(base+"delist-intent",limiter(20,60000),async(req,res)=>{
    const id=req.body.video,reason=reasonOf(req.body);
    if(!/^[a-f0-9]{24}$/.test(id||"") || !reason || req.body.price!==String(delist.price)) return res.sendStatus(400);
    try{
      const {active,raw}=auth(req);
      const user=active && await User.findOne(active).select("ledger").lean();
      if(!user) return res.json({loginRequired:true});
      const video=await Jav.findById(id).select("title disable source url").lean();
      if(!video || video.disable || !video.url || await ledger.exists(paidRecord(id))) return res.sendStatus(404);
      if((await ledger.summary(user.ledger)).balance<delist.price) return res.json({insufficient:true});
      const scope=await removalScope(raw,user.ledger,id,video);
      return res.json({intent:ticket([...scope,"report",reason],90000)});
    }catch{return res.sendStatus(503);}
  });
  router.post(base+"intent",limiter(20,60000),async(req,res)=>{
    if(typeof req.body.video!=="string" || !/^[a-f0-9]{24}$/.test(req.body.video)) return res.sendStatus(400);
    try {
      const {active,raw}=auth(req);
      const user=active && await User.findOne(active).select("ledger").lean();
      if(!user) return res.json({loginRequired:true,price:PRICE});
      const {owned,balance,price}=await paid.quote(user.ledger,req.body.video);
      if(req.body.freeOnly==="1" && !owned) return res.sendStatus(409);
      // The cached player only needs eligibility, never the account balance.
      if(!owned && balance<price) return res.json({insufficient:true,price});
      const intent=req.body.price===String(PRICE)?ticket(["intent",raw,req.body.video,PRICE],90000):"";
      return res.json({intent});
    } catch { return res.sendStatus(503); }
  });
  router.post(["/customer","/zh-CN/customer"],(req,res)=>{
    // Legacy forms from cached pages never initiate a charge on redirect.
    if(typeof req.body?.video!=="string" || !/^[a-f0-9]{24}$/.test(req.body.video)) return res.sendStatus(400);
    res.set("Cache-Control","no-store").redirect(303,req.path+"#download-"+req.body.video);
  });
  router.get(["/customer","/zh-CN/customer"],(req,res)=>{
    res.set({"Cache-Control":"private, no-store","Referrer-Policy":"same-origin",
      "Content-Security-Policy":"default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; connect-src 'self'; media-src blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      "Cross-Origin-Opener-Policy":"same-origin","X-Robots-Tag":"noindex"});
    res.render("customer",{isCN:req.path.startsWith("/zh-CN/")});
  });
  router.use(base,limiter(40,60000),(req,res,next)=>{
    const host=req.get("host"), origin=req.protocol+"://"+host;
    if(![origin+"/customer",origin+"/zh-CN/customer"].includes(req.get("referer"))) return res.sendStatus(403);
    next();
  });
  router.post([base+"login",base+"recover"],authLimit,(req,res,next)=>{
    if(!/^[A-F0-9]{16}$/.test(req.body.guest || "")) return res.sendStatus(401);
    next();
  },perUser);
  router.post(base+"create",createLimit);
  router.post(base+"deposit",limiter(12,3600000));
  router.post(base+"deposit-check",limiter(10,60000));
  router.post(base+"buy",limiter(15,60000));
  router.post(base+"bind",limiter(5,3600000));
  router.post(base+"recover",limiter(5,3600000));
  router.post([base+"bind",base+"recover"], (req,res,next)=>{
    const email=(req.body.email||"").trim().toLowerCase();
    if(!/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email)) return res.sendStatus(400);
    req.body.email=email;
    next();
  },limiter(4,3600000,{keyGenerator:req=>sign(req.path.toLowerCase()+":"+req.body.email)}));
  router.post(base+"change",authLimit);
  router.post(base+":action",async(req,res)=>{
    const action=req.params.action;
    const {name,raw,session,active}=auth(req);
    const options={httpOnly:true,secure:req.secure,sameSite:"strict",path:"/"};
    const token=random(), entry={hash:sign("session:"+token),until:new Date(Date.now()+ttl)};
    const issue=(guest,extra={})=>{
      res.cookie(name,guest+"."+token,{...options,maxAge:ttl});
      return res.json({guest,...extra});
    };
    const {guest,password,email,newPassword}=req.body;
    const deny=()=>res.sendStatus(401);
    try {
      if(action==="delist" || action==="delist-quote"){
        const id=req.body.video;
        if(!active || active._id!==guest) return deny();
        if(!/^[a-f0-9]{24}$/.test(id||"")) return res.sendStatus(400);
        const user=await User.findOne(active).select("ledger").lean();
        if(!user) return deny();
        const account=user.ledger,price=delist.price;
        const prior=await ledger.findOne(paidRecord(id)).lean();
        if(prior){
          if(prior.account!==account) return res.sendStatus(404);
          return res.json({done:!prior.pendingDelist,pending:!!prior.pendingDelist,charged:false,title:prior.title});
        }
        const video=await Jav.findById(id).select("title disable source url").lean();
        if(!video || video.disable || !video.url) return res.sendStatus(404);
        const scope=await removalScope(raw,account,id,video);
        const reason=reasonOf(req.body);
        if(action==="delist-quote"){
          const {balance}=await ledger.summary(account);
          const direct=!!reason && valid(req.body.intent,[...scope,"report",reason]);
          return res.json({price,balance,direct,title:video.title,authorization:balance>=price?ticket(scope,180000):""});
        }
        if(req.body.price!==String(price) || !valid(req.body.authorization,scope)) return res.sendStatus(409);
        if(!reason) return res.sendStatus(400);
        if(!valid(req.body.intent,[...scope,"report",reason])) return res.sendStatus(409);
        if(!await User.exists(active)) return deny();
        const record=await delist.buy(account,id,video.title,reason,scope.at(-1));
        if(!record) return res.sendStatus(409);
        try{if(!await delist.apply(id,record)) return res.status(202).json({charged:true,pending:true});}
        catch{return res.status(202).json({charged:true,pending:true});}
        return res.json({charged:true,done:true});
      }
      if(action==="buy" || action==="quote"){
        const id=req.body.video;
        if(!active || active._id!==guest) return deny();
        if(typeof id!=="string" || !/^[a-f0-9]{24}$/.test(id)) return res.sendStatus(400);
        const user=await User.findOne(active).lean();
        if(!user) return deny();
        const video=await Jav.findById(id).select("title disable source url").lean();
        if(!video || video.disable || !video.url) return res.sendStatus(404);
        const account=user.ledger;
        const url=media.source(video);
        if(await ledger.exists(paidRecord(id))) return res.sendStatus(404);
        if(!url) return res.sendStatus(422);
        const {owned,balance,price}=await paid.quote(account,id);
        const scope=["purchase",raw,account,id,price,video.source,video.url];
        if(action==="quote"){
          const direct=valid(req.body.intent,["intent",raw,id,price]);
          const authorization=owned || balance>=price?ticket(scope,180000):"";
          return res.json({owned,balance,price,title:video.title,direct,authorization});
        }
        if(req.body.price!==String(price)) return res.sendStatus(409);
        if(!owned && balance<price) return res.sendStatus(402);
        if(!valid(req.body.authorization,scope)) return res.sendStatus(409);
        if(!await User.exists(active)) return deny();
        const charged=await paid.buy(account,id,video.title);
        return res.json({charged,url,origins:media.origins});
      }
      if(action==="deposit" || action==="deposit-status" || action==="deposit-check"){
        const user=active && await User.findOne(active).lean();
        if(!user || req.body.guest!==user._id) return deny();
        const order=action==="deposit" ? await deposits.create(user.ledger,req.body.amount)
          : action==="deposit-check" ? await deposits.check(user.ledger,req.body.id)
          : await deposits.status(user.ledger,req.body.id);
        return res.json({order});
      }
      if(action==="logout"){
        if(active) await User.updateOne(active,{$pull:{sessions:{hash:sign("session:"+session[2])}}});
        res.clearCookie(name,options);
        return res.json({ok:true});
      }
      if(action==="account" || action==="create"){
        const user=active && await User.findOne(active).lean();
        if(user){
          if(action==="create") return res.json({guest:user._id});
          return res.json({guest:user._id,bound:!!user.email,...await ledger.summary(user.ledger),rechargeEnabled:deposits.enabled()});
        }
        const old=/^([a-f0-9]{64})\.(\d{13})\.([a-f0-9]{64})$/.exec(raw);
        const legacy=old && Number(old[2])>Date.now() && equal(sign(old[1]+"."+old[2]),old[3]);
        if(action==="account") return res.status(401).json({legacy:!!legacy});
        if(!legacy && raw && req.body.confirm!=="yes") return deny();
        const id=legacy?old[1]:randomBytes(32).toString("hex");
        const number=sign("display:"+id).slice(0,16).toUpperCase();
        const initial=random();
        await User.create({_id:number,ledger:sign("account:"+id),password:await passwordHash(initial),
          sessions:[entry]});
        return issue(number,{password:initial});
      }
      const change=action==="change", reset=action==="recover";
      const bind=action==="bind";
      if(!["login","change","recover","bind"].includes(action)) return res.sendStatus(404);
      if((change || bind) && !active) return deny();
      const match=change || bind ? active : {_id:guest};
      const user=await User.findOne(match).lean();
      if(reset){
        if(!email || !user?.email || !equal(sign(email),sign(user.email))) return deny();
      } else {
        const hash=await passwordHash(password||"",user?.password.split(".")[0]);
        if(!user || !equal(hash,user.password)) return deny();
      }
      const filter={...match,password:user.password};
      if(bind){
        await ensureIndex();
        const result=await User.updateOne({...filter,email:{$exists:false}},{$set:{email}});
        return result.matchedCount?res.json({ok:true}):deny();
      }
      if(reset) filter.email=email;
      if(action==="login"){
        const result=await User.updateOne(filter,{$push:{sessions:{$each:[entry],$slice:-8}}});
        return result.matchedCount?issue(guest):deny();
      }
      if(!newPassword || newPassword.trim().length<12 || newPassword===password) return res.sendStatus(400);
      const result=await User.updateOne(filter,{$set:{password:await passwordHash(newPassword),sessions:[entry]}});
      if(!result.matchedCount) return deny();
      return issue(user._id);
    } catch(err) {
      if(err.message==="funds") return res.sendStatus(402);
      if(err.message==="media") return res.sendStatus(422);
      return res.sendStatus(err.message==="amount"?400:err.message==="busy"?429:err.code===11000?409:503);
    }
  });
  return router;
};
