"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const Cache = require("../utils/cache/manager");
const { pageKey } = require("../utils/cache/keys");
const disk = require("../utils/cache/disk");

test("LRU、容量、过期、空值及主动失效", async () => {
  let time = 0;
  const c = new Cache({ items: 2, bytes: 1024, now: () => time, jitter: 0 });
  c.set("a:1", 1, 10);
  c.set("a:2", 2, 10);
  assert.equal(c.get("a:1"), 1);
  c.set("b:1", 3, 10);
  assert.equal(c.get("a:2"), undefined);
  c.invalidateNamespace("a");
  assert.equal(c.get("a:1"), undefined);
  assert.equal(c.get("b:1"), 3);
  c.set("big", "x".repeat(1024), 100);
  assert.equal(c.get("big"), undefined);
  time = 10;
  c.clearExpired();
  assert.equal(c.stats().bytes, 0);
  for (let i = 0; i < 10000; i++) c.set("a:" + i, i, 20);
  assert.equal(c.stats().entries, 2);
  let calls = 0;
  for (let i = 0; i < 2; i++) await c.getOrSet("empty", () => { calls++; return []; }, { ttl: 10 });
  assert.equal(calls, 1);
});

test("千次并发一次加载、加载异常清理、写入期间失效", async () => {
  const c = new Cache();
  let count = 0;
  const load = () => c.getOrSet("one", async () => ++count, { ttl: 1000 });
  const results = await Promise.all(Array.from({ length: 1000 }, load));
  assert.ok(results.every(value => value === 1));
  assert.equal(c.stats().merged, 999);
  assert.equal(c.stats().waiters, 0);
  await assert.rejects(c.getOrSet("fail", () => { throw Error("查询失败"); }, { ttl: 1 }));
  assert.equal(c.stats().pending, 0);
  let finish;
  const promise = c.refresh("one", () => new Promise(resolve => { finish = resolve; }), { ttl: 1000 });
  await Promise.resolve();
  c.delete("one");
  assert.equal(await load(), 2);
  finish(3);
  await promise;
  assert.equal(c.get("one"), 2);
});

test("允许旧值时刷新失败仍有有效期限", async () => {
  let now = 0;
  const c = new Cache({ now: () => now, jitter: 0 });
  c.set("a", 1, 10, 20);
  now = 11;
  assert.equal(await c.getOrSet("a", async () => { throw Error("失败"); }), 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(c.stats().errors, 1);
  now = 31;
  assert.equal(c.get("a", true), undefined);
});

test("语言、页码、筛选、域名、设备、响应和文件路径隔离", () => {
  const base = { page: 200, name: "../測試", origin: "https://example.org" };
  const ids = [{}, { page: 201 }, { site: "hanime" }, { lang: "cn" },
    { ajax: true }, { mobile: true }, { origin: "https://other.example" }]
    .map(opts => pageKey("tag", { ...base, ...opts }));
  ids.push(pageKey("cat", base));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(disk.fileFor(ids[0]).startsWith(disk.root));
  assert.throws(() => disk.fileFor("../:v2:abc"));
});

test("容量耗尽时同键仍合并、队列有上限、等待超时不释放执行名额", async () => {
  const c = new Cache({ concurrency: 2, queueLimit: 1, timeout: 1000 });
  let finish;
  let calls = 0;
  let peak = 0;
  const gate = new Promise(resolve => { finish = resolve; });
  const load = k => c.getOrSet(k, async () => {
    calls++;
    peak = Math.max(peak, c.stats().running);
    await gate;
    return k;
  }, { ttl: 100 });
  const jobs = [load("a"), load("b"), ...Array.from({ length: 50 }, () => load("c"))];
  assert.equal(c.stats().queued, 1);
  await assert.rejects(load("d"), { code: "CACHE_BUSY" });
  finish();
  await Promise.all(jobs);
  assert.equal(peak, 2);
  assert.equal(calls, 3);
  assert.equal(c.stats().merged, 49);
  assert.equal(c.stats().running, 0);

  const slow = new Cache({ concurrency: 1, timeout: 20 });
  let executions = 0;
  const run = () => slow.getOrSet("slow", () => new Promise(resolve => {
    executions++;
    finish = resolve;
  }), { ttl: 1000 });
  await assert.rejects(run(), { code: "CACHE_BUSY" });
  await assert.rejects(run(), { code: "CACHE_BUSY" });
  await assert.rejects(slow.getOrSet("queued", () => 3), { code: "CACHE_BUSY" });
  assert.equal(slow.stats().running, 1);
  assert.equal(executions, 1);
  finish(2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await run(), 2);
  assert.equal(slow.stats().pending, 0);
});

test("缓存长序列、超大对象、刷新失败退避", async () => {
  let now = 0;
  const c = new Cache({ items: 500, bytes: 200000, now: () => now });
  for (let round = 0; round < 100; round++) {
    for (let i = 0; i < 1000; i++) c.set("k" + i, { body: "x".repeat(i) }, 100);
    assert.ok(c.stats().bytes <= 200000 && c.stats().entries <= 500);
    now += 101;
    c.clearExpired();
    assert.equal(c.stats().bytes, 0);
  }
  c.set("huge", { docs: new Array(100000) }, 30);
  assert.equal(c.get("huge"), undefined);
  c.set("old", "旧值", 100, 5000);
  now += 101;
  let attempts = 0;
  for (let i = 0; i < 50; i++) {
    const v = await c.getOrSet("old", async () => { attempts++; throw Error("模拟失败"); });
    assert.equal(v, "旧值");
  }
  assert.equal(attempts, 1);
});

test("同键等待者达到上限时拒绝额外请求，加载结束后归零", async () => {
  const c = new Cache({ maxWaiters: 1 });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const run = () => c.getOrSet("k", () => gate, { ttl: 1000 });
  const first = run();
  const follower = run();
  await assert.rejects(run(), { code: "CACHE_BUSY" });
  release(42);
  assert.deepEqual(await Promise.all([first, follower]), [42, 42]);
  assert.equal(c.stats().waiters, 0);
});
