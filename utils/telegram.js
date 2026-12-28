"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const lock = require("./cache/lock");
const { getHotVideos } = require("./hot-memory");

function card(row, origin) {
  const id = String(row._id);
  const title = String(row.title || "").trim().slice(0, 850);
  if (!title || !/^[a-f0-9]{24}$/i.test(id)) return;
  const img = String(row.img || "").trim();
  const src = String(row.source || "").trim();
  let photo;
  if (img) {
    const prefix = !src || /^(https?:)?\/\//i.test(img) ? "" :
      src + (src.endsWith("/") || img.startsWith("/") ? "" : "/");
    try {
      const url = new URL(prefix + img, origin);
      if (/^https?:$/.test(url.protocol) && !url.username && !url.password) photo = url.href;
    } catch { /* 无效封面使用文字 */ }
  }
  const caption = "🔥 热门视频\n" + title + (row.views ? "\n播放量 " + row.views : "");
  return { id, title, views: row.views || 0, photo, caption, reply_markup: { inline_keyboard: [[
    { text: "▶ 在线观看", url: origin + "/zh-CN/javs/" + id + ".html" },
    { text: "更多热门", url: origin + "/zh-CN/hot" }
  ]] } };
}

async function send(token, chat, item, request = fetch) {
  let photo = item.photo;
  for (let attempt = 0; attempt < 3; attempt++) {
    const payload = { chat_id: chat, reply_markup: item.reply_markup,
      ...(photo ? { photo, caption: item.caption } :
        { text: item.caption, link_preview_options: { is_disabled: true } }) };
    const response = await request("https://api.telegram.org/bot" + token +
      (photo ? "/sendPhoto" : "/sendMessage"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(20000)
    });
    const result = await response.json();
    if (result.ok) return;
    if (photo && result.error_code === 400 && /photo|image|file|url content|media/i.test(result.description)) {
      photo = null;
      continue;
    }
    const delay = result.parameters?.retry_after;
    if (result.error_code === 429 && delay > 0 && delay <= 60 && attempt < 2) {
      await sleep(delay * 1000);
      continue;
    }
    throw new Error("Telegram API " + result.error_code);
  }
  throw new Error("Telegram API retry limit");
}

async function run({ batch = null, preview = false, list = false, selected = null, env, dir = path.resolve(".telegram"),
  rank = getHotVideos, deliver = send, now = Date.now } = {}) {
  env ??= await loadConfig();
  const chat = env.TG_CHAT_ID;
  const site = new URL(env.SITE_URL);
  const limit = Number(env.TG_PUSH_LIMIT || 3);
  const minutes = Number(env.TG_PUSH_INTERVAL || 60);
  if (!/^-\d+$/.test(chat || "") || site.protocol !== "https:" ||
      !Number.isInteger(limit) || limit < 1 || limit > 10 ||
      !Number.isSafeInteger(minutes) || minutes < 1) throw new Error("Invalid TG configuration");
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, chat + ".json");
  const unlock = list || preview ? async () => {} : await lock(file + ".lock");
  try {
    let state = { next: 0, sent: {} };
    try { state = JSON.parse(await fs.readFile(file, "utf8")); }
    catch (err) { if (err.code !== "ENOENT") throw err; }
    if (!batch && !list && selected === null && state.next > now()) return [];
    for (const [id, time] of Object.entries(state.sent)) {
      if (now() - time >= 7 * 86400000) delete state.sent[id];
    }
    const cards = (await rank(48)).map(row => card(row, site.origin)).filter(Boolean);
    if (list) return cards.map(item => ({ ...item, sentAt: state.sent[item.id] || null }));
    const items = cards.filter(item => !state.sent[item.id] &&
      (selected === null || selected === item.id)).slice(0, selected === null ? limit : 1);
    if (!preview && batch && JSON.stringify(batch) !== JSON.stringify(items.map(item => item.id))) return [];
    if (preview || !items.length) return items;
    const token = env.TG_BOT_TOKEN;
    if (!/^\d+:[\w-]+$/.test(token || "")) throw new Error("Invalid TG_BOT_TOKEN");
    async function save() {
      await fs.writeFile(file + ".tmp", JSON.stringify(state), { mode: 0o600 });
      await fs.rename(file + ".tmp", file);
    }
    if (!batch && selected === null) {
      state.next = now() + minutes * 60000;
      await save();
    }
    for (const [index, item] of items.entries()) {
      if (index) await sleep(3500);
      await deliver(token, chat, item);
      state.sent[item.id] = now();
      await save();
      console.log("[TG] 已推送", item.id);
    }
    return items;
  } finally { await unlock(); }
}

async function loadConfig() {
  try {
    const config = JSON.parse((await fs.readFile(path.join(__dirname, "..", "telegram.config.json"), "utf8")).replace(/^\uFEFF/, ""));
    if (typeof config.autoPush !== "boolean") throw new Error();
    return { ...config, SITE_URL: process.env.SITE_URL };
  } catch {
    throw new Error("Invalid telegram.config.json");
  }
}

function start() {
  async function tick() {
    try { const env = await loadConfig(); if (env.autoPush) await run({ env }); }
    catch (error) {
      if (error.code !== "EEXIST") console.warn("[TG] 推送失败", error.message);
    } finally { setTimeout(tick, 60000).unref(); }
  }
  void tick();
}
module.exports = { run, start, send, loadConfig };
