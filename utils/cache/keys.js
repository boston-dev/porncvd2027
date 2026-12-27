"use strict";

const { createHash } = require("node:crypto");

function key(namespace, parts) {
  const digest = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return namespace + ":v2:" + digest;
}

function pageKey(type, { lang = "tw", page, site = "", name = "", origin, mobile = false,
  ajax = false, limit = 40, siteArr, route, forwarded = "" }) {
  const base = origin || (process.env.SITE_URL || "http://127.0.0.1:4350").replace(/\/+$/, "");
  return key(type, [
    "seo-4", base, forwarded, lang, page, limit, site, name, mobile, ajax,
    route || (type === "tag" || type === "cat"
      ? (lang === "cn" ? "/zh-CN" : "") + "/" + type + "/" + encodeURIComponent(name) + "/" + page : ""),
    type === "home" ? [...(siteArr || JSON.parse(process.env.siteArr || "[]"))].sort() : [],
    process.env.SITE_NAME, process.env.NODE_ENV,
  ]);
}

module.exports = { key, pageKey };
