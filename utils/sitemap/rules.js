"use strict";

const nav = require("../../nav.json");
const allowed = new Set(require("../../controllers/tags_top200.json").map(row => row.tag.toLowerCase()));
const aliases = new Map(nav.filter(item => item.href.includes("/cat/"))
  .map(item => [item.href.replace("/cat/", "").toLowerCase(), item.text]));

function origin(value) {
  const site = new URL(value);
  if (!/^https?:$/.test(site.protocol) || site.username || site.password ||
      site.pathname !== "/" || site.search || site.hash || site.origin.length > 300) {
    throw new Error("SITE_URL 必须是有效的站点根地址");
  }
  return site.origin;
}

function eligible(doc) {
  if (doc.disable || !/^[0-9a-f]{24}$/.test(String(doc._id)) ||
      typeof doc.title !== "string" || !doc.title.trim() ||
      typeof doc.url !== "string" || !doc.url.trim() ||
      (doc.date && !Number.isFinite(new Date(Number(doc.date)).getTime()))) return false;
  return doc.site === "hanime" || (doc.site !== "jav-dove" && !/onlyfans/i.test(doc.title));
}

function tagName(raw) {
  if (typeof raw !== "string") return;
  const name = raw.trim().replace(/\s*[（(]\s*\d+\s*[）)]\s*$/, "").trim().toLowerCase();
  if (name.length < 2 || name.length > 40 || !allowed.has(name) ||
      /[/%?#&\\\x00-\x1f]/.test(name) || name === ".." || name === "porn5f") return;
  // 别名会被控制器改写，只有与真实匹配一致的规范地址可提交。
  if (aliases.has(name) && aliases.get(name) !== name) return;
  return name;
}

function lastmod(value, now) {
  // date 是发布时间；缺少可靠的修改记录时省略 lastmod。
  if (!(value instanceof Date || typeof value === "number" ||
      (typeof value === "string" && /^\d{4}-\d\d-\d\d(?:T|$)/.test(value)))) return;
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value < 1e12)) return;
  if (typeof value === "string") {
    const day = value.slice(0, 10);
    const parsed = new Date(day + "T00:00:00Z");
    if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== day) return;
  }
  const date = new Date(value);
  if (date.getTime() > 0 && date.getTime() <= now) return date.toISOString();
}

module.exports = { origin, eligible, tagName, lastmod };
