"use strict";
const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  _id: String,
  ledger: {type:String, required:true},
  password: {type:String, required:true},
  email: String,
  sessions: [{ _id:false, hash:String, until:Date }]
}, {timestamps:true, versionKey:false});
module.exports = mongoose.model("Customer", schema);
