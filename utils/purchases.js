"use strict";
const {createBilling}=require("./usdt-billing");
const PRICE=2990000;
const purchases=Entry=>createBilling(Entry).product("download",PRICE);
module.exports={PRICE,purchases};
