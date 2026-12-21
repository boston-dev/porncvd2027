"use strict";

const Cache = require("./cache/manager");
const disk = require("./cache/disk");
const { key, pageKey } = require("./cache/keys");
const store = require("./sitemap/store");

const enabled = process.env.CACHE_ENABLED !== "0";
const files = enabled && process.env.PAGE_DISK_CACHE_ENABLED !== "0";
const DEFAULT_TTL = Number(process.env.PAGE_CACHE_TTL || 180);
const memory = new Cache({ items: Number(process.env.PAGE_CACHE_MAX_ITEMS) || 2000, bytes: 60 * 1024 ** 2 });
const searches = new Cache({ items: 200, bytes: 4 * 1024 ** 2, concurrency: 8, queueLimit: 40 });
const epochs = new Map();
const recent = new Map();
const counters = { diskHit: 0, diskError: 0, invalidated: 0, contended: 0 };
let sequence = 0;
let floor = 0;
let checking;
let lastCheck = 0;
let lastLog = 0;
const failures = { sync: 0, read: 0, write: 0 };
let retryAt = 0;

function warn(err) {
  if (Date.now() - lastLog > 10000) {
    console.warn("[页面缓存]", err.message);
    lastLog = Date.now();
  }
}

async function bounded(promise, ms) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("缓存文件操作超时")), ms);
    })]);
  } finally { clearTimeout(timer); }
}

async function io(fn, op = "read", ms = 300) {
  if (retryAt > Date.now()) return;
  try {
    const result = await bounded(fn(), ms);
    failures[op] = 0;
    return result;
  } catch (err) {
    counters.diskError++;
    if (++failures[op] >= 3) retryAt = Date.now() + 30000;
    warn(err);
  }
}

function idsOf(value) {
  if (value?.ids) return value.ids;
  return (Array.isArray(value) ? value : [value]).map(v => String(v?._id));
}

function affected(ids, started) {
  return started <= floor || ids.some(id => recent.get(id) >= started);
}

function expire(ids) {
  for (const id of ids) {
    memory.delete(key("detail", [id]));

  }
  for (const k of memory.pending.keys()) {
    if (k.startsWith("related-") && ids.has(k.slice(8, 32))) memory.delete(k);
  }
  for (const cache of [memory, searches]) {
    for (const [k, entry] of cache.entries) {
      if ((k.startsWith("related-") && ids.has(k.slice(8, 32))) || idsOf(entry.value).some(id => ids.has(id))) {
        cache.delete(k);
        counters.invalidated++;
      }
    }
  }
}

function apply(state) {
  if (state.seq <= sequence) return;
  if (!Array.isArray(state.rows)) return;
  const changed = new Set();
  floor = Math.max(floor, state.floor);
  for (const [seq, id, time] of state.rows) {
    if (seq <= sequence) continue;
    changed.add(id);
    recent.delete(id);
    recent.set(id, time);
  }
  if (state.rows[0]?.[0] > sequence + 1) {
    memory.invalidateNamespace();
    searches.invalidateNamespace();
  } else expire(changed);
  while (recent.size > 2048) recent.delete(recent.keys().next().value);
  sequence = state.seq;
}

// 读取整批版本成功后再应用，不能将读取失败当作空版本。
async function sync() {
  if (checking) return checking;
  if (Date.now() - lastCheck < 1000) return;
  lastCheck = Date.now();
  const groups = ["", ...disk.groups];
  checking = io(() => Promise.all([disk.updates(), ...groups.map(disk.version)]), "sync").then(values => {
    if (!values) return;
    if (values[0].seq < sequence && values[0].floor > floor) {
      sequence = 0;
      recent.clear();
    }
    apply(values[0]);
    groups.forEach((group, i) => {
      const version = values[i + 1];
      if (epochs.get(group)?.token !== version.token && version.token) {
        memory.invalidateNamespace(group);
        if (!group) searches.invalidateNamespace();
      }
      epochs.set(group, version);
    });
  }).finally(() => { checking = null; });
  return checking;
}

function render(res, view, result) {
  return new Promise((resolve, reject) => {
    res.render(view, result, (err, html) => err ? reject(err) : resolve(html));
  });
}

