"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { gunzipSync } = require("node:zlib");
const { build } = require("../utils/sitemap/generator");
const store = require("../utils/sitemap/store");
const xml = require("../utils/sitemap/xml");
const rules = require("../utils/sitemap/rules");

const origin = "https://example.org";
const id = n => n.toString(16).padStart(24, "0");
const doc = n => ({ _id: id(n), title: "測試", url: "/media", tag: ["自拍", "自拍 (3)"] });

async function folder(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cash-sitemap-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

function sourceOf(rows, calls = []) {
  return async function* (from, to) {
    calls.push([from, to]);
    for (const row of rows) if ((!from || row._id > from) && (!to || row._id <= to)) yield row;
  };
}

test("全量生成、语言、过滤、压缩及跨分片去重", async t => {
  const dir = await folder(t);
  const rows = [doc(1), doc(1), { ...doc(2), site: "hanime" },
    { ...doc(3), disable: 2 }, { ...doc(4), title: "OnlyFans" },
    { ...doc(5), site: "jav-dove" }, { ...doc(6), url: "" },
    { ...doc(7), updatedAt: new Date("2024-01-01") }, doc(8)];
  const result = await build({ origin, dir, source: sourceOf(rows), size: 2 });
  const seen = new Set();
  const read = entry => fs.readFile(store.file(dir, entry), "utf8");
  const index = await read(result.files["sitemap.xml"]);
  for (const [name, entry] of Object.entries(result.files)) {
    if (name === "sitemap.xml") continue;
    assert.ok(index.includes(origin + "/" + name));
    const body = await read(entry);
    assert.equal(gunzipSync(await fs.readFile(store.file(dir, entry, true))).toString(), body);
    assert.doesNotMatch(body, /\/(?:cat|category|search)\//);
    for (const [, loc] of body.matchAll(/<loc>(.*?)<\/loc>/g)) {
      assert.ok(!seen.has(loc));
      seen.add(loc);
    }
  }
  assert.equal(seen.size, 9);
  assert.ok(!seen.has(origin + "/zh-CN/javs/" + id(2) + ".html"));
  assert.match(await read(result.files["sitemap-javs-cn.xml"]), /hreflang="zh-Hant"/);
  assert.doesNotMatch(await read(result.files["sitemap-javs.xml"]), /lastmod/);
  assert.match(await read(result.files["sitemap-javs-2.xml"]), /2024-01-01/);
});

test("增量追加、历史下架、外部删除、旧时间保留、生成中断及锁", async t => {
  const dir = await folder(t);
  const rows = [doc(1), doc(2), doc(3), doc(4)];
  const calls = [];
  const args = { dir, source: sourceOf(rows, calls), origin, size: 2 };
  const first = await build(args);
  calls.length = 0;
  rows.push(doc(5));
  const next = await build({ ...args, now: Date.now() + 1000 });
  assert.deepEqual(calls, [[id(4), null]]);
  assert.deepEqual(first.files["sitemap-javs.xml"], next.files["sitemap-javs.xml"]);
  rows[1].disable = 1;
  await fs.writeFile(path.join(dir, "changes"), id(2) + "\n");
  const update = await build(args);
  calls.length = 0;
  const unchanged = await build(args);
  assert.equal(unchanged.scanned, 0);
  assert.deepEqual(unchanged.files, update.files);
  assert.deepEqual(calls, [[id(5), null]]);
  assert.equal(update.files["sitemap-javs.xml"].count, 1);
  rows.splice(2, 1);
  const checked = await build({ ...args, verify: true });
  assert.equal(checked.files["sitemap-javs-2.xml"].count, 1);
  await assert.rejects(build({ ...args, verify: true, source: async function* () { throw Error("中断"); } }));
  assert.deepEqual(await store.read(dir), checked);
  await store.locked(dir, () => assert.rejects(build(args), { code: "EEXIST" }));
  assert.deepEqual(await store.read(dir, "previous"), unchanged);
});

test("XML 转义、错误参数、时间和文件大小分片", async t => {
  const dir = await folder(t);
  assert.equal(xml.escape("<&>\"'\u0001😀"), "&lt;&amp;&gt;&quot;&apos;😀");
  assert.equal(rules.lastmod("无效", Date.now()), undefined);
  assert.equal(rules.lastmod(Date.now() + 100000, Date.now()), undefined);
  assert.throws(() => rules.origin("https://example.org/foo"));
  await assert.rejects(build({ origin, dir, size: 50001 }));
  const small = await build({ origin, dir, source: sourceOf([doc(1), doc(2)]), bytes: 800 });
  assert.equal(small.blocks.length, 2);
});

test("清空首片后保留旧入口，其余分片地址稳定", async t => {
  const dir = await folder(t);
  const rows = [doc(1), doc(2), doc(3)];
  const args = { dir, origin, source: sourceOf(rows), size: 1 };
  const old = await build(args);
  rows[0].disable = 1;
  const update = await build({ ...args, verify: true });
  assert.deepEqual(update.files["sitemap-javs-2.xml"], old.files["sitemap-javs-2.xml"]);
  assert.equal(update.files["sitemap-javs.xml"].hash, old.files["sitemap-javs-3.xml"].hash);
  assert.ok(!update.files["sitemap-javs-3.xml"]);
});

test("百万记录流式生成", { skip: process.env.TEST_MILLION !== "1" }, async t => {
  const dir = await folder(t);
  async function* source() {
    for (let i = 1; i <= 1000000; i++) yield doc(i);
  }
  const start = Date.now();
  const { files } = await build({ origin, dir, source });
  const parts = Object.values(files).filter(f => f.count);
  assert.equal(parts.length, 100);
  assert.equal(parts.reduce((sum, f) => sum + f.count, 0), 2000000);
  assert.ok(parts.every(f => f.bytes <= 40 * 1024 ** 2 && f.count <= 20000));
  console.log({ seconds: (Date.now() - start) / 1000, peakKB: process.resourceUsage().maxRSS,
    xmlBytes: parts.reduce((s, f) => s + f.bytes, 0), gzipBytes: parts.reduce((s, f) => s + f.compressed, 0) });
});

test("损坏同长度 XML、截断 gzip、损坏清单、拒绝意外空数据", async t => {
  const dir = await folder(t);
  const rows = [doc(1), doc(2)];
  const args = { origin, dir, size: 1, source: sourceOf(rows) };
  const first = await build(args);
  const file = first.files["sitemap-javs.xml"];
  const raw = store.file(dir, file);
  const zip = store.file(dir, file, true);
  const original = await fs.readFile(raw);
  await fs.writeFile(raw, Buffer.alloc(file.bytes));
  await fs.truncate(zip, 12);
  const repaired = await build(args);
  assert.deepEqual(await fs.readFile(raw), original);
  assert.deepEqual(gunzipSync(await fs.readFile(zip)), original);
  assert.ok(await store.valid(dir, repaired.files["sitemap-javs.xml"], true));
  rows.push(doc(3));
  await build(args);
  await fs.writeFile(path.join(dir, "manifest.json"), "{");
  const recovered = await build(args);
  assert.equal(recovered.scanned, 3);
  assert.ok(recovered.files["sitemap-javs-3.xml"]);
  await assert.rejects(build({ ...args, verify: true, source: sourceOf([]) }), /拒绝发布空地图/);
  assert.deepEqual(await store.read(dir), recovered);
  assert.equal(rules.lastmod("2025-02-30", Date.now()), undefined);
  assert.equal(rules.lastmod(1691234567, Date.now()), undefined);
});

test("滚动核对在一日内覆盖所有区间，任务失败保留通知", async t => {
  const dir = await folder(t);
  const rows = Array.from({ length: 8 }, (_, i) => doc(i + 1));
  const args = { origin, dir, size: 2, source: sourceOf(rows) };
  const start = Date.now();
  await build({ ...args, now: start });
  rows[7].disable = 1;
  let result;
  for (let i = 1; i <= 4; i++) {
    result = await build({ ...args, now: start + i * 21600000 });
    assert.equal(result.scanned, 2);
  }
  assert.ok(result.blocks.every(b => b.checked > start));
  assert.equal(result.files["sitemap-javs-4.xml"].count, 1);
  await store.notify([id(2), id(2)], dir);
  rows[1].disable = 1;
  await assert.rejects(build({ ...args, source: async function* () { throw Error("模拟读取失败"); } }));
  const recovered = await build(args);
  assert.equal(recovered.files["sitemap-javs.xml"].count, 1);
  assert.equal(recovered.processed, 1);
});

test("普通及动漫混合数据、减少保护、明确允许批量下架", async t => {
  const dir = await folder(t);
  const rows = Array.from({ length: 300 }, (_, i) => ({
    ...doc(i + 1), site: i % 3 ? "普通" : "hanime", tag: ["自拍", "非白名单", "自拍（3）"],
  }));
  const args = { origin, dir, size: 50, source: sourceOf(rows) };
  const initial = await build(args);
  assert.equal(Object.values(initial.files).reduce((n, entry) => n + (entry.count || 0), 0), 500);
  for (const row of rows) if (row.site === "hanime") row.disable = 1;
  await assert.rejects(build({ ...args, verify: true }), /异常减少/);
  assert.deepEqual(await store.read(dir), initial);
  const next = await build({ ...args, verify: true, allowDrop: true });
  assert.ok(!next.files["sitemap-hanime.xml"]);
});

test("百万混合记录含动漫、下架及无效数据", { skip: process.env.TEST_MILLION !== "1" }, async t => {
  const dir = await folder(t);
  async function* source() {
    for (let n = 1; n <= 1000000; n++) {
      yield { ...doc(n), site: n % 10 === 1 ? "hanime" : "test",
        disable: n % 10 === 2 ? 1 : 0, url: n % 10 === 3 ? "" : "/media",
        updatedAt: n % 2 ? "2025-02-30" : "2024-02-29" };
    }
  }
  const start = Date.now();
  const { files, scanned } = await build({ origin, dir, source });
  const parts = Object.values(files).filter(f => f.count);
  assert.equal(scanned, 1000000);
  assert.equal(parts.length, 150);
  assert.equal(parts.reduce((sum, f) => sum + f.count, 0), 1500000);
  console.log({ 混合用时秒: (Date.now() - start) / 1000, 峰值内存KB: process.resourceUsage().maxRSS });
});

test("启动时自动补齐，未到期跳过，缺片立即重建，到期仅运行一次", async t => {
  const { check, interval } = require("../utils/sitemap/scheduler");
  const dir = await folder(t);
  let time = Date.now();
  let runs = 0;
  let map;
  const period = 60 * 60000;
  const options = {
    dir, site: origin, period, now: () => time,
    run: async () => {
      runs++;
      map = await build({ dir, origin, now: time, source: sourceOf([doc(1)]) });
    },
  };
  if (!process.env.SITEMAP_INTERVAL_MINUTES) assert.equal(interval(), period);
  await Promise.all([check(options), check(options)]);
  assert.equal(runs, 1);
  time += 60000;
  assert.equal(await check(options), period - 60000);
  assert.equal(runs, 1);
  await fs.unlink(store.file(dir, map.files["sitemap-javs.xml"], true));
  await check(options);
  assert.equal(runs, 2);
  time += period;
  await check(options);
  assert.equal(runs, 3);
  assert.equal(await check(options), period);
  assert.equal(runs, 3);
});
