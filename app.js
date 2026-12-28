"use strict";
const dotenv = require("dotenv");

// 根据环境自动加载
dotenv.config({
  path: `.env.${process.env.NODE_ENV || "development"}`,
});

// 再加载通用
dotenv.config();

// 生产启动时只校验一次，避免缺少播放脚本时上线后才出现详情页错误。
if (process.env.NODE_ENV === "production") require("./scripts/build-player").verify();

const { startHotMemory, stopHotMemory } = require("./utils/hot-memory");
startHotMemory();

const path = require("path");
const express = require("express");
const helmet = require("helmet");
const compression = require("compression");
const morgan = require("morgan");
const mongoose = require("mongoose");
const gNav = require("./nav.json");
const crypto = require("./middleware/crypto");
const genreNav = require("./genreNav.json");
const routes = require("./routes");
const { requestId, requestLogger } = require("./middleware/requestLogger");
const { notFound, errorHandler } = require("./middleware/errors");
const { generalLimiter } = require("./middleware/rateLimit");
const OpenCC = require("opencc-js");
const { text } = require("stream/consumers");
const toCN = OpenCC.Converter({ from: "twp", to: "cn" });
const app = express();

/** Trust proxy if behind Nginx/Cloudflare (recommended for correct req.ip / req.protocol) */
app.set("trust proxy", 1);

/** Views */
// 设置模板引擎
app.set("view engine", "html");
//设置一下对于html格式的文件，渲染的时候委托ejs的渲染方面来进行渲染
app.engine("html", require("ejs").renderFile);
app.set("views", path.join(__dirname, "views"));
/** Security & performance */
app.disable("x-powered-by");
app.use(
  helmet({
    // Adult/video sites often need inline scripts/styles; keep CSP off unless you can tune it.
    contentSecurityPolicy: false,
  }),
);
app.use(compression());
/** Body limits (avoid abuse) */
app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: true, limit: "200kb" }));

// Keep the private management URL out of application request logs.
app.use(require("./routes/delist-admin")());
/** Request tracing + logs */
app.use(requestId());
app.use(
  morgan(
    ":date[iso] :method :url :status :res[content-length] - :response-time ms rid=:req[x-request-id] ip=:req[x-forwarded-for]",
  ),
);
app.use(requestLogger());
/** Rate limit (global baseline) */

app.use(generalLimiter);
app.use(require("./routes/download-guest")());
app.use(require("./routes/telegram")());
/** Static (7d cache) */
const hasKana = (s) => /[\u3040-\u30ff]/.test(s);
app.use(express.static(path.join(__dirname, "public")));
// 👉 手写设备判断
function isMobile(req) {
  const ua = req.headers["user-agent"] || "";
  return /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
    ua,
  );
}

