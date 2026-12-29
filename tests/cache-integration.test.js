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
  let pending="";
  t.mock.method(require("../models/GuestEntry"),"exists",query=>({
    read(){return this;},async maxTimeMS(){return pending===query.eventId;}
  }));
  const row = { _id: "123456789012345678901234", title: "測試", url: "a", site: "test", tag: ["自拍"],
    source: "https://img.test", img: "/a.jpg.webp?x=1&y=2", date: 1000000000000, desc: "描述" };
  let calls = 0;
  Jav.paginate = async (query, { page, limit, select }) => {
    assert.doesNotMatch(select, /\burl\b/);
    calls++;
    await new Promise(resolve => setTimeout(resolve, 20));
    const { url, ...card } = row;
    return { docs: [card], page, limit, totalPages: 300, totalDocs: 12000, hasNextPage: true };
  };
  function chain(value) {
    return { read(){return this;}, maxTimeMS() { return this; }, sort() { return this; }, select(fields) {
        if (typeof fields === "string" && Array.isArray(value)) {
          const keys = new Set(["_id", ...fields.split(" ")]);
          value = value.map(v => Object.fromEntries(Object.entries(v).filter(([k]) => keys.has(k))));
        }
        return this;
      }, skip() { return this; },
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
  app.use(require("helmet")({ contentSecurityPolicy: false }));
  app.use(express.static(path.join(cwd, "public")));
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
    res.locals.isProd = req.headers["x-test-production"] === "1";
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

  const noPlayer = /\/style\/js\/(?:hls|DPlayer|fluidplayer|lazyload)\.min\.js/;
  for (const route of ["/", "/zh-CN", "/cat/abc/", "/tag/abc/", "/genre", "/search/javs?search_query=abc"]) {
    const response = await get(route);
    assert.equal(response.status, 200);
    assert.doesNotMatch(response.body.toString(), noPlayer);
    assert.ok(response.body.toString().includes('src="https://img.test/a.jpg.webp?x=1&amp;y=2"'));
  }
  const cnHome = (await get("/zh-CN?page=2")).body.toString();
  assert.ok(cnHome.includes('rel="canonical" href="https://example.org/zh-CN?page=2"'));
  assert.ok(cnHome.includes('hreflang="zh-Hant" href="https://example.org/?page=2"'));
  assert.ok(cnHome.includes('href="/zh-CN?page=3"'));
  assert.match((await get("/search/javs?search_query=abc")).h["x-robots-tag"], /noindex/);
  assert.equal((await get("/search/javs")).status, 404);
  for (let i = 0; i < 2; i++) {
    const deep = (await get("/zh-CN/cat/abc/201?site=hanime")).body.toString();
    assert.ok(deep.includes('rel="canonical" href="https://example.org/zh-CN/cat/abc/201?site=hanime"'));
    assert.ok(deep.includes('name="robots" content="noindex,follow"'));
  }
  assert.ok((await get("/genre/2")).body.toString().includes('rel="canonical" href="https://example.org/genre/2"'));

  const media = { ...row, _id: "a".repeat(24), url: "/private/index.m3u8?token=secret",
    source: "https://media.test", img: "/cover.jpg", desc: "描述</script>" };
  const legacy = "b".repeat(24);
  const missing = "c".repeat(24);
  const removed = "d".repeat(24);
  const records = new Map([[media._id, media], [removed, { ...media, _id: removed, disable: 1 }]]);
  Jav.findById = id => chain(records.get(String(id)) || null);
  let recommendations = 0;
  const find = Jav.find;
  Jav.find = query => {
    if (!query._id && query.disable && !query.$or) recommendations++;
    return find(query);
  };
  let samples = 0;
  Jav.aggregate = async () => { samples++; return [row]; };
  const OldUrlMap = require("../models/OldUrlMap");
  OldUrlMap.findOne = ({ oldId }) => chain(oldId === legacy ? { newId: media._id } : null);
  OldUrlMap.findOneAndUpdate = () => assert.fail("禁止随机写入映射");
  const watch = id => "/javs/" + id + ".html";
  const originalAllow=process.env.FEEDBACK_GROUP_ALLOW_CN;

  // Earlier cached HTML requires a per-request echo before it starts DPlayer.
  const oldPage = (id, headers = {}) => get("/api/playback/" + id, {
    "X-Requested-With":"XMLHttpRequest", "X-Playback-Check":"fixture-1234", ...headers
  }, "{}");
  const oldResponse = await oldPage(media._id);
  assert.equal(oldResponse.status, 200);
  assert.equal(oldResponse.h["x-playback-check"], "fixture-1234");
  assert.match(oldResponse.h["cache-control"], /no-store/);
  assert.match(oldResponse.h["cdn-cache-control"], /no-store/);
  const oldData = JSON.parse(oldResponse.body);
  assert.match(oldData.url, /^v2\./);
  assert.equal(oldData.source, media.source);
  assert.equal((await oldPage(media._id, {"Sec-Fetch-Site":"cross-site"})).status,403);
  assert.equal((await oldPage("bad")).status,400);
  for (const id of [removed,missing]) assert.equal((await oldPage(id)).status,410);
  pending="delist:"+media._id;
  const blocked = await oldPage(media._id);
  assert.equal(blocked.status,410);
  assert.equal(blocked.h["x-playback-check"],"fixture-1234");
  assert.equal(blocked.body.length,0);
  assert.equal((await get(watch(media._id)+"?ajax=1")).status,404);
  assert.equal((await get(watch(media._id))).status,404);
  pending="";
  assert.equal((await oldPage(media._id)).status,200);
  const originalGroup = process.env.FEEDBACK_GROUP_URL;
  t.after(() => {
    if(originalAllow===undefined) delete process.env.FEEDBACK_GROUP_ALLOW_CN;
    else process.env.FEEDBACK_GROUP_ALLOW_CN=originalAllow;
    if (originalGroup === undefined) delete process.env.FEEDBACK_GROUP_URL;
    else process.env.FEEDBACK_GROUP_URL = originalGroup;
  });
  delete process.env.FEEDBACK_GROUP_URL;
  const defaultPage = (await get(watch(media._id))).body.toString();
  assert.ok(!defaultPage.includes('https://t.me/+'));
  const endpoint="/api/feedback-group";
  delete process.env.FEEDBACK_GROUP_ALLOW_CN;
  assert.equal((await get(endpoint,{"X-Browser-Language":"zh-Hans-CN"})).status,403);
  assert.equal((await get(endpoint,{"accept-language":"zh-CN,en;q=0.5"})).status,403);
  assert.equal((await get(endpoint,{"cf-ipcountry":"CN"})).status,403);
  assert.equal((await get(endpoint,{"accept-language":"zh-TW"})).status,200);
  assert.ok((await get("/zh-CN"+watch(media._id))).body.toString().includes('class="feedback-group"'));
  for (const value of ["", "javascript:void(0)", "https://"]) {
    process.env.FEEDBACK_GROUP_URL = value;
    assert.ok(!(await get(watch(media._id))).body.toString().includes('<a class="feedback-group"'));
  }
  process.env.FEEDBACK_GROUP_URL = "https://group.example/join?a=1&b=2";
  process.env.FEEDBACK_GROUP_ALLOW_CN = "1";
  const enabled=await get(endpoint,{"cf-ipcountry":"CN"});
  assert.equal(JSON.parse(enabled.body).url,process.env.FEEDBACK_GROUP_URL);
  assert.match(enabled.h["cache-control"],/no-store/);
  for (const prefix of ["", "/zh-CN"]) {
    const headers = prefix ? { "x-test-production": "1" } : {};
    const page = await get(prefix + watch(media._id), headers);
    const html = page.body.toString();
    assert.equal(page.status, 200, html.slice(0, 500));
    assert.ok(html.includes('data-endpoint="'+endpoint+'"'));
    assert.ok(!html.includes("group.example"));
    assert.ok(html.includes(prefix ? "官方讨论组" : "官方討論組"));
    assert.ok(!html.includes('/style/js/fluidplayer.min.js'));
    assert.ok(html.includes('loading="lazy"'));
    assert.ok(!html.includes('fetchpriority="high"'));
    const ld = JSON.parse(html.split('<script type="application/ld+json">')[1].split("</script>")[0]);
    assert.equal(ld.embedUrl, "https://example.org" + prefix + "/player" + watch(media._id));
    assert.equal(ld.contentUrl, undefined);
    assert.equal(ld.thumbnailUrl[0], "https://media.test/cover.jpg");
    assert.equal(ld.description, (prefix ? "简" : "") + media.desc);
    const player = await get(new URL(ld.embedUrl).pathname, headers);
    assert.ok(!player.body.toString().includes("group.example"));
    assert.equal(player.status, 200);
    for (const response of [page, player]) assert.match(response.h["cache-control"], /no-store/);
    assert.equal(player.h["x-frame-options"], "SAMEORIGIN");
    assert.match(player.h["x-robots-tag"], /noindex/);
    for (const body of [html, player.body.toString()]) {
      assert.doesNotMatch(body, /placeholder\/|token=secret|private\/index/);
      assert.ok(!body.includes("/api/playback/"));
      assert.match(body,/id="video-in"[^>]+value="v2\./);
      assert.match(body,/data-vast="https:\/\/kutajyxosicary/);
      // 在模拟浏览器中执行页面实际内联的脚本，校验播放器收到完整带签名地址。
      const input = { value: body.match(/id="video-in"[^>]+value="([^"]+)"/)[1],
        removeAttribute() {}, getAttribute: key => key === "data-source" ? media.source : "" };
      const script = body.split('id="video-in"')[1].split("<script>")[1].split("</script>")[0];
      let playback;
      require("node:vm").runInNewContext(script, {
        atob, window: {},
        document: { getElementById: () => input, createElement: () => new URL("https://example.org") },
        DPlayer: function (opts) { playback = opts.video; this.on = () => {}; },
      });
      assert.equal(playback.url, media.source + media.url);
      assert.equal(playback.type, "customHls");
      assert.equal(input.value, "");
      assert.equal(body.match(/<video\b/g)?.length, 1);
    }
  }
  const mapped = await get(watch(legacy));
  assert.equal(mapped.status, 200);
  assert.ok(mapped.body.toString().includes('rel="canonical" href="https://example.org' + watch(media._id) + '"'));
  for (const id of ["invalid", missing, removed]) {
    const unavailable = await get(watch(id));
    assert.equal(unavailable.status, 404);
    assert.doesNotMatch(unavailable.body.toString(), noPlayer);
    assert.equal((await get("/player" + watch(id))).status, 404);
  }
  assert.equal(samples, 0);
  for (const route of ["/", "/cat/abc/", "/tag/abc/", "/genre", "/search/javs?search_query=abc"]) {
    const json = await ajax(route + (route.includes("?") ? "&" : "?") + "ajax=1");
    assert.equal(Object.hasOwn(json.docs[0], "url"), false);
  }
  const beforeMiss = recommendations;
  const burst = await Promise.all(Array.from({ length: 12 }, () => get(watch(missing))));
  assert.ok(burst.every(response => response.status === 404));
  assert.equal(beforeMiss, 1);
  assert.equal(recommendations, beforeMiss);
  const checkCanary = require("../scripts/check-canary");
  await checkCanary(server.address().port, "https://example.org", media._id);
  await assert.rejects(checkCanary(server.address().port, "https://example.org", missing), /404/);
  records.set(legacy, { ...media, _id: legacy, title: "已找回" });
  await require("../utils/pageCache").changed(legacy);
  assert.match((await get(watch(legacy))).body.toString(), /已找回/);
  records.set(legacy,{...media,_id:legacy,disable:1});
  await require("../utils/pageCache").changed(legacy,true);
  for(const prefix of ["","/zh-CN","/player"]){
    assert.equal((await get(prefix+watch(legacy))).status,404);
  }

  records.set(legacy,{...media,_id:legacy,disable:0});
  await require("../utils/pageCache").changed(legacy,true);
  assert.equal((await get(watch(legacy))).status,200);
  // 检查真正传给 upsert 的字段，而不仅是接口返回的 JSON。
  const source = "https://cdn.example";
  const url = "/vod/index.m3u8?sig=A%2FB%3D#track";
  const signed = "/cover.jpg.webp?sig=A%2FB%3D&size=640";
  let saved;
  Jav.findOneAndUpdate = (filter, update, options) => {
    assert.equal(options.upsert, true);
    saved = update.$set;
    return chain({ ...row, ...saved });
  };
  for (const [img, expected] of [
    ["/91rb10806601/index.jpg#</script><script src='https://example.org/x.js'></script><script>", "/91rb10806601/index.jpg"],
    [String.raw`/91rb37459/index.jpg#\u003C/script\u003E\u003Cscript\u003E`, "/91rb37459/index.jpg"],
    [signed + "#%3C%2FScRiPt%3E", signed],
    [signed + "#%253cscript%253e", signed],
    [signed + "#&lt;/script&gt;", signed],
    [signed + "#&#60;script&#62;", signed],
    [signed, signed],
    ["https://img.example/a.svg#thumb", "https://img.example/a.svg#thumb"],
    ["//img.example/中文.jpg", "//img.example/中文.jpg"],
    ["/img.jpg#script-icon", "/img.jpg#script-icon"],
    ["/bad<script>", undefined], ["javascript:void(0)", undefined],
    [null, undefined], ["", undefined], [{ bad: true }, undefined], [undefined, undefined],
  ]) {
    const payload = { id: "a", site: "test", img, source, url };
    const reply = await get("/users/resource", { "content-type": "application/json" }, JSON.stringify(payload));
    assert.equal(reply.status, 200);
    assert.equal(Object.hasOwn(saved, "img"), expected !== undefined);
    assert.equal(saved.img, expected);
    assert.equal(saved.source, source);
    assert.equal(saved.url, url);
    assert.equal(JSON.parse(reply.body).data.img, expected ?? row.img);
  }
  Jav.findOneAndUpdate=(_,update)=>{
    assert.equal(Object.hasOwn(update.$set,"url"),false);
    assert.equal(Object.hasOwn(update.$set,"paidDelisted"),false);
    assert.equal(Object.hasOwn(update.$set,"disable"),false);
    return chain({...media,disable:1});
  };

  pending="delist:"+media._id;
  const refresh=await get("/users/resource",{"content-type":"application/json"},
    JSON.stringify({id:"a",site:"test",disable:0}));
  assert.equal(JSON.parse(refresh.body).data.disable,1);
  pending="";
  t.mock.method(Jav,"updateOne",async()=>assert.fail("采集不能改变上下架状态"));
  const normal=await get("/users/resource",{"content-type":"application/json"},
    JSON.stringify({id:"a",site:"test",title:"更新标题"}));
  assert.equal(normal.status,200);
  assert.equal(JSON.parse(normal.body).data.disable,1);
  assert.equal((await get("/users/resource",{"content-type":"application/json"},
    JSON.stringify({id:"a",site:"test",disable:1,url:""}))).status,200);
});
