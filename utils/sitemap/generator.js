"use strict";

const path = require("node:path");
const fs = require("node:fs/promises");
const { createReadStream } = require("node:fs");
const { createInterface } = require("node:readline");
const store = require("./store");
const rules = require("./rules");
const xml = require("./xml");

const groups = ["javs", "javs-cn", "hanime"];
const day = 86400000;

function batch() {
  return { chunks: [xml.start], rows: [], size: Buffer.byteLength(xml.start + xml.end), count: 0 };
}

function add(target, row) {
  target.size += Buffer.byteLength(row);
  target.rows.push(row);
  target.count++;
  if (target.rows.length === 128) target.chunks.push(target.rows.splice(0).join(""));
}

function detailRows(doc, site, now) {
  if (!rules.eligible(doc)) return {};
  const route = "/javs/" + doc._id + ".html";
  const tw = site + route;
  const modified = rules.lastmod(doc.updatedAt, now);
  if (doc.site === "hanime") return { hanime: xml.url(tw, modified) };
  const cn = site + "/zh-CN" + route;
  const alt = { "zh-Hant": tw, "zh-Hans": cn, "x-default": tw };
  return { javs: xml.url(tw, modified, alt), "javs-cn": xml.url(cn, modified, alt) };
}

// 每个区间左开右闭，更新时沿用旧边界；新增数据仅扩展最后一个未满区间。
async function scan(source, from, to, previous, context) {
  const { dir, now, site, size, bytes } = context;
  const blocks = [];
  let tags = new Map();
  let count = 0;
  let last = from;
  let parts = {};
  async function flush(high) {
    const entries = {};
    for (const group of groups) {
      const part = parts[group];
      if (!part) continue;
      const chunks = [...part.chunks, part.rows.join(""), xml.end];
      entries[group] = await store.save(dir, chunks, previous?.entries[group], now);
      entries[group].count = part.count;
      if (!blocks.length && previous?.entries[group]?.slot) {
        entries[group].slot = previous.entries[group].slot;
      }
    }
    blocks.push({ high, count, entries, tags: [...tags], checked: now });
    count = 0;
    parts = {};
    tags = new Map();
  }
  for await (const doc of source(from, to)) {
    const id = String(doc._id);
    if (!/^[a-f0-9]{24}$/.test(id) || (last && id < last) || (to && id > to)) {
      throw new Error("游标超出分片范围或顺序错误");
    }
    if (id === last) continue;
    const rows = detailRows(doc, site, now);
    if (count >= size || Object.entries(rows).some(([group, row]) =>
      (parts[group]?.size || 0) + Buffer.byteLength(row) > bytes)) await flush(last);
    for (const [group, row] of Object.entries(rows)) {
      const part = parts[group] ||= batch();
      add(part, row);
      if (part.size > bytes) throw new Error("单条 URL 超过文件限制");
    }
    if (Object.keys(rows).length) {
      for (const tag of new Set(Array.isArray(doc.tag) ? doc.tag : [doc.tag])) {
        const name = rules.tagName(tag);
        if (name) tags.set(name, (tags.get(name) || 0) + 1);
      }
    }
    count++;
    last = id;
  }
  if (count || to) await flush(to || last);
  return blocks;
}

// 轮换通知日志，发布成功前保留待处理日志；处理中到达的新通知留给下一轮。
async function changes(dir, blocks) {
  const dirty = new Set();
  await store.rotate(dir);
  const logs = (await fs.readdir(dir)).filter(name => /^pending-[a-f0-9-]+$/.test(name));
  for (const name of logs) {
    const input = createReadStream(path.join(dir, name));
    const lines = createInterface({ input, crlfDelay: Infinity });
    for await (const id of lines) {
      if (!/^[a-f0-9]{24}$/.test(id)) {
        blocks.forEach((_, i) => dirty.add(i));
        continue;
      }
      let lo = 0;
      let hi = blocks.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (blocks[mid].high < id) lo = mid + 1;
        else hi = mid;
      }
      if (lo < blocks.length) dirty.add(lo);
    }
  }
  return { dirty, logs };
}

async function recover(dir, name) {
  try { return await store.read(dir, name); }
  catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    console.warn("[地图恢复] 清单无效，重新核对数据", name);
    return null;
  }
}

function guard(next, old, allowDrop) {
  if (allowDrop) return;
  const total = (manifest, group) => (manifest?.blocks || []).reduce((sum, b) =>
    sum + (b.entries[group]?.count || 0), 0);
  const count = total(next, "javs") + total(next, "hanime");
  if (!count) throw new Error("没有有效详情，拒绝发布空地图");
  for (const group of groups) {
    const before = total(old, group);
    const after = total(next, group);
    if (before >= 100 && after < before * 0.5) {
      throw new Error("拒绝异常减少的分片：" + group + " " + before + " → " + after);
    }
  }
}

