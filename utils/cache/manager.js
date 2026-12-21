"use strict";

class Busy extends Error {
  constructor() {
    super("缓存回源等待超时或队列已满");
    this.code = "CACHE_BUSY";
  }
}

// 有界估算，避免为拒绝的大对象先分配完整序列化副本。
function estimate(value, left, depth = 0) {
  if (typeof value === "string") return 32 + value.length * 2;
  if (!value || typeof value !== "object") return 16;
  if (Buffer.isBuffer(value)) return value.length + 64;
  if (depth > 12 || (Array.isArray(value) && value.length * 16 > left)) return Infinity;
  let bytes = 64;
  for (const k in value) {
    if (!Object.hasOwn(value, k)) continue;
    bytes += 32 + k.length * 2 + estimate(value[k], left - bytes, depth + 1);
    if (bytes > left) break;
  }
  return bytes;
}

class Cache {
  constructor({ items = 2000, bytes = 64 * 1024 ** 2, maxEntry = 512 * 1024,
    concurrency = 32, queueLimit = 128, maxWaiters = 2048, timeout = 15000, jitter = 0.1, now = Date.now } = {}) {
    Object.assign(this, { items, bytes, maxEntry, concurrency, queueLimit, maxWaiters, timeout, jitter, now });
    this.entries = new Map();
    this.pending = new Map();
    this.queue = new Set();
    this.running = this.used = this.waiters = 0;
    this.counts = { hit: 0, miss: 0, merged: 0, stale: 0, errors: 0, rejected: 0, timeout: 0 };
  }

  delete(key) {
    this.pending.delete(key);
    this.drop(key);
  }

  drop(key) {
    const old = this.entries.get(key);
    if (old) this.used -= old.size;
    this.entries.delete(key);
  }

  invalidateNamespace(namespace) {
    for (const map of [this.entries, this.pending]) {
      for (const key of map.keys()) {
        if (!namespace || key.startsWith(namespace + ":")) this.delete(key);
      }
    }
  }

  clearExpired() {
    for (const [key, entry] of this.entries) {
      if (entry.until <= this.now()) this.drop(key);
    }
  }

  get(key, stale = false) {
    const entry = this.entries.get(key);
    if (!entry) return;
    const now = this.now();
    if (entry.until <= now) return this.drop(key);
    if (!stale && now >= entry.expires) return;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key, value, ttl, stale = 0) {
    this.delete(key);
    if (!(ttl > 0 && Number.isFinite(ttl)) || value === undefined) return;
    try {
      const size = 128 + key.length * 2 + estimate(value, this.maxEntry);
      if (size > Math.min(this.bytes, this.maxEntry) || this.items < 1) return;
      while (this.entries.size >= this.items || this.used + size > this.bytes) {
        this.drop(this.entries.keys().next().value);
      }
      const expires = this.now() + ttl * (1 - this.jitter * Math.random());
      this.entries.set(key, { value, size, expires, until: expires + stale });
      this.used += size;
    } catch {
      this.counts.errors++;
    }
  }

  async getOrSet(key, loader, { ttl, stale = 0, refresh = false, status } = {}) {
    const hit = refresh ? undefined : this.get(key);
    if (hit !== undefined) {
      this.counts.hit++;
      status?.("MEMORY");
      return hit;
    }
    const old = refresh ? undefined : this.get(key, true);
    const task = this.pending.get(key);
    // 首个请求负责刷新，其他请求允许读取旧值，不在响应后启动独立渲染。
    if (old !== undefined && (task || this.running >= this.concurrency ||
        this.entries.get(key)?.retryAt > this.now())) {
      this.counts.stale++;
      status?.("STALE");
      return old;
    }
    if (task) {
      if (this.waiters >= this.maxWaiters) {
        this.counts.rejected++;
        throw new Busy();
      }
      this.counts.merged++;
      this.waiters++;
      status?.("MERGED");
      try { return await task; } finally { this.waiters--; }
    }
    if (this.running >= this.concurrency && this.queue.size >= this.queueLimit) {
      this.counts.rejected++;
      throw new Busy();
    }
    this.counts.miss++;
    status?.("MISS");
    let resolve, reject;
    const result = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    const current = () => this.pending.get(key) === result;
    const fail = err => {
      if (current() && old !== undefined && this.get(key, true) !== undefined) {
        this.entries.get(key).retryAt = this.now() + 3000;
        this.counts.stale++;
        status?.("STALE");
        resolve(old);
      } else reject(err);
    };
    // 超时只结束等待，执行名额及同键合并记录一直保留到实际查询结束。
    const timer = setTimeout(() => {
      this.counts.timeout++;
      fail(new Busy());
      if (this.queue.delete(start) && current()) this.pending.delete(key);
    }, this.timeout);
    const start = async () => {
      this.running++;
      try {
        const value = await loader(current);
        if (current()) this.set(key, value, typeof ttl === "function" ? ttl(value) : ttl,
          typeof stale === "function" ? stale(value) : stale);
        resolve(value);
      } catch (err) {
        this.counts.errors++;
        fail(err?.code === 50 || err?.codeName === "MaxTimeMSExpired" ? new Busy() : err);
      } finally {
        clearTimeout(timer);
        if (current()) this.pending.delete(key);
        this.running--;
        const next = this.queue.values().next().value;
        if (next) {
          this.queue.delete(next);
          next();
        }
      }
    };
    this.pending.set(key, result);
    if (this.running < this.concurrency) start();
    else this.queue.add(start);
    return result;
  }

  refresh(key, loader, options) {
    return this.getOrSet(key, loader, { ...options, refresh: true });
  }

  stats() {
    return { ...this.counts, entries: this.entries.size, bytes: this.used,
      pending: this.pending.size, running: this.running, queued: this.queue.size, waiters: this.waiters };
  }
}

Cache.Busy = Busy;
module.exports = Cache;
