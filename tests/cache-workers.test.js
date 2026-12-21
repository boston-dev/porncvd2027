"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const store = require("../utils/sitemap/store");

async function folder(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cash-workers-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

// 子进程只在临时工作区运行，不加载应用入口或环境文件。
function worker(dir, fn, index = 0) {
  const code = `
    const path = require("node:path");
    const fs = require("node:fs/promises");
    const utils = ${JSON.stringify(path.resolve(__dirname, "../utils"))};
    const store = require(path.join(utils, "sitemap/store"));
    const cache = require(path.join(utils, "pageCache"));
    const disk = require(path.join(utils, "cache/disk"));
    (${fn.toString()})(${index}).catch(err => { console.error(err); process.exitCode = 1; });
  `;
  return run(process.execPath, ["-e", code], { cwd: dir, windowsHide: true, timeout: 15000,
    env: { ...process.env, SITE_URL: "https://example.org", CACHE_ENABLED: "1",
      PAGE_DISK_CACHE_ENABLED: "1", CACHE_STATS: "0", NODE_ENV: "test" } });
}

test("生成进程未执行 finally 就退出，下一进程回收残留锁", async t => {
  const dir = await folder(t);
  await worker(dir, async () => store.locked(".", async () => process.exit(0)));
  await fs.stat(path.join(dir, "build.lock"));
  assert.equal(await store.locked(dir, async () => "已恢复"), "已恢复");
  await assert.rejects(fs.stat(path.join(dir, "build.lock")), { code: "ENOENT" });
});

test("四进程写入、轮换及读取通知，所有变更均可追溯", async t => {
  const dir = await folder(t);
  await Promise.all(Array.from({ length: 4 }, (_, i) => worker(dir, async i => {
    for (let j = 0; j < 10; j++) {
      const id = (i * 10 + j).toString(16).padStart(24, "0");
      await store.notify(id, ".");
      if (!(j % 3)) await store.rotate(".");
    }
  }, i)));
  await store.rotate(dir);
  const logs = (await fs.readdir(dir)).filter(f => f.startsWith("pending-"));
  const contents = await Promise.all(logs.map(f => fs.readFile(path.join(dir, f), "utf8")));
  const ids = contents.join("").trim().split("\n");
  assert.equal(ids.length, 40);
  assert.equal(new Set(ids).size, 40);
});

test("四个工作进程共享深分页，列表仅回源一次", async t => {
  const dir = await folder(t);
  await Promise.all(Array.from({ length: 4 }, () => worker(dir, async () => {
    const req = { headers: { host: "example.org" }, query: {} };
    const res = { locals: { IndexSite: process.env.SITE_URL, siteArr: [] },
      setHeader() {}, send() {}, render(name, result, done) {
        done(null, "<!doctype html><html>测试</html>");
      } };
    await cache.respond(req, res, { type: "home", page: 200, realtime: false }, async () => {
      await fs.appendFile("loads", "1");
      await new Promise(resolve => setTimeout(resolve, 100));
      return { docs: [{ _id: "a".repeat(24) }] };
    });
  })));
  assert.equal(await fs.readFile(path.join(dir, "loads"), "utf8"), "1");
});

test("跨进程定向失效，连续写入保留无关详情", async t => {
  const dir = await folder(t);
  const reader = worker(dir, async () => {
    let calls = 0;
    const get = id => cache.data("detail", [id], () => ({ _id: id, n: ++calls }), 30000);
    await get("a".repeat(24));
    await get("b".repeat(24));
    await fs.writeFile("ready", "1");
    for (let n = 0; n < 200; n++) {
      if (await fs.stat("done").catch(() => null)) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => setTimeout(resolve, 1100));
    const a = await get("a".repeat(24));
    const b = await get("b".repeat(24));
    console.log([a.n, b.n, calls].join(","));
  });
  for (let n = 0; n < 200; n++) {
    if (await fs.stat(path.join(dir, "ready")).catch(() => null)) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  await worker(dir, async () => {
    await Promise.all(Array.from({ length: 100 }, (_, i) => cache.changed(i ? i.toString(16).padStart(24, "0") : "a".repeat(24))));
    await fs.writeFile("done", "1");
  });
  assert.equal((await reader).stdout.trim(), "3,2,3");
});

test("磁盘连续异常后暂时退避，查询仍正常返回", async t => {
  const dir = await folder(t);
  const result = await worker(dir, async () => {
    let calls = 0;
    disk.read = async () => { calls++; throw new Error("模拟权限错误"); };
    const req = { headers: {}, query: {} };
    const res = { locals: { IndexSite: process.env.SITE_URL, siteArr: [] },
      setHeader() {}, send(body) { return body; }, render(name, data, done) { done(null, "正常"); } };
    for (let page = 200; page < 220; page++) {
      const body = await cache.respond(req, res, { type: "home", page, realtime: false }, async () => ({ docs: [] }));
      if (body !== "正常") throw Error("降级失败");
    }
    console.log(calls);
  });
  assert.equal(result.stdout.trim(), "3");
});
