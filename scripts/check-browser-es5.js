"use strict";

// Local release check only. Parse JS without executing third-party code.
const fs = require("node:fs");
const path = require("node:path");
const ejs = require("ejs");
let acorn;
try {
  acorn = require("acorn");
} catch {
  // Use Node's bundled parser when no standalone Acorn is installed.
  acorn = require("internal/deps/acorn/acorn/dist/acorn");
}
const root = path.join(__dirname, "..");
const assets = path.join(root, "public");
const options = { ecmaVersion: 5 };
const active = new Set();
const external = new Set();
let blocks = 0;
let failures = 0;

function check(name, code, required) {
  try {
    acorn.parse(code, options);
  } catch (e) {
    if (required) failures++;
    console.warn(required ? "FAIL" : "REVIEW", name, e.message);
  }
}

function scan(name, html, required) {
  const markup = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const match of markup.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const [, attrs, code] = match;
    if (/application\/(?:ld\+)?json/i.test(attrs)) continue;
    const src = /\bsrc\s*=\s*["']([^"']+)/i.exec(attrs)?.[1];
    if (src) {
      if (required) {
        const url = new URL(src, "https://local.invalid/");
        if (url.hostname === "local.invalid") active.add(url.pathname.slice(1));
        else external.add(url.hostname);
      }
    } else if (code.trim()) {
      if (required) blocks++;
      check(name + ":" + markup.slice(0, match.index).split("\n").length, code, required);
    }
  }
  for (const match of markup.matchAll(/\son[a-z]+\s*=\s*(["'])(.*?)\1/gi)) {
    check(name + " event", "(function(event){" + match[2] + "\n})", required);
  }
}

async function main() {
  const pages = ["index", "boot", "nice", "player", "404", "NotFound", "dmca", "2257", "test-ads", "include/boot-list"];
  const video = { _id: "a".repeat(24), title: "test", url: "v2.test", tag: ["test"], img: "/img.jpg" };
  for (const page of pages) {
    for (const cn of [false, true]) {
      const html = await ejs.renderFile(path.join(root, "views", page + ".html"), {
        isProd: true, isCN: cn, isMobile: cn, basePath: cn ? "/zh-CN" : "",
        IndexSite: "https://local.invalid", siteArr: [], frends: [], tplLang: "", curSite: "",
        t: s => s, orders_id: "", gNav: require("../nav.json"), genreNav: require("../genreNav.json"),
        meta: { title: "test", desc: "", keywords: "", jsonLd: { name: "test" } },
        docs: [video], video: ["nice", "player"].includes(page) ? video : undefined,
      });
      scan(page, html, true);
    }
  }
  const files = fs.readdirSync(assets, { recursive: true }).map(file => file.split(path.sep).join("/"));
  for (const file of active) {
    if (!files.includes(file)) throw Error("Missing script: " + file);
  }
  const scripts = files.filter(file => /\.js$/i.test(file) || active.has(file));
  for (const file of scripts) {
    check(file, fs.readFileSync(path.join(assets, file), "utf8"), active.has(file));
  }
  for (const file of files.filter(file => /\.html?$/i.test(file))) {
    scan(file, fs.readFileSync(path.join(assets, file), "utf8"), false);
  }
  console.log({ acorn: acorn.version, blocks, staticFiles: scripts.length, active: [...active],
    externalNotChecked: [...external], failures });
  if (failures) process.exitCode = 1;
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