async function build({ source, origin, dir = store.root, size = 20000, bytes = 40 * 1024 ** 2,
  now = Date.now(), verify = false, allowDrop = false, mode = "full", tagLimit = 2600 }) {
  const site = rules.origin(origin);
  if (!Number.isInteger(size) || size < 1 || size > 50000 || !Number.isInteger(bytes) ||
      bytes <= 0 || bytes > 50 * 1024 ** 2 || !["full", "limited"].includes(mode)) {
    throw new Error("无效的站点地图参数");
  }
  const context = { site, dir, size, bytes, now };
  return store.locked(dir, async () => {
    const current = await recover(dir, "manifest");
    const old = current || await recover(dir, "previous");
    // 旧清单只能辅助恢复区间；发布前必须与当前数据库完整核对。
    if (!current) verify = true;
    const version = JSON.stringify([3, site, size, bytes, mode]);
    const prior = old?.version === version && mode === "full" ? old.blocks : [];
    const { dirty, logs } = await changes(dir, prior);
    const blocks = [];
    let from = null;
    // 根据距离上轮核对的时间累计额度，每天分摊一次全量检查。
    const elapsed = Math.max(0, now - (old?.reviewAt ?? now));
    const credits = Math.min(prior.length, (old?.credits || 0) + prior.length * elapsed / day);
    const due = prior.map((b, i) => ({ i, time: b.checked })).sort((a, b) => a.time - b.time);
    for (const b of due.slice(0, Math.floor(credits))) dirty.add(b.i);
    let scanned = 0;
    const countedSource = async function* (from, to) {
      for await (const doc of source(from, to)) { scanned++; yield doc; }
    };
    let tail;
    let reuseTail = false;
    for (const [i, block] of prior.entries()) {
      const intact = (await Promise.all(Object.values(block.entries).map(e => store.valid(dir, e)))).every(Boolean);
      const refresh = verify || dirty.has(i) || !intact;
      if (i === prior.length - 1 && block.count < size) {
        tail = block;
        reuseTail = !refresh;
        break;
      }
      if (refresh) {
        blocks.push(...await scan(countedSource, from, block.high, block, context));
      } else blocks.push(block);
      from = block.high;
    }
    if (reuseTail) {
      // 无增量时只探测索引末端，避免小型站点每轮重读整库。
      for await (const doc of source(tail.high, null)) {
        if (String(doc._id) > tail.high) { reuseTail = false; break; }
      }
    }
    if (reuseTail) blocks.push(tail);
    else blocks.push(...await scan(countedSource, from, null, tail, context));

    guard({ blocks }, old, allowDrop && verify);
    const files = {};
    const tags = new Map();
    // 沿用旧分片编号，某一组增删不会导致其余分片整体改名。
    const slots = Object.fromEntries(groups.map(group => [group, new Set()]));
    for (const block of blocks) {
      for (const [group, entry] of Object.entries(block.entries)) {
        if (entry.slot) slots[group].add(entry.slot);
      }
    }
    const counts = {};
    for (const block of blocks) {
      for (const [tag, n] of block.tags) tags.set(tag, (tags.get(tag) || 0) + n);
      for (const [group, entry] of Object.entries(block.entries)) {
        if (!entry.slot) {
          let slot = counts[group] || 1;
          while (slots[group].has(slot)) slot++;
          counts[group] = slot + 1;
          entry.slot = slot;
        }
        const n = entry.slot;
        files["sitemap-" + group + (n === 1 ? "" : "-" + n) + ".xml"] = entry;
      }
    }
    // 原第一片清空时仅移动最后一片，保留不带编号的历史入口。
    for (const group of groups) {
      const base = "sitemap-" + group;
      if (files[base + ".xml"] || !slots[group].size) continue;
      const last = Math.max(...slots[group]);
      const name = base + "-" + last + ".xml";
      files[name].slot = 1;
      files[name].modified = new Date(now).toISOString();
      files[base + ".xml"] = files[name];
      delete files[name];
    }
    const top = [...tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-Hant"))
      .slice(0, Math.max(0, tagLimit)).map(([name]) => xml.url(site + "/tag/" + encodeURIComponent(name) + "/"));
    const extra = { "sitemap-home.xml": [xml.url(site + "/")], "sitemap-tag.xml": top };
    for (const [name, rows] of Object.entries(extra)) {
      if (rows.length) files[name] = await store.save(dir, [xml.start, ...rows, xml.end], old?.files[name], now);
    }
    const body = xml.index(site, files);
    files["sitemap.xml"] = await store.save(dir, [body], old?.files["sitemap.xml"], now);
    const next = { version, site, blocks, files, reviewAt: now,
      credits: verify ? 0 : credits % 1, scanned, processed: logs.length };
    for (const entry of Object.values(files)) {
      if (!await store.valid(dir, entry)) throw new Error("发布前发现地图缺失或损坏");
    }
    await store.publish(dir, next, old);
    for (const name of logs) await fs.unlink(path.join(dir, name));
    await store.prune(dir, next).catch(err => console.warn("[地图清理]", err.message));
    return next;
  });
}

module.exports = { build };
