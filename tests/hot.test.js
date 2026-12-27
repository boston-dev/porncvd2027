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

test("兜底文件独立于实时计数、重启及连续 24 小时未播放过期", async t => {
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
  const fallback = await next.getHotVideos();
  assert.deepEqual(fallback.map(row => [row._id, row.views]), [[id(1), 0]]);
  next.addHotVideo({ _id: id(2) });
  await next.saveHotVideos();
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
  assert.equal(cn.docs.length, 2);
  assert.equal(cn.docs[0].views, 1);
  cn.docs.sort((a, b) => a._id.localeCompare(b._id));
  assert.equal(cn.docs[0].title, "简測試");
  assert.equal(cn.docs[1].title, "測試");
  const tw = await (await fetch(base + "/hot?ajax=1&limit=1")).json();
  assert.equal(tw.docs.length, 1);
  assert.equal(tw.docs[0].title, "測試");
  assert.deepEqual(Object.keys(tw.docs[0]).sort(),
    ["_id", "firstAt", "img", "lastAt", "site", "source", "title", "url", "views", "vipView"]);
  const fragment = await (await fetch(base + "/hot?index=1")).text();
  assert.ok(fragment.includes("/javs/" + id(1) + ".html"));
  assert.ok(fragment.includes('fetchpriority="high"'));
  assert.doesNotMatch(fragment, /data-src=|class="[^"]*lazyload/);
  assert.ok(!fragment.includes("<html>"));
  const html = await (await fetch(base + "/zh-CN/hot")).text();
  assert.doesNotMatch(html, /\/style\/js\/(?:hls|DPlayer|fluidplayer|lazyload)\.min\.js/);
  assert.ok(html.includes('rel="canonical" href="' + base + '/zh-CN/hot"'));
});

test("文件冷启动、去重、禁用过滤、实时优先、补满 48 条且不写回历史播放量", async t => {
  const root = await folder(t);
  const file = path.join(root, "data", "hot-videos.json");
  await fs.mkdir(path.dirname(file));
  const seed = [null, { _id: "bad" }, { _id: id(1) },
    ...Array.from({ length: 80 }, (_, i) => ({ _id: id(i + 1), views: 99999, lastAt: Date.now() }))];
  await fs.writeFile(file, JSON.stringify(seed));
  let queries = 0;
  const rank = createRanking({ root, find: ids => {
    queries++;
    return docs(ids.reverse()).filter(d => d._id !== id(2)).map(d => ({ ...d, disable: d._id === id(3) }));
  } });
  const cold = await rank.getHotVideos();
  assert.equal(cold.length, 48);
  assert.deepEqual(cold.slice(0, 2).map(d => d._id), [id(1), id(4)]);
  assert.ok(cold.every(d => d.views === 0));
  assert.equal(queries, 1);
  rank.addHotVideo({ _id: id(40) });
  assert.equal(await rank.saveHotVideos(), true);
  const warm = await rank.getHotVideos();
  assert.equal(warm[0]._id, id(40));
  assert.equal(warm[0].views, 1);
  assert.equal(new Set(warm.map(d => d._id)).size, 48);
  const counts = JSON.parse(await fs.readFile(path.join(root, ".page-cache/hot-v1/counts.json")));
  assert.deepEqual(counts.map(d => d.views), [1]);
  assert.equal(await fs.readFile(file, "utf8"), JSON.stringify(seed));
  await fs.writeFile(file, "{");
  rank.addHotVideo({ _id: id(40) });
  await rank.saveHotVideos();
  assert.deepEqual((await rank.getHotVideos()).map(d => d.views), [2]);
});

test("相同来源重复上报、单 IP 限额、窗口恢复及快照刷新", async t => {
  const root = await folder(t);
  let time = Date.now();
  const rank = createRanking({ root, now: () => time, find: docs });
  const report = (i, ip = "127.0.0.1") => rank.addHotVideo({ _id: id(i) }, ip, "测试");
  for (let i = 0; i < 100; i++) report(1);
  report(1, "127.0.0.2");
  assert.equal((await rank.getHotVideos())[0].views, 2);
  for (let i = 2; i <= 100; i++) report(i);
  assert.equal((await rank.getHotVideos()).length, 1);
  time += 30000;
  assert.equal((await rank.getHotVideos()).length, 60);
  time += 30000;
  report(1);
  assert.equal((await rank.getHotVideos())[0].views, 3);
});

test("十万次上报不查询数据库、满缓冲保留已有计数、千次并发读取共用快照", async t => {
  const root = await folder(t);
  let queries = 0;
  const rank = createRanking({ root, find: ids => {
    queries++;
    assert.ok(ids.length <= 500);
    return docs(ids);
  } });
  for (let i = 1; i <= 100000; i++) rank.addHotVideo({ _id: id(i) });
  for (let i = 0; i < 10; i++) rank.addHotVideo({ _id: id(1) });
  assert.equal(queries, 0);
  const lists = await Promise.all(Array.from({ length: 1000 }, () => rank.getHotVideos(48)));
  assert.equal(queries, 1);
  assert.ok(lists.every(list => list.length === 48 && list[0].views === 11));
  assert.ok(lists[0].every(row => parseInt(row._id, 16) <= 10000));
});
