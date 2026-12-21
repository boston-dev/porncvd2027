"use strict";

const path = require("node:path");
const { spawn } = require("node:child_process");
const store = require("./store");
const { origin } = require("./rules");

const minute = 60000;
function interval() {
  const minutes = Number(process.env.SITEMAP_INTERVAL_MINUTES);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440 ? minutes * minute : 60 * minute;
}

function launch() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve(__dirname, "../../scripts/build-sitemap.js")], {
      windowsHide: true, stdio: ["ignore", "inherit", "inherit"],
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error("生成进程退出：" + (signal || code)));
    });
  });
}

async function remaining(dir, site, period, now) {
  const current = await store.read(dir).catch(err => {
    if (err instanceof SyntaxError) return null;
    throw err;
  });
  if (!current || current.site !== site || !Number.isFinite(current.reviewAt)) return 0;
  const age = now() - current.reviewAt;
  if (age < 0 || age >= period) return 0;
  for (const entry of Object.values(current.files)) {
    if (!await store.valid(dir, entry)) return 0;
  }
  return period - age;
}

// 多个工作进程启动时，仅持有调度锁的进程检查并启动生成脚本。
// 子进程仍使用原生成锁，与手动执行的任务互斥。
async function check({ dir = store.root, site = origin(process.env.SITE_URL),
  period = interval(), now = Date.now, run = launch } = {}) {
  try {
    return await store.locked(dir, async () => {
      const delay = await remaining(dir, site, period, now);
      if (delay) return delay;
      await run();
      return Math.max(minute, await remaining(dir, site, period, now));
    }, "schedule");
  } catch (err) {
    if (err.code === "EEXIST") return minute;
    throw err;
  }
}

function start() {
  if (process.env.SITEMAP_AUTO_UPDATE === "0") return;
  async function tick() {
    let delay = minute;
    try {
      delay = await check();
    } catch (err) {
      console.warn("[网站地图] 自动更新失败，1 分钟后重试", err.message);
    }
    setTimeout(tick, delay).unref();
  }
  void tick();
}

module.exports = { start, check, interval };
