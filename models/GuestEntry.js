"use strict";
const mongoose = require("mongoose");
// A confirmed deposit becomes a credit in one atomic update. Units: 10^-6 USDT.
const schema = new mongoose.Schema({
  account: {type:String, required:true},
  eventId: {type:String, required:true, unique:true},
  kind: {type:String, enum:["credit","debit","pending","expired"], required:true},
  debitSlot:String, product:String, item:String, video:String, title:String,
  restoredAt:Date, restoring:Boolean, workUntil:Date,
  pendingDelist:{type:Boolean,index:true,sparse:true},
  // Retain the unique billing cycle even after an administrator restores the video.
  delistCycle:{type:String,unique:true,sparse:true},
  reportReason:{type:String,maxlength:120,select:false},
  wallet:String, openedAt:Date, expiresAt:Date, txId:String,
  activeAccount:String, amountKey:String,
  micros: {type:Number, min:1, validate:Number.isSafeInteger, required:true},
  postedAt: {type:Date, default:Date.now}
});
schema.index({product:1,item:1,postedAt:-1});
schema.index({account:1, postedAt:-1});
schema.index({kind:1,expiresAt:1});
for (const field of ["txId","activeAccount","amountKey","debitSlot"]) schema.index({[field]:1},{unique:true,sparse:true});
schema.statics.summary = async function(account) {
  const [result] = await this.aggregate([
    {$match:{account,kind:{$in:["credit","debit"]}}}, {$sort:{postedAt:-1}},
    {$facet:{
      totals:[{$group:{_id:"$kind",value:{$sum:"$micros"},count:{$sum:1}}}],
      credit:[{$match:{kind:"credit"}},{$limit:20},{$project:{_id:0,micros:1,postedAt:1,txId:1}}],
      debit:[{$match:{kind:"debit"}},{$limit:20},{$project:{_id:0,micros:1,postedAt:1,video:1,title:1,product:1,item:1}}]
    }}
  ]).option({maxTimeMS:2000});
  const totals = {credit:0,debit:0};
  for (const row of result.totals) {
    if (!Number.isSafeInteger(row.value) || row.value < 0 || !["credit","debit"].includes(row._id)) throw Error("Invalid ledger");
    totals[row._id]=row.value;
  }
  const debitCount=result.totals.find(row=>row._id==="debit")?.count || 0;
  return {debitCount,balance:totals.credit-totals.debit, totals, credit:result.credit, debit:result.debit};
};
module.exports = mongoose.model("GuestEntry",schema);