async function respond(req, res, { type, page, name, site, realtime }, load) {
  const ajax = !!req.query.ajax;
  const origin = res.locals.IndexSite;
  const isTag = type === "tag" || type === "cat";
  const forwarded = req.headers["x-forwarded-host"];
  const id = pageKey(type, {
    page, name, site, origin, ajax, mobile: !!res.locals.isMobile,
    lang: res.locals.isCN ? "cn" : "tw", siteArr: res.locals.siteArr,
    route: isTag ? req.path : "", forwarded: forwarded && forwarded !== req.headers.host ? forwarded : "",
  });
  const trusted = process.env.SITE_URL?.replace(/\/+$/, "") === origin;
  const persist = files && Number.isFinite(page) && !ajax && !realtime && trusted && (!forwarded || forwarded === req.headers.host);
  const ttl = realtime ? (type === "home" && page === 1 ? 15000 : 60000) : 300000;
  const warm = res.locals.cacheWarm === true;
  let status = "MISS";
  const loader = async current => {
    const started = Date.now();
    const file = persist && disk.fileFor(id);
    const read = async () => {
      const since = Math.max(floor, epochs.get("")?.time || 0, epochs.get(type)?.time || 0);
      const item = await io(() => disk.read(file, disk.ttlFor(type), since, true));
      if (!item) return;
      const ids = [...item.html.matchAll(/\/javs\/([0-9a-f]{24})\.html/gi)].map(m => m[1]);
      if (affected(ids, item.created)) return;
      counters.diskHit++;
      return { body: item.html, disk: true, ids, expires: item.expires };
    };
    let release;
    try {
      if (file) {
        const existing = !warm && await read();
        if (existing) return existing;
        // 等锁时间有限，其他进程已写入时直接复用，文件系统故障则正常回源。
        if (retryAt <= Date.now()) {
          const lock = disk.claim(file, 600);
          try { release = await bounded(lock, 900); } catch (err) {
            lock.then(unlock => unlock()).catch(() => {});
            if (err.code === "EEXIST") counters.contended++;
            else warn(err);
          }
          const second = !warm && await read();
          if (second) return second;
        }
      }
      const result = await load();
      const body = ajax ? result : await render(res, type === "home" ? "index" : "boot", result);
      const ids = idsOf(result.docs);
      const empty = !result.docs.length;
      if (release && !empty && current() && !affected(ids, started)) {
        if (warm) await disk.write(file, body, started);
        else await io(() => disk.write(file, body, started), "write");
      }
      return { body, empty, ids };
    } finally {
      if (release) await bounded(release(), 300).catch(warn);
    }
  };
  const start = Date.now();
  let value;
  if (!enabled || !Number.isFinite(page)) value = await loader(() => false);
  else {
    await sync();
    value = await memory.getOrSet(id, loader, {
      refresh: warm, status: s => { status = s; },
      ttl: v => affected(v.ids, start) ? 0 : v.empty ? 10000 : Math.min(ttl, (v.expires || Infinity) - Date.now()),
      stale: v => v.empty || !realtime || ajax ? 0 : Math.min(ttl * 2, 120000),
    });
  }
  if (status === "MISS" && value.disk) status = "DISK";
  res.setHeader("X-Page-Cache", realtime ? "REALTIME" : value.disk ? "DISK" : "MISS");
  if (process.env.CACHE_STATS === "1") res.setHeader("X-Cache-Result", status);
  if (ajax) return res.json(value.body);
  const seconds = Math.min(180, Math.max(0, Math.floor(((value.expires || Infinity) - Date.now()) / 1000)));
  res.setHeader("Cache-Control", "public, max-age=" + seconds);
  return res.send(value.body);
}

async function data(group, parts, loader, ttl) {
  if (!enabled) return loader();
  await sync();
  const cache = group === "search" ? searches : memory;
  const namespace = group === "related" ? "related-" + parts[0] : group;
  const start = Date.now();
  return cache.getOrSet(key(namespace, parts), loader, {
    ttl: value => !value || affected(idsOf(value), start) ? 0 : value.length === 0 ? 10000 : ttl,
  });
}

let batch;
async function changed(raw, disabled = false) {
  const id = String(raw);
  if (!/^[0-9a-f]{24}$/.test(id)) return;
  if (!batch) {
    const ids = new Set();
    const work = { ids, urgent: false };
    work.done = new Promise(resolve => setTimeout(resolve, 10)).then(async () => {
      batch = null;
      if (enabled) {
        for (const item of ids) {
          recent.delete(item);
          recent.set(item, Date.now());
        }
        while (recent.size > 2048) recent.delete(recent.keys().next().value);
        expire(ids);
        if (work.urgent) for (const group of disk.groups) memory.invalidateNamespace(group);
      }
      await Promise.all([
        store.notify([...ids]).catch(warn),
        enabled && disk.record(ids).then(apply).catch(warn),
        enabled && work.urgent && Promise.all(disk.groups.map(group => disk.invalidate(group))).catch(warn),
      ]);
    });
    batch = work;
  }
  batch.ids.add(id);
  batch.urgent ||= !!disabled;
  await bounded(batch.done, 1200).catch(warn);
}

function stats() {
  return { ...counters, memory: memory.stats(), search: searches.stats() };
}

let cleaning = false;
if (enabled) {
  setInterval(() => {
    memory.clearExpired();
    searches.clearExpired();
    if (process.env.CACHE_STATS === "1") console.log("[缓存统计]", stats());
  }, 60000).unref();
  if (files) setInterval(async () => {
    if (cleaning) return;
    cleaning = true;
    try { await disk.prune(); } catch (err) { warn(err); } finally { cleaning = false; }
  }, 1800000 + Math.floor(Math.random() * 60000)).unref();
}

module.exports = {
  respond, data, changed, stats, DEFAULT_TTL, OUT_DIR: disk.root,
  makeGenreHtmlPath: args => disk.fileFor(pageKey("genre", args)),
  makeHomeHtmlPath: args => disk.fileFor(pageKey("home", args)),
  makeTagHtmlPath: args => disk.fileFor(pageKey(args.type || "tag", args)),
  getMemory: id => memory.get(id) ?? null,
  setMemory: (id, value, seconds = DEFAULT_TTL) => memory.set(id, value, seconds * 1000),
  readHtml: file => disk.read(file, DEFAULT_TTL * 1000).catch(() => null),
  writeHtmlLazy: (file, html) => disk.write(file, html).catch(warn),
};
