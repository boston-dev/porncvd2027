"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const acquire = require("./cache/lock");
const { Busy } = require("./cache/manager");

const MAX = 500;
const DISPLAY = 48;
const BUFFER = 10000;
const WINDOW = 60000;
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

// 固定容量，按插入时间淘汰。来源信息只在内存中使用，不写入统计文件。
function boundedWindow(max) {
  const values = new Map();
  const slots = [];
  let cursor = 0;
  return {
    get: key => values.get(key),
    set(key, value) {
      const old = slots[cursor];
      if (old && values.get(old.key) === old.value) values.delete(old.key);
      slots[cursor] = { key, value };
      cursor = (cursor + 1) % max;
      values.set(key, value);
    },
  };
}

function createGuard() {
  const recent = boundedWindow(60000);
  const sources = boundedWindow(20000);
  return (ip, agent, id, time) => {
    const address = ip.slice(0, 64);
    let source = sources.get(address);
    if (!source || time >= source.until) {
      source = { count: 0, until: time + WINDOW };
      sources.set(address, source);
    }
    if (source.count >= 60) return false;
    const key = createHash("sha256").update(JSON.stringify([address, agent.slice(0, 256), id]))
      .digest("base64url").slice(0, 22);
    if (recent.get(key) > time) return false;
    recent.set(key, time + WINDOW);
    source.count++;
    return true;
  };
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
  const allow = createGuard();
  const seedFile = path.join(root, "data", "hot-videos.json");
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

  async function readRows(source) {
    try {
      const stat = await fs.stat(source);
      if (stat.size > 4 * 1024 ** 2) throw new Error("热门文件超出容量限制");
      const rows = JSON.parse(await fs.readFile(source, "utf8"));
      if (!Array.isArray(rows)) throw new SyntaxError("热门文件格式错误");
      return rows;
    } catch (err) {
      if (err.code === "ENOENT") return [];
      throw err;
    }
  }

  function addHotVideo(video, ip, agent = "") {
    const raw = video?._id;
    if (typeof raw !== "string" || !ID.test(raw)) return false;
    const id = raw.toLowerCase();
    const time = now();
    const old = pending.get(id);
    // 极端流量下优先保留已接纳的计数，不在请求中排序或触发数据库查询。
    if (pending.size >= BUFFER && !old) return true;
    if (ip && !allow(ip, agent, id, time)) return true;
    if (old && time - old.lastAt < TTL) {
      old.views++;
      old.lastAt = time;
      return true;
    }
    if (!pending.size && !snapshot.length && !unavailable) expires = 0;
    pending.set(id, { _id: id, views: 1, lastAt: time, firstAt: time });
    return true;
  }

  async function verified(rows) {
    if (!rows.length) return [];
    const docs = await find(rows.map(row => row._id).sort());
    const byId = new Map(docs.filter(doc => !doc.disable).map(doc => [String(doc._id), doc]));
    const result = [];
    for (const row of rows) {
      const doc = byId.get(row._id);
      if (doc) result.push({ ...row, site: doc.site || "", title: doc.title || "",
        img: doc.img || "", source: doc.source || "", url: "", vipView: 0 });
    }
    return result;
  }

  async function rank(base, delta) {
    const totals = new Map();
    const time = now();
    for (const row of base.slice(0, MAX)) merge(totals, row, time);
    for (const row of delta.values()) merge(totals, row, time);
    const sorted = [...totals.values()].sort(compare);
    const rows = [];
    // 限制单轮数据库工作量，防止大量无效 ID 触发连续查询。
    for (let i = 0; i < Math.min(sorted.length, MAX * 2) && rows.length < MAX; i += MAX) {
      rows.push(...await verified(sorted.slice(i, i + MAX)));
    }
    return rows.slice(0, MAX);
  }

  async function supplement(rows) {
    if (rows.length >= DISPLAY) return rows;
    try {
      // 静态文件只决定候选顺序，不导入历史播放量和时间戳。
      const seen = new Set(rows.map(row => row._id));
      const seeds = [];
      for (const item of await readRows(seedFile)) {
        const id = typeof item?._id === "string" && item._id.toLowerCase();
        if (!id || !ID.test(id) || seen.has(id)) continue;
        seen.add(id);
        seeds.push({ _id: id, views: 0, firstAt: 0, lastAt: 0 });
        if (seeds.length === MAX) break;
      }
      const extra = await verified(seeds);
      return rows.concat(extra.slice(0, DISPLAY - rows.length));
    } catch (err) {
      report(err);
      if (!rows.length && !(err instanceof SyntaxError)) throw err;
      return rows;
    }
  }

  function cacheRows(rows) {
    unavailable = false;
    snapshot = rows;
    expires = now() + SAVE_INTERVAL;
    return rows;
  }

  async function refresh() {
    try {
      saved = await readRows(file).catch(err => { report(err); return saved; });
      return cacheRows(await supplement(await rank(saved, pending)));
    } catch (err) {
      report(err);
      expires = now() + 2000;
      unavailable = true;
      return [];
    }
  }

  async function getHotVideos(limit = 100) {
    // 定时保存或刷新期间允许短暂复用已核验的榜单，避免读请求排队等文件锁。
    const refreshing = (saving || reading) && snapshot.length && now() < expires + 5000;
    if (now() >= expires && !refreshing) {
      if (saving) await saving;
      if (now() >= expires) {
        reading ||= refresh().finally(() => { reading = null; });
        await reading;
      }
    }
    if (unavailable) throw new Busy();
    const time = now();
    const list = [];
    for (const row of snapshot) {
      if (list.length >= limit) break;
      if (!row.views || time - row.lastAt < TTL) list.push({ ...row });
    }
    return list;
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
      const rows = await rank(await readRows(file), delta);
      const counts = rows.map(({ _id, views, firstAt, lastAt }) => ({ _id, views, firstAt, lastAt }));
      const temp = file + "." + randomUUID() + ".tmp";
      try {
        await fs.writeFile(temp, JSON.stringify(counts), { flag: "wx" });
        await fs.rename(temp, file);
      } finally { await fs.unlink(temp).catch(() => {}); }
      saved = counts;
      await release().catch(report);
      release = null;
      // 统计已经提交。补位失败不能重放本轮增量，也不能把查询故障误判为空榜。
      try { cacheRows(await supplement(rows)); }
      catch (err) {
        report(err);
        unavailable = true;
        expires = now() + 2000;
      }
      return true;
    } catch (err) {
      for (const row of delta.values()) merge(pending, row, now());
      if (pending.size > BUFFER) {
        const best = [...pending.values()].sort(compare).slice(0, BUFFER);
        pending = new Map(best.map(row => [row._id, row]));
      }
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
    timer = setInterval(() => {
      if (pending.size) saveHotVideos();
      else if (expires && now() >= expires && !reading && !saving) {
        getHotVideos(0).catch(report);
      }
    }, SAVE_INTERVAL);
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
