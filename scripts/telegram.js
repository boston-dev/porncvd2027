"use strict";
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const { run } = require("../utils/telegram");
async function main() {
  const preview = process.argv[2] !== "--send";
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  const items = await run({ preview });
  console.log(preview ? "预览" : "已发送", items.length);
  if (preview) for (const item of items) console.log(item.id, item.photo ? "图文" : "文字", item.reply_markup.inline_keyboard[0][0].url);
}
main().catch(error => {
  console.error("[TG]", error.name, error.message.startsWith("Telegram API") ? error.message : error.code || "请检查配置、数据库及网络");
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
