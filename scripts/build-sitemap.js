"use strict";

const dotenv = require("dotenv");
dotenv.config({ path: ".env." + (process.env.NODE_ENV || "development") });
dotenv.config();
const mongoose = require("mongoose");
const Jav = require("../models/Jav");
const { build } = require("../utils/sitemap/generator");
const { eligible, origin } = require("../utils/sitemap/rules");

async function* cursor(from, to, order = 1) {
  const range = {};
  if (from) range.$gt = new mongoose.Types.ObjectId(from);
  if (to) range.$lte = new mongoose.Types.ObjectId(to);
  const stream = Jav.find(Object.keys(range).length ? { _id: range } : {})
    .select("_id title url site disable tag date updatedAt")
    .sort({ _id: order }).lean().cursor({ batchSize: 500 });
  try {
    for await (const doc of stream) yield doc;
  } finally {
    await stream.close();
  }
}

// 兼容有限模式，按稳定的 ID 顺序选取最近的合格记录。
async function* limited() {
  const max = Math.max(1, Math.min(50000, Number(process.env.SITEMAP_JAVS_TOTAL) || 5000));
  const counts = [0, 0];
  const rows = [];
  for await (const doc of cursor(null, null, -1)) {
    const group = doc.site === "hanime" ? 1 : 0;
    if (!eligible(doc) || counts[group] >= max) continue;
    rows.push(doc);
    counts[group]++;
    if (counts.every(n => n === max)) break;
  }
  yield* rows.reverse();
}

async function main() {
  const site = origin(process.env.SITE_URL);
  const mode = process.env.SITEMAP_MODE || "full";
  if (!process.env.MONGO_URI) throw new Error("未配置 MONGO_URI");
  await mongoose.connect(process.env.MONGO_URI, {
    autoCreate: false, autoIndex: false, maxPoolSize: 2, serverSelectionTimeoutMS: 8000,
  });
  const result = await build({
    origin: site, mode, source: mode === "limited" ? limited : cursor,
    size: Number(process.env.SITEMAP_SHARD_SIZE || 20000),
    tagLimit: Number(process.env.SITEMAP_TAG_TOP || 2600),
    verify: process.argv.includes("--verify"),
    allowDrop: process.argv.includes("--verify") && process.argv.includes("--allow-drop"),
  });
  console.log("站点地图生成完成", {
    文件数: Object.keys(result.files).length,
    详情网址数: Object.values(result.files).reduce((sum, entry) => sum + (entry.count || 0), 0),
    扫描记录数: result.scanned, 处理日志数: result.processed,
    最早核对时间: new Date(result.blocks.reduce((t, b) => Math.min(t, b.checked), Date.now())).toISOString(),
    耗时毫秒: Date.now() - result.reviewAt,
  });
}

main().catch(err => {
  console.error("[站点地图]", err.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
