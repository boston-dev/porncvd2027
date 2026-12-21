"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const http = require("node:http");
const { gunzipSync } = require("node:zlib");

test("隔离 HTTP 回归：真实路由和模板，模拟所有数据库访问", async t => {
  const cwd = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cash-http-"));
  process.chdir(dir);
  t.after(async () => {
    process.chdir(cwd);
    await fs.rm(dir, { recursive: true, force: true });
  });
  process.env.SITE_URL = "https://example.org";
  process.env.SITE_NAME = "测试";
  process.env.CACHE_ENABLED = "1";
  process.env.PAGE_DISK_CACHE_ENABLED = "1";
  const Jav = require("../models/Jav");
  const row = { _id: "123456789012345678901234", title: "測試", url: "a", site: "test", tag: ["自拍"],
    source: "", img: "", date: 1000000000000, desc: "描述" };
  let calls = 0;
  Jav.paginate = async (query, { page, limit }) => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 20));
    return { docs: [row], page, limit, totalPages: 300, totalDocs: 12000, hasNextPage: true };
  };
  function chain(value) {
    return { maxTimeMS() { return this; }, sort() { return this; }, select() { return this; }, skip() { return this; },
      limit() { return this; }, lean: async () => { calls++; return value; } };
  }
  Jav.findById = () => chain(row);
  Jav.find = () => chain([row]);
  Jav.findOneAndUpdate = () => chain(row);
  const routes = require("../routes");
  const store = require("../utils/sitemap/store");
  const disk = require("../utils/cache/disk");
  const { build } = require("../utils/sitemap/generator");
  const app = express();
  app.set("views", path.join(cwd, "views"));
  app.engine("html", require("ejs").renderFile);
  app.set("view engine", "html");
  app.use(require("compression")());
  app.use(express.json());
  function locals(cn) {
    return { IndexSite: process.env.SITE_URL, basePath: cn ? "/zh-CN" : "", isCN: cn,
      isMobile: false, siteArr: [], gNav: require("../nav.json"), genreNav: require("../genreNav.json"),
      meta: { title: "首页", keywords: "", desc: "" }, t: v => cn && v ? "简" + v : v,
      tplLang: "", curSite: "", orders_id: "", frends: [], isProd: false };
  }
  app.use((req, res, next) => {
    req.headers.host = "example.org";
    req.headers["x-forwarded-proto"] = "https";
    Object.assign(res.locals, locals(req.path.startsWith("/zh-CN")));
    next();
  });
  app.use(routes);
  const server = await new Promise(resolve => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(() => server.close());
  function get(url, headers = {}, data) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: "127.0.0.1", port: server.address().port, path: url,
        method: data ? "POST" : "GET", headers }, res => {
        const chunks = [];
        res.on("data", c => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks), h: res.headers }));
      });
      req.on("error", reject);
      req.end(data);
    });
  }
  const home = await Promise.all(Array.from({ length: 10 }, () => get("/")));
  assert.equal(home[0].status, 200, home[0].body.toString().slice(0, 500));
  assert.equal(calls, 1);
  assert.match((await get("/zh-CN")).body.toString(), /简測試/);
  const ajax = async url => JSON.parse((await get(url)).body);
  assert.equal((await ajax("/?page=2&ajax=1")).page, 2);
  const tag = await get("/tag/abc/200?site=hanime");
  assert.match(tag.body.toString(), /\/tag\/abc\/201/);
  assert.match((await get("/cat/abc/200?site=hanime")).body.toString(), /\/cat\/abc\/201/);
  assert.match((await get("/zh-CN/tag/abc/200?site=hanime")).body.toString(), /zh-CN\/tag\/abc\/201/);
  assert.equal((await get("/zh-CN/genre/200")).status, 301);
  await require("../utils/cache/warm")("genre", locals(false), 201);
  const file = require("../utils/pageCache").makeGenreHtmlPath({ page: 201 });
  assert.ok(await disk.read(file, 60000));
  await fs.utimes(file, new Date(0), new Date(0));
  assert.equal(await disk.read(file, 60000), null);
  await fs.writeFile(file, "损坏");
  assert.equal(await disk.read(file, 60000), null);
  await disk.prune(0);
  await assert.rejects(fs.stat(file));
  const read = disk.read;
  disk.read = async () => { throw Error("模拟磁盘故障"); };
  assert.equal((await get("/?page=161")).status, 200);
  disk.read = read;
  const detail = "/javs/" + row._id + ".html?ajax=1";
  const cn = await ajax("/zh-CN" + detail);
  const tw = await ajax(detail);
  assert.equal(cn.video.title, "简測試");
  assert.equal(tw.video.title, "測試");
  assert.equal(cn.video.url, tw.video.url);
  assert.equal(row.url, "a");
  assert.equal((await ajax("/search/javs?search_query=abc&ajax=1")).docs.length, 1);
  const write = await get("/users/resource", { "content-type": "application/json" }, '{"id":"a","site":"test"}');
  assert.equal(JSON.parse(write.body).ok, true);
  assert.equal((await fs.readFile(path.join(store.root, "changes"), "utf8")).trim(), row._id);
  const before = calls;
  await ajax(detail);
  assert.equal(calls, before + 2);

  const originalPaginate = Jav.paginate;
  Jav.paginate = async () => { throw Object.assign(Error("模拟查询超时"), { code: 50 }); };
  const busy = await get("/?page=55");
  assert.equal(busy.status, 503);
  assert.equal(busy.h["retry-after"], "2");
  Jav.paginate = originalPaginate;
  const start = calls;
  const generated = await build({ origin: process.env.SITE_URL, size: 1, source: async function* () {
    yield row;
    yield { ...row, _id: "323456789012345678901234" };
  } });
  const index = await get("/sitemap.xml");
  assert.equal(index.status, 200);
  assert.match(index.body.toString(), /sitemap-javs-cn-2.xml/);
  assert.doesNotMatch(index.body.toString(), /sitemap-cat/);
  assert.equal((await get("/sitemap.xml", { "if-none-match": index.h.etag })).status, 304);
  const gz = await get("/sitemap.xml.gz");
  assert.deepEqual(gunzipSync(gz.body), index.body);
  assert.equal((await get("/sitemap.xml", { "accept-encoding": "gzip;q=0" })).h["content-encoding"], undefined);
  assert.equal((await get("/sitemap-javs-cn-2.xml")).status, 200);
  assert.equal((await get("/sitemap-javs-9999.xml")).status, 404);
  assert.doesNotMatch((await get("/sitemap-cat.xml")).body.toString(), /<loc>/);
  assert.match((await get("/robots.txt")).body.toString(), /https:\/\/example.org\/sitemap.xml/);
  const sitemap = store.file(store.root, generated.files["sitemap.xml"]);
  await fs.unlink(sitemap);
  assert.equal((await get("/sitemap.xml")).status, 503);
  const updated = await build({ origin: process.env.SITE_URL, size: 1, verify: true, source: async function* (from, to) {
    for (const doc of [{ ...row, disable: 1 }, { ...row, _id: "323456789012345678901234" }]) {
      if ((!from || doc._id > from) && (!to || doc._id <= to)) yield doc;
    }
  } });
  await new Promise(resolve => setTimeout(resolve, 1100));
  const fresh = await get("/sitemap-javs.xml");
  assert.equal(fresh.status, 200);
  assert.ok(!fresh.body.toString().includes(row._id));
  await fs.unlink(store.file(store.root, updated.files["sitemap-javs.xml"]));
  assert.equal((await get("/sitemap-javs.xml")).status, 503);
  assert.equal(calls, start);
});
