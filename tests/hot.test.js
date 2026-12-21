"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const { createRanking } = require("../utils/hot-memory");
const id = n => n.toString(16).padStart(24, "0");
const docs = ids => ids.map(_id => ({ _id, title: "測試", img: "/a.jpg", source: "https://example.org" }));

async function folder(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cash-hot-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test("同一视频并发读取合并、仅使用可信数据、过滤禁用及缺失记录", async t => {
  const root = await folder(t);
  let queries = 0;
  const rank = createRanking({ root, find: async ids => {
    queries++;
    return docs(ids).filter(d => d._id !== id(3)).map(d => ({ ...d, disable: d._id === id(2) }));
  } });
  assert.equal(rank.addHotVideo({ _id: "错误" }), false);
  assert.equal(rank.addHotVideo({ _id: {} }), false);
  for (let i = 0; i < 1000; i++) rank.addHotVideo({ _id: id(1), title: "伪造", source: "不可信" });
  rank.addHotVideo({ _id: id(2) });
  rank.addHotVideo({ _id: id(3) });
  const lists = await Promise.all(Array.from({ length: 100 }, () => rank.getHotVideos()));
  assert.equal(queries, 1);
  assert.equal(lists[0].length, 1);
  assert.equal(lists[0][0].views, 1000);
  assert.equal(lists[0][0].title, "測試");
  lists[0][0].title = "已修改";
  assert.equal(lists[1][0].title, "測試");
});

test("兼容旧文件、最近播放排序、重启及连续 24 小时未播放过期", async t => {
  const root = await folder(t);
  const legacy = path.join(root, "data", "hot-videos.json");
  await fs.mkdir(path.dirname(legacy));
  let time = Date.now();
  const original = JSON.stringify([{ _id: id(1), views: 5, lastAt: time, firstAt: time }]);
  await fs.writeFile(legacy, original);
  const options = { root, now: () => time, find: docs };
  const rank = createRanking(options);
  time += 1000;
  for (let i = 0; i < 5; i++) rank.addHotVideo({ _id: id(2) });
  assert.equal((await rank.getHotVideos(1))[0]._id, id(2));
  await rank.stopHotMemory();
  assert.equal(await fs.readFile(legacy, "utf8"), original);
  const next = createRanking(options);
  assert.equal((await next.getHotVideos()).length, 2);
  time += 86400000;
  assert.deepEqual(await next.getHotVideos(), []);
  next.addHotVideo({ _id: id(2) });
  assert.equal((await next.getHotVideos())[0].views, 1);
});

test("失败重试与保存过程中上报不漏计、不重复计数", async t => {
  const root = await folder(t);
  let fail = true;
  let begin, finish;
  const wait = new Promise(resolve => { begin = resolve; });
  const hold = new Promise(resolve => { finish = resolve; });
  const rank = createRanking({ root, find: async ids => {
    if (fail) throw Error("模拟数据库故障");
    begin();
    await hold;
    return docs(ids);
  } });
  rank.addHotVideo({ _id: id(1) });
  assert.equal(await rank.saveHotVideos(), false);
  await assert.rejects(rank.getHotVideos(), { code: "CACHE_BUSY" });
  fail = false;
  const save = rank.saveHotVideos();
  await wait;
  rank.addHotVideo({ _id: id(1) });
  finish();
  assert.equal(await save, true);
  await rank.stopHotMemory();
  const next = createRanking({ root, find: docs });
  assert.equal((await next.getHotVideos())[0].views, 2);
});

test("不同进程同时保存，合并计数后仍保留 500 条上限", async t => {
  const root = await folder(t);
  const code = `
    const { createRanking } = require(${JSON.stringify(require.resolve("../utils/hot-memory"))});
    const rank = createRanking({ find: ids => ids.map(_id => ({ _id })) });
    for (let i=0;i<100;i++) rank.addHotVideo({ _id: "a".repeat(24) });
    rank.saveHotVideos().then(ok => { if (!ok) process.exitCode = 1; });
  `;
  await Promise.all(Array.from({ length: 4 }, () => exec(process.execPath, ["-e", code],
    { cwd: root, windowsHide: true, timeout: 15000 })));
  const next = createRanking({ root, find: docs });
  for (let i = 1; i <= 600; i++) next.addHotVideo({ _id: id(i) });
  await next.saveHotVideos();
  const rows = await next.getHotVideos(1000);
  assert.equal(rows.length, 500);
  assert.equal(rows[0].views, 400);
});

test("真实路由上报、语言隔离、返回字段、局部模板、空榜和 canonical", async t => {
  const express = require("express");
  const app = express();
  const root = await folder(t);
  const mod = require("../utils/hot-memory");
  const old = { ...mod };
  Object.assign(mod, createRanking({ root }));
  const Jav = require("../models/Jav");
  const original = Jav.find;
  Jav.find = query => ({
    select() { return this; },
    maxTimeMS() { return this; },
    lean() { return docs(query._id.$in).map(v => ({ ...v, site: v._id === id(2) ? "hanime" : "test" })); },
  });
  const routes = require("../routes");
  app.set("views", path.resolve(__dirname, "../views"));
  app.engine("html", require("ejs").renderFile);
  app.set("view engine", "html");
  app.use(express.json());
  app.use((req, res, next) => {
    const cn = req.path.startsWith("/zh-CN");
    Object.assign(res.locals, {
      IndexSite: "https://example.org", isCN: cn, basePath: cn ? "/zh-CN" : "",
      isMobile: false, siteArr: [], gNav: require("../nav.json"), genreNav: require("../genreNav.json"),
      meta: { title: "首页", keywords: "", desc: "" }, t: s => cn ? "简" + s : s,
      tplLang: "", curSite: "", orders_id: "", frends: [], isProd: false,
    });
    next();
  });
  app.use(routes);
  const server = await new Promise(resolve => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(() => {
    server.close();
    Jav.find = original;
    Object.assign(mod, old);
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const post = value => fetch(base + "/view/online.html", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: value, title: "伪造" }),
  });
  assert.equal((await fetch(base + "/hot")).headers.get("x-robots-tag"), "noindex, follow");
  assert.equal((await post("bad")).status, 400);
  assert.deepEqual(await (await post(id(1))).json(), { code: 0 });
  await post(id(1));
  await post(id(2));
  const cn = await (await fetch(base + "/zh-CN/hot?ajax=1")).json();
  assert.equal(cn.code, 0);
  assert.equal(cn.docs[0].views, 2);
  assert.equal(cn.docs[0].title, "简測試");
  assert.equal(cn.docs[1].title, "測試");
  const tw = await (await fetch(base + "/hot?ajax=1&limit=1")).json();
  assert.equal(tw.docs.length, 1);
  assert.equal(tw.docs[0].title, "測試");
  assert.deepEqual(Object.keys(tw.docs[0]).sort(),
    ["_id", "firstAt", "img", "lastAt", "site", "source", "title", "url", "views", "vipView"]);
  const fragment = await (await fetch(base + "/hot?index=1")).text();
  assert.ok(fragment.includes("/javs/" + id(1) + ".html"));
  assert.ok(!fragment.includes("<html>"));
  const html = await (await fetch(base + "/zh-CN/hot")).text();
  assert.ok(html.includes('rel="canonical" href="' + base + '/zh-CN/hot"'));
});
