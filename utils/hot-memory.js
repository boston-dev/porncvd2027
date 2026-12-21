"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const acquire = require("./cache/lock");
const { Busy } = require("./cache/manager");

const MAX = 500;
const TTL = 24 * 60 * 60 * 1000;
const SAVE_INTERVAL = 30000;
const ID = /^[0-9a-f]{24}$/i;

function compare(a, b) {
  return b.views - a.views || b.lastAt - a.lastAt || a._id.localeCompare(b._id);
}

// 保留现有口径：最后一次上报后 24 小时无新播放才过期。
function merge(map, row, now) {
  if (!row || typeof row._id !== "string" || !ID.test(row._id) ||
      !Number.isSafeInteger(row.views) || row.views < 1 ||
      !Number.isSafeInteger(row.lastAt) || row.lastAt > now || now - row.lastAt >= TTL) return;
  const id = row._id.toLowerCase();
  const old = map.get(id);
  const first = Number.isSafeInteger(row.firstAt) && row.firstAt <= row.lastAt ? row.firstAt : row.lastAt;
  map.set(id, {
    _id: id,
    views: Math.min(Number.MAX_SAFE_INTEGER, row.views + (old?.views || 0)),
    firstAt: Math.min(first, old?.firstAt ?? first),
    lastAt: Math.max(row.lastAt, old?.lastAt ?? 0),
  });
}

function trim(map) {
  if (map.size <= MAX) return;
  const rows = [...map.values()].sort(compare);
  for (let i = MAX; i < rows.length; i++) map.delete(rows[i]._id);
}

async function lookup(ids) {
  const Jav = require("../models/Jav");
  const cache = require("./pageCache");
  return cache.data("hot", ids, () => Jav.find({ _id: { $in: ids }, disable: { $ne: 1 } })
    .select("_id title site source img disable").maxTimeMS(3000).lean(), 10000);
}

function createRanking({ root = process.cwd(), now = Date.now, find = lookup } = {}) {
  const dir = path.join(root, ".page-cache", "hot-v1");
  const file = path.join(dir, "counts.json");
  const legacy = path.join(root, "data", "hot-videos.json");
  let pending = new Map();
  let saved = [];
  let snapshot = [];
  let expires = 0;
  let unavailable = false;
  let reading;
  let saving;
  let timer;
  let logAt = -Infinity;

  function report(err) {
    if (now() - logAt < 30000) return;
    logAt = now();
    console.warn("[热门视频]", err.message);
  }

  async function readCounts() {
    for (const source of [file, legacy]) {
      try {
        const stat = await fs.stat(source);
        if (stat.size > 4 * 1024 ** 2) throw new Error("热门统计文件超出容量限制");
        const rows = JSON.parse(await fs.readFile(source, "utf8"));
        if (!Array.isArray(rows)) throw new SyntaxError("热门统计格式错误");
        return rows;
      } catch (err) {
        if (err.code === "ENOENT") continue;
        if (!(err instanceof SyntaxError)) throw err;
        report(err);
        return saved;
      }
    }
    return [];
  }

  function addHotVideo(video) {
    const raw = video?._id;
    if (typeof raw !== "string" || !ID.test(raw)) return false;
    const id = raw.toLowerCase();
    const time = now();
    if (!pending.size && !snapshot.length) expires = 0;
    const old = pending.get(id);
    if (old && time - old.lastAt >= TTL) pending.delete(id);
    merge(pending, { _id: id, views: 1, lastAt: time, firstAt: time }, time);
    trim(pending);
    return true;
  }

  async function rank(base, delta) {
    const totals = new Map();
    const time = now();
    for (const row of base) merge(totals, row, time);
    trim(totals);
    for (const row of delta.values()) merge(totals, row, time);
    if (!totals.size) return [];
    // 仅使用数据库的展示字段，拒绝客户端上报的标题、封面和播放地址。
    const docs = await find([...totals.keys()].sort());
    const list = [];
    for (const doc of docs) {
      const count = totals.get(String(doc._id));
      if (!count || doc.disable) continue;
      list.push({ ...count, site: doc.site || "", title: doc.title || "",
        img: doc.img || "", source: doc.source || "", url: "", vipView: 0 });
    }
    return list.sort(compare).slice(0, MAX);
  }

  function cacheRows(rows) {
    unavailable = false;
    snapshot = rows;
    expires = now() + 2000;
    return rows;
  }

  async function refresh() {
    try {
      saved = await readCounts().catch(err => { report(err); return saved; });
      return cacheRows(await rank(saved, pending));
    } catch (err) {
      report(err);
      expires = now() + 2000;
      unavailable = true;
      return [];
    }
  }

  async function getHotVideos(limit = 100) {
    if (now() >= expires) {
      if (saving) await saving;
      if (now() >= expires) {
        reading ||= refresh().finally(() => { reading = null; });
        await reading;
      }
    }
    if (unavailable) throw new Busy();
    const time = now();
    return snapshot.filter(row => time - row.lastAt < TTL).slice(0, limit).map(row => ({ ...row }));
  }

  async function flush() {
    if (reading) await reading;
    if (!pending.size) return true;
    // 交换增量表，落盘期间的新上报进入下一批，失败时合回。
    const delta = pending;
    pending = new Map();
    let release;
    try {
      await fs.mkdir(dir, { recursive: true });
      release = await acquire(path.join(dir, "counts.lock"), 5000);
      const rows = await rank(await readCounts(), delta);
      const counts = rows.map(({ _id, views, firstAt, lastAt }) => ({ _id, views, firstAt, lastAt }));
      const temp = file + "." + randomUUID() + ".tmp";
      try {
        await fs.writeFile(temp, JSON.stringify(counts), { flag: "wx" });
        await fs.rename(temp, file);
      } finally { await fs.unlink(temp).catch(() => {}); }
      saved = counts;
      cacheRows(rows);
      return true;
    } catch (err) {
      for (const row of delta.values()) merge(pending, row, now());
      trim(pending);
      report(err);
      return false;
    } finally {
      if (release) await release().catch(report);
    }
  }

  function saveHotVideos() {
    saving ||= flush().finally(() => { saving = null; });
    return saving;
  }

  function startHotMemory() {
    if (timer) return;
    timer = setInterval(saveHotVideos, SAVE_INTERVAL);
    timer.unref();
  }

  async function stopHotMemory() {
    clearInterval(timer);
    timer = null;
    if (saving) await saving;
    return saveHotVideos();
  }

  return { startHotMemory, stopHotMemory, addHotVideo, getHotVideos, saveHotVideos };
}

module.exports = { ...createRanking(), createRanking };
