"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { createReadStream, createWriteStream } = require("node:fs");
const { pipeline } = require("node:stream/promises");
const { createGzip } = require("node:zlib");
const acquire = require("../cache/lock");
const root = path.resolve(".page-cache", "sitemap-v2");

async function locked(dir, run, name = "build", wait = 0) {
  await fs.mkdir(dir, { recursive: true });
  const release = await acquire(path.join(dir, name + ".lock"), wait);
  try { return await run(); } finally { await release(); }
}

async function atomic(dir, name, value) {
  const temp = path.join(dir, randomUUID() + ".tmp");
  try {
    await fs.writeFile(temp, value, { flag: "wx" });
    await fs.rename(temp, path.join(dir, name));
  } finally { await fs.unlink(temp).catch(() => {}); }
}

// 追加与轮换共用短锁，独立于耗时的地图生成。争用过久时独立原子提交本批。
async function notify(input, dir = root) {
  const ids = [...new Set([].concat(input).filter(id => /^[0-9a-f]{24}$/.test(id)))];
  if (!ids.length) return;
  const body = ids.join("\n") + "\n";
  try {
    await locked(dir, () => fs.appendFile(path.join(dir, "changes"), body), "changes", 500);
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    await atomic(dir, "pending-" + randomUUID(), body);
  }
}

async function rotate(dir) {
  return locked(dir, async () => {
    try {
      await fs.rename(path.join(dir, "changes"), path.join(dir, "pending-" + randomUUID()));
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }, "changes", 3000);
}

function digest(text) {
  return createHash("sha256").update(text).digest("hex");
}

async function read(dir = root, name = "manifest") {
  try {
    const { checksum, ...data } = JSON.parse(await fs.readFile(path.join(dir, name + ".json"), "utf8"));
    if (!data.files?.["sitemap.xml"] || !Array.isArray(data.blocks) ||
        (checksum && digest(JSON.stringify(data)) !== checksum)) throw new SyntaxError("站点地图清单损坏");
    return data;
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return null;
  }
}

function file(dir, entry, gzip) {
  if (!/^[0-9a-f]{64}$/.test(entry.hash)) throw new Error("无效的站点地图摘要");
  return path.join(dir, entry.hash + ".xml" + (gzip ? ".gz" : ""));
}

async function checksum(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

// 日常轮询检查大小和文件替换时间，完整核对及重扫时逐字节校验两种表示。
async function valid(dir, entry, deep = false) {
  try {
    const raw = file(dir, entry, false);
    const gz = file(dir, entry, true);
    const [a, b] = await Promise.all([fs.stat(raw), fs.stat(gz)]);
    if (a.size !== entry.bytes || b.size !== entry.compressed || !entry.gzipHash) return false;
    if (!deep) return a.mtimeMs === entry.rawTime && b.mtimeMs === entry.gzTime;
    return await checksum(raw) === entry.hash && await checksum(gz) === entry.gzipHash;
  } catch (err) {
    if (err.code === "ENOENT") return false;
    throw err;
  }
}

async function save(dir, chunks, previous, now) {
  const hash = createHash("sha256");
  let bytes = 0;
  for (const chunk of chunks) {
    hash.update(chunk);
    bytes += Buffer.byteLength(chunk);
  }
  const entry = { hash: hash.digest("hex"), bytes, modified: new Date(now).toISOString() };
  const xml = file(dir, entry, false);
  const gz = file(dir, entry, true);
  const identical = previous?.hash === entry.hash;
  if (identical) entry.modified = previous.modified;
  if (identical && await valid(dir, previous, true)) {
    entry.gzipHash = previous.gzipHash;
  } else {
    const temp = path.join(dir, randomUUID() + ".tmp");
    try {
      await pipeline(chunks, createWriteStream(temp, { flags: "wx" }));
      if (await checksum(temp) !== entry.hash) throw new Error("地图文件写入校验失败");
      await pipeline(createReadStream(temp), createGzip(), createWriteStream(temp + ".gz"));
      entry.gzipHash = await checksum(temp + ".gz");
      await fs.rename(temp, xml);
      await fs.rename(temp + ".gz", gz);
    } finally {
      await Promise.all([temp, temp + ".gz"].map(p => fs.unlink(p).catch(() => {})));
    }
  }
  const [a, b] = await Promise.all([fs.stat(xml), fs.stat(gz)]);
  return { ...entry, compressed: b.size, rawTime: a.mtimeMs, gzTime: b.mtimeMs };
}

function encode(data) {
  return JSON.stringify({ ...data, checksum: digest(JSON.stringify(data)) });
}

async function publish(dir, next, old) {
  if (old && old.files["sitemap.xml"].hash !== next.files["sitemap.xml"].hash) {
    await atomic(dir, "previous.json", encode(old));
  }
  await atomic(dir, "manifest.json", encode(next));
}

async function prune(dir, next) {
  const old = await read(dir, "previous");
  const keep = new Set([next, old].flatMap(m => Object.values(m?.files || {}).map(v => v.hash)));
  for await (const item of await fs.opendir(dir)) {
    const match = /^([a-f0-9]{64})\.xml(?:\.gz)?$/.exec(item.name);
    const temp = /^[a-f0-9-]{36}\.tmp(?:\.gz)?$/.test(item.name);
    if (!item.isFile() || (!temp && (!match || keep.has(match[1])))) continue;
    const target = path.join(dir, item.name);
    if (Date.now() - (await fs.stat(target)).mtimeMs > 3600000) await fs.unlink(target);
  }
}

module.exports = { root, notify, rotate, read, file, valid, save, publish, prune, locked };
