"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const mongoose=require("mongoose");
const {randomBytes}=require("node:crypto");
const {service}=require("../utils/deposits");
require("dotenv").config({quiet:true});
test("deposit allocation, finality, ownership, expiration and replay",async t=>{
  const db=await mongoose.createConnection(process.env.MONGO_URI,{dbName:"deposit_test_"+randomBytes(10).toString("hex"),serverSelectionTimeoutMS:4000}).asPromise();
  const Model=db.model("GuestEntry",require("../models/GuestEntry").schema);
  t.after(async()=>{await Model.collection.drop();await db.close();});
  const walletAddress="T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb";
  const contract="TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
  const config={walletAddress,enabled:true,orderExpireMinutes:20};
  let data=[],info={};
  const pay=service(Model,()=>config,async(c,url)=>{
    if(url.startsWith("/walletsolidity")) return info;
    assert.match(url,/only_confirmed=true/);
    return {success:true,data};
  });
  await assert.rejects(pay.create("a","0.123"));
  await assert.rejects(pay.create("a","-2"));
  for (const value of ["1","9.99","10.001","1e1","010","500.01","10 ",10,null]) {
    await assert.rejects(pay.create("low",value),/amount/);
  }
  assert.equal(await Model.countDocuments({account:"low"}),0);
  const [a,b,again]=await Promise.all([pay.create("a","10"),pay.create("b","10"),pay.create("a","10")]);
  assert.equal(again.id,a.id);
  assert.notEqual(a.amount,b.amount);
  assert.equal(await pay.status("b",a.id),null);
  assert.equal((await Model.summary("a")).balance,0);
  const value=String(Math.round(Number(a.amount)*1e6));
  const tx={type:"Transfer",to:walletAddress,from:contract,token_info:{address:contract,decimals:6},
    value,transaction_id:"a".repeat(64),block_timestamp:Date.now()};
  data=[tx];
  const token="a614f803b6fd780986a42c78ec9c7f77e6ded13c";
  info={id:tx.transaction_id,blockTimeStamp:tx.block_timestamp,receipt:{result:"FAILED"},log:[{
    address:token,topics:["ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",token.padStart(64,"0"),"0".repeat(64)],
    data:BigInt(value).toString(16).padStart(64,"0")}]};
  await pay.scan();
  assert.equal((await Model.summary("a")).balance,0);
  info.receipt.result="SUCCESS";
  data=[{...tx,token_info:{address:walletAddress,decimals:6}},{...tx,to:contract},{...tx,value:"1000000"}];
  await pay.scan();
  assert.equal((await Model.summary("a")).balance,0);
  data=[tx,tx];
  assert.equal(await pay.check("b",a.id),null);
  assert.equal((await pay.check("a",a.id)).status,"credit");
  await pay.scan();
  assert.equal((await pay.status("a",a.id)).status,"credit");
  const summary=await Model.summary("a");
  assert.equal(summary.balance,Number(value));
  assert.equal(summary.credit.length,1);
  await Model.updateOne({eventId:b.id},{$set:{expiresAt:new Date(Date.now()-7200000)}});
  await pay.scan();
  assert.equal((await pay.status("b",b.id)).status,"expired");
  assert.equal((await Model.summary("b")).balance,0);
});
