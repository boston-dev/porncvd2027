"use strict";
const express = require("express");
const { timingSafeEqual, createHash } = require("node:crypto");
const telegram = require("../utils/telegram");
const page = "/manage/telegram/hot-videos/1176653bdfe1b7c1a023607075cbb058998d";
const digest = value => createHash("sha256").update(value).digest();

module.exports = function routes(service = telegram) {
  const router = express.Router();
  router.all(page, (req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
    });
    if (req.query.zmkm !== "1") return res.status(404).end();
    next();
  });
  router.get(page, async (req, res) => {
    try {
      const env = await service.loadConfig();
      const items = await service.run({ batch: true, preview: true, env });
      res.render("telegram", { items, auto: env.autoPush, minutes: env.TG_PUSH_INTERVAL || 60,
        limit: env.TG_PUSH_LIMIT || 3 });
    } catch { res.status(503).send("读取失败，请检查热门榜和 telegram.config.json"); }
  });
  router.post(page, async (req, res) => {
    if (!req.is("application/json") || req.get("X-TG-Action") !== "send" ||
        (req.get("Sec-Fetch-Site") && req.get("Sec-Fetch-Site") !== "same-origin"))
      return res.sendStatus(403);
    const { ids, password } = req.body || {};
    if (!Array.isArray(ids) || !ids.length || ids.length > 10 || !ids.every(id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id))) return res.sendStatus(400);
    try {
      const env = await service.loadConfig();
      const key = env.TG_ADMIN_PASSWORD;
      if (!key || typeof password !== "string" || !timingSafeEqual(digest(key), digest(password)))
        return res.status(403).json({ message: "发送口令错误" });
      const sent = await service.run({ batch: ids, env });
      if (!sent.length) return res.status(409).json({ message: "本批视频已变化或已推送，请刷新列表" });
      res.json({ message: "已推送 " + sent.length + " 条视频" });
    } catch (err) {
      if (err.code === "ENOENT") return res.status(503).json({ message: "请检查管理口令和机器人配置" });
      if (err.code === "EEXIST") return res.status(409).json({ message: "有推送正在进行，请稍后再试" });
      res.status(502).json({ message: "未能确认结果，请先核对群消息" });
    }
  });
  return router;
};
module.exports.page = page;
