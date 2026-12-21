"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const root = path.resolve(".page-cache", "pages-v2");
const groups = ["home", "tag", "cat", "genre"];
const maxFile = 2 * 1024 ** 2;
const budget = 2 * 1024 ** 3;
const active = new Set();
const acquire = require("./lock");
const revisionFile = path.join(root, "updates.json");

async function updates() {
  try {
    const state = JSON.parse(await fs.readFile(revisionFile, "utf8"));
    if (!Array.isArray(state?.rows) || !Number.isSafeInteger(state.seq) || !Number.isFinite(state.floor) ||
        state.rows.some(row => !Array.isArray(row) || !Number.isSafeInteger(row[0]) ||
          !/^[0-9a-f]{24}$/.test(row[1]) || !Number.isFinite(row[2]))) throw new SyntaxError("失效清单无效");
    return state;
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return { seq: 0, rows: [], floor: 0 };
  }
}

// 只保留最近一段变更，落后窗口的旧文件保守失效。
async function record(ids) {
  await fs.mkdir(root, { recursive: true });
  const release = await acquire(revisionFile + ".lock", 1000);
  try {
    const state = await updates().catch(async err => {
      if (!(err instanceof SyntaxError)) throw err;
      await invalidate();
      return { seq: 0, rows: [], floor: Date.now() };
    });
    const now = Date.now();
    for (const id of ids) state.rows.push([++state.seq, id, now]);
    if (state.rows.length > 2048) {
      const removed = state.rows.splice(0, state.rows.length - 2048);
      state.floor = removed.at(-1)[2];
    }
    await atomic(revisionFile, JSON.stringify(state));
    return state;
  } finally { await release(); }
}

async function claim(file, wait = 0) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  return acquire(file + ".lock", wait);
}

function fileFor(key) {
  const [group, version, hash] = key.split(":");
  if (!groups.includes(group) || version !== "v2" || !/^[a-f0-9]{64}$/.test(hash)) {
    throw new Error("无效页面缓存键");
  }
  return path.join(root, group, hash.slice(0, 2), hash + ".html");
}

async function atomic(file, data, started) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await fs.writeFile(temp, data, { flag: "wx" });
    // 按任务开始时间判定有效性，避免跨进程写入覆盖稍后发生的失效。
    if (started) await fs.utimes(temp, new Date(started), new Date(started));
    await fs.rename(temp, file);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}

async function invalidate(group) {
  if (group && !groups.includes(group)) throw new Error("未知缓存范围");
  await atomic(path.join(root, group ? group + ".epoch" : "all"), Date.now() + ":" + randomUUID());
}

async function version(group) {
  try {
    const file = path.join(root, group ? group + ".epoch" : "all");
    const token = await fs.readFile(file, "utf8");
    return { token, time: Number(token.split(":")[0]) || 0 };
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return { token: "", time: 0 };
  }
}

async function epoch(group) {
  return (await version(group)).time;
}

async function read(file, ttl, since = 0, metadata = false) {
  try {
    const handle = await fs.open(file, "r");
    try {
      const stat = await handle.stat();
      if (stat.size > maxFile || !stat.size || stat.mtimeMs <= since ||
          Date.now() - stat.mtimeMs > ttl) return null;
      const html = await handle.readFile("utf8");
      const valid = /^\s*<!doctype html>/i.test(html) && /<\/html>\s*$/i.test(html);
      if (!valid) return null;
      return metadata ? { html, created: stat.mtimeMs, expires: stat.mtimeMs + ttl } : html;
    } finally {
      await handle.close();
    }
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return null;
  }
}

async function write(file, html, started = Date.now()) {
  if (active.has(file) || active.size >= 16 || Buffer.byteLength(html) > maxFile) return;
  active.add(file);
  try {
    const group = path.relative(root, file).split(path.sep)[0];
    if (Math.max(await epoch(), await epoch(group)) >= started) return;
    await atomic(file, html, started);
  } finally {
    active.delete(file);
  }
}

// 仅遍历约定的散列目录，限制排序所需内存，跳过其他文件及符号链接。
async function prune(limit = budget, maxFiles = 30000) {
  const release = await claim(path.join(root, "prune")).catch(err => {
    if (err.code !== "EEXIST") throw err;
  });
  if (!release) return;
  try { await sweep(limit, maxFiles); } finally { await release(); }
}

async function sweep(limit, maxFiles) {
  const entries = [];
  let bytes = 0;
  const global = await epoch();
  for (const group of groups) {
    const since = Math.max(global, await epoch(group), Date.now() - ttlFor(group));
    const dir = path.join(root, group);
    const buckets = await fs.readdir(dir, { withFileTypes: true }).catch(e => {
      if (e.code !== "ENOENT") throw e;
      return [];
    });
    for (const bucket of buckets) {
      if (!bucket.isDirectory() || !/^[a-f0-9]{2}$/.test(bucket.name)) continue;
      const folder = path.join(dir, bucket.name);
      for await (const item of await fs.opendir(folder)) {
        if (!item.isFile() || !/^[a-f0-9]{64}\.html(?:\.[a-f0-9-]+\.tmp)?$/.test(item.name)) continue;
        const file = path.join(folder, item.name);
        const stat = await fs.stat(file).catch(() => null);
        if (!stat || active.has(file)) continue;
        if (item.name.endsWith(".tmp") ? Date.now() - stat.mtimeMs > 3600000 :
          stat.mtimeMs <= since) {
          await fs.unlink(file).catch(() => {});
        } else if (!item.name.endsWith(".tmp")) {
          entries.push({ file, time: stat.mtimeMs, size: stat.size });
          bytes += stat.size;
          if (entries.length >= maxFiles + 1024) {
            entries.sort((a, b) => a.time - b.time);
            for (const old of entries.splice(0, 1024)) {
              await fs.unlink(old.file).catch(() => {});
              bytes -= old.size;
            }
          }
        }
      }
    }
  }
  entries.sort((a, b) => a.time - b.time);
  let remaining = entries.length;
  for (const entry of entries) {
    if (bytes <= limit && remaining <= maxFiles) break;
    remaining--;
    await fs.unlink(entry.file).catch(() => {});
    bytes -= entry.size;
  }
}

function ttlFor(group) {
  return (group === "home" ? 6 : 12) * 3600000;
}

module.exports = { version, claim, updates, record, root, groups, fileFor, read, write, invalidate, epoch, prune, ttlFor };
