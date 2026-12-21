"use strict";

const fs = require("node:fs/promises");
const { hostname } = require("node:os");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");

async function owner(file) {
  try {
    const text = await fs.readFile(file, "utf8");
    try {
      const value = JSON.parse(text);
      if (Number.isInteger(value)) return { pid: value, host: hostname(), token: "legacy" };
      return value;
    } catch {
      // 刚排他创建的锁可能还未写完，只有长期未完成的文件才可回收。
      const stat = await fs.stat(file);
      return { token: "incomplete", abandoned: Date.now() - stat.mtimeMs > 120000 };
    }
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
}

function dead(info) {
  if (info.abandoned) return true;
  if (info.host !== hostname() || !Number.isSafeInteger(info.pid) || info.pid <= 0) return false;
  try { process.kill(info.pid, 0); } catch (err) { return err.code === "ESRCH"; }
  return false;
}

async function create(file, identity) {
  const handle = await fs.open(file, "wx");
  try { await handle.writeFile(identity); } finally { await handle.close(); }
}

// 同主机确认原进程消失才回收。跨主机、权限不足或仍存活时不强制夺锁。
async function acquire(file, wait = 0) {
  const token = randomUUID();
  const start = Date.now();
  const identity = JSON.stringify({ token, pid: process.pid, host: hostname(), start });
  // Windows 在其他进程刚关闭或删除锁时可能短暂返回共享冲突。
  const transient = err => process.platform === "win32" && ["EPERM", "EBUSY", "EACCES"].includes(err.code) && Date.now() - start < wait;
  for (;;) {
    try {
      await create(file, identity);
      break;
    } catch (err) {
      if (transient(err)) { await sleep(20); continue; }
      if (err.code !== "EEXIST") throw err;
      const info = await owner(file).catch(async e => {
        if (!transient(e)) throw e;
        await sleep(20);
      });
      if (!info) continue;
      if (dead(info) && /^[a-z0-9-]+$/.test(info.token)) {
        const claim = file + "." + info.token + ".recover";
        const won = await create(claim, identity).then(() => true, e => {
          if (e.code !== "EEXIST") throw e;
          return false;
        });
        if (won) {
          try {
            const check = await owner(file);
            if (check?.token === info.token && dead(check)) await fs.unlink(file);
          } finally { await fs.unlink(claim); }
          continue;
        }
      }
      if (Date.now() - start >= wait) throw err;
      await sleep(20 + Math.floor(Math.random() * 30));
    }
  }
  const heartbeat = setInterval(() => {
    const now = new Date();
    fs.utimes(file, now, now).catch(() => {});
  }, 15000);
  heartbeat.unref();
  return async () => {
    clearInterval(heartbeat);
    if ((await owner(file))?.token === token) await fs.unlink(file);
  };
}

module.exports = acquire;