app.use(async (req, res, next) => {
  // 是否简体页面（只判断路由前缀）
  res.locals.IndexSite = crypto.getSiteUrl(req);
  res.locals.isCN = req.path.startsWith("/zh-CN");
  res.locals.basePath = res.locals.isCN ? "/zh-CN" : "";
  res.locals.isMobile = isMobile(req);
  res.locals.siteArr = JSON.parse(process.env.siteArr || "[]");
  res.locals.gNav = gNav;
  res.locals.isProd = process.env.NODE_ENV === "production";
  res.locals.t = (s) => {
    // 不是中文环境，原样返回
    if (!res.locals.isCN) return s;

    // 1️⃣ 纯字符串
    if (typeof s === "string") {
      return toCN(s);
    }

    // 2️⃣ 对象，且有 text 字段
    if (s && typeof s === "object" && typeof s.text === "string") {
      return {
        ...s,
        text: toCN(s.text),
      };
    }

    // 3️⃣ 其他情况（数字、null、undefined、奇怪对象）
    return s;
  };
  res.locals.frends = [];
  res.locals.curSite = "";
  res.locals.tplLang = "";
  res.locals.orders_id = "";
  res.locals.genreNav = genreNav;

  res.locals.t = (text, typeSite) => {
    if (!text || typeSite == "hanime") return text;
    const str = String(text);
    return res.locals.isCN ? toCN(str) : str;
  };

  res.locals.meta = {
    title:
      "porncvd - 素人av/免費A片/流出/性愛自拍/素人/成人無碼/免費成人/台灣自拍",
    keywords:
      "上萬免費在線A片，最新番號中文字幕、無碼流出、Hentai、色情動漫、JAV、國產自拍、做愛av、素人av、免費A片、流出、性愛自拍、素人、成人無碼、免費成人、台灣自拍，出處你懂的",
    desc: "上萬免費在線A片，最新番號中文字幕、無碼流出、Hentai、色情動漫、JAV、國產自拍、做愛av、素人av、免費A片、流出、性愛自拍、素人、成人無碼、免費成人、台灣自拍，出處你懂的",
    title_zh:
      "porncvd - 素人av/免费A片/流出/性爱自拍/素人/成人无码/免费成人/台湾自拍",
    keywords_zh:
      "上万免费在线A片，最新番号中文字幕、无码流出、Hentai、色情动漫、JAV、国产自拍、做爱av、素人av、免费A片、流出、性爱自拍、素人、成人无码、免费成人、台湾自拍，出处你懂的",
    desc_zh:
      "上万免费在线A片，最新番号中文字幕、无码流出、Hentai、色情动漫、JAV、国产自拍、做爱av、素人av、免费A片、流出、性爱自拍、素人、成人无码、免费成人、台湾自拍，出处你懂的",
    title_en:
      "porncvd-Amateur AV/Free Porn/Outflow/Sex Selfie/Amateur/Uncensored Adult/Free Adult/Taiwan Selfie",
    keywords_en:
      "Tens of thousands of free online porn videos, the latest Chinese subtitles, uncensored streaming, Hentai, porn anime, JAV, domestic selfies, sex av, amateur av, free porn, streaming, sex selfies, amateur, adult uncensored, free adult, Taiwan Selfie, you know the source",
    desc_en:
      "Tens of thousands of free online porn videos, the latest Chinese subtitles, uncensored streaming, Hentai, porn anime, JAV, domestic selfies, sex av, amateur av, free porn, streaming, sex selfies, amateur, adult uncensored, free adult, Taiwan Selfie, you know the source",
  };
  if (/^\/tag\/.*&/.test(req.path)) {
    return res.redirect(301, req.path.replace(/&.*$/, ""));
  }
  next();
});
/** Routes */
app.use("/", routes);
/** 404 + error */
app.use(notFound);
app.use(errorHandler);
/** --- Mongo connect with backoff (avoid infinite crash-loop) --- */
async function connectMongoWithRetry() {
  const uri = process.env.MONGO_URI;
  const opts = {
    autoIndex: false,
    serverSelectionTimeoutMS: 8000,
  };

  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    attempt += 1;
    try {
      await mongoose.connect(uri, opts);
      console.log(`[mongo] connected (attempt ${attempt})`);
      break;
    } catch (err) {
      const wait = Math.min(30000, 1000 * Math.pow(2, attempt)); // 1s,2s,4s,... max 30s
      console.error(
        `[mongo] connect failed (attempt ${attempt}): ${err.message}. retry in ${wait}ms`,
      );
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  mongoose.connection.on("disconnected", () =>
    console.error("[mongo] disconnected"),
  );
  mongoose.connection.on("reconnected", () =>
    console.log("[mongo] reconnected"),
  );
}

/** --- Hardening: never let unhandled errors crash silently --- */
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err);
  // Allow PM2 to restart if truly fatal, but delay to flush logs
  setTimeout(() => process.exit(1), 300);
});

/** Graceful shutdown */
function shutdown(signal) {
  console.log(`[shutdown] ${signal} received`);
  stopHotMemory()
    .catch(err => console.warn("[热门视频] 退出保存失败", err.message))
    .then(() => mongoose.connection.close(false))
    .catch(() => {})
    .finally(() => process.exit(0));
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

/** Start server */
async function start() {
  await connectMongoWithRetry();
  require("./utils/delist")(require("./models/GuestEntry"),require("./models/Jav")).start();
  require("./utils/deposits").start();
  const port = Number(process.env.PORT || 4350);
  const host = "127.0.0.1"; //0.0.0.0 'localhost';
  app.listen(port, host, () => {
    // 服务就绪后在后台补齐地图并调度增量更新。
    require("./utils/sitemap/scheduler").start();
    if (process.env.NODE_ENV === "production") require("./utils/telegram").start();
    console.log(
      `[server] listening on http://${host}:${port} env=${process.env.NODE_ENV || "development"}`,
    );
  });
}

start();

module.exports = app;
