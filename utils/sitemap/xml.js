"use strict";

const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
const ns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
const start = header + '<urlset ' + ns + ' xmlns:xhtml="http://www.w3.org/1999/xhtml">\n';
const end = "</urlset>\n";
const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

function escape(value) {
  return String(value).replace(/[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/[&<>"']/g, ch => entities[ch]);
}

function url(loc, modified, alternates) {
  let row = "<url><loc>" + escape(loc) + "</loc>";
  if (modified) row += "<lastmod>" + modified + "</lastmod>";
  if (alternates) {
    for (const [lang, href] of Object.entries(alternates)) {
      row += '<xhtml:link rel="alternate" hreflang="' + lang + '" href="' + escape(href) + '"/>';
    }
  }
  return row + "</url>\n";
}

function index(site, files) {
  const rows = Object.entries(files).map(([name, file]) =>
    "<sitemap><loc>" + escape(site + "/" + name) + "</loc><lastmod>" +
      file.modified + "</lastmod></sitemap>\n");
  const body = header + "<sitemapindex " + ns + ">\n" + rows.join("") + "</sitemapindex>\n";
  if (rows.length > 50000 || Buffer.byteLength(body) > 50 * 1024 ** 2) {
    throw new Error("站点地图索引超过协议上限");
  }
  return body;
}

module.exports = { start, end, escape, url, index };
