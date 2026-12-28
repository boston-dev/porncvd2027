"use strict";
const {createBilling}=require("./usdt-billing");
const price=30000000;
function paidRecord(id){
  return {eventId:"delist:"+id,item:id,kind:"debit",product:"delist",micros:price,
    restoredAt:{$exists:false},debitSlot:{$exists:true}};
}

// The debit is also a durable job. Replaying it never issues another debit.
function delisting(Entry,Video,cache=require("./pageCache")){
  const product=createBilling(Entry).product("delist",price);
  async function apply(id,record){
    if(!record || !/^[a-f0-9]{24}$/.test(id)) return false;
    const job={...paidRecord(id),_id:record,pendingDelist:true};
    const lease=new Date(Date.now()+120000);
    const row=await Entry.findOneAndUpdate({...job,$or:[{workUntil:{$exists:false}},{workUntil:{$lt:new Date()}}]},
      {$set:{workUntil:lease}},{new:true}).lean();
    if(!row) return false;
    const lock={...job,workUntil:lease};
    try{
      const result=await Video.updateOne({_id:id},{$set:{disable:row.restoring?0:1}});
      if(!result.matchedCount) throw Error("missing");
      await cache.changed(id,true);
      const change={$unset:{pendingDelist:1,workUntil:1,restoring:1}};
      if(row.restoring) change.$set={restoredAt:new Date(),eventId:"restored:"+row._id};
      return !!(await Entry.updateOne(lock,change)).matchedCount;
    }catch(e){
      // Back off failed jobs so one broken batch cannot starve later jobs.
      await Entry.updateOne(lock,{$set:{workUntil:new Date(Date.now()+15000)}});
      throw e;
    }
  }
  async function restore(record){
    const row=await Entry.findOne({_id:record,product:"delist",kind:"debit",restoredAt:{$exists:false},pendingDelist:{$ne:true}}).lean();
    if(!row || !await Video.exists({_id:row.item,disable:1})) return false;
    const saved=await Entry.updateOne({_id:record,...paidRecord(row.item),pendingDelist:{$ne:true}},
      {$set:{pendingDelist:true,restoring:true}});
    if(!saved.matchedCount) return false;
    return apply(row.item,record);
  }
  async function recover(){
    const jobs=await Entry.find({product:"delist",kind:"debit",micros:price,pendingDelist:true,
      $or:[{workUntil:{$exists:false}},{workUntil:{$lt:new Date()}}]}).sort({workUntil:1,_id:1}).select("item").limit(100).lean();
    for(const job of jobs) await apply(job.item,job._id).catch(()=>console.warn("[delist] 待重试",job.item));
  }
  async function start(){
    try{await recover();}catch{console.warn("[delist] 下架任务待重试");}
    setTimeout(start,30000).unref();
  }
  return {price,buy:product.buy,apply,recover,start,restore};
}
module.exports=delisting;
module.exports.paidRecord=paidRecord;
