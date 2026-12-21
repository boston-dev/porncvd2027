// scripts/warm-page-cache.js
"use strict";

const dotenv= require("dotenv"); 

// 根据环境自动加载
dotenv.config({
  path: `.env.${process.env.NODE_ENV || 'development'}`
})

// 再加载通用
dotenv.config()

const mongoose = require("mongoose");
const warm = require("../utils/cache/warm");
const OpenCC = require("opencc-js");

const Jav = require("../models/Jav");
const gNav = require("../nav.json");
const genreNav = require("../genreNav.json");
const pageCache = require("../utils/pageCache");

const toCN = OpenCC.Converter({ from: "twp", to: "cn" });

const LIMIT = 40;
const CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.CONCURRENCY) || 3));
const TAG_LIMIT = Number(process.env.TAG_LIMIT || 1000);
const TAG_MIN_COUNT = Number(process.env.TAG_MIN_COUNT || 500);

const HOME_MAX_PAGE_LIMIT = process.env.HOME_MAX_PAGE
  ? Number(process.env.HOME_MAX_PAGE)
  : null;

const TAG_MAX_PAGE_LIMIT = process.env.TAG_MAX_PAGE
  ? Number(process.env.TAG_MAX_PAGE)
  : null;

const CACHE_LANGS = String(process.env.CACHE_LANGS || "tw,cn")
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

const SITE_URL = (process.env.SITE_URL || "http://127.0.0.1:4350").replace(
  /\/+$/,
  ""
);
const siteArr = JSON.parse(process.env.siteArr || "[]");
const queryFirt = { disable: { $ne: 1 } };
const queryHome = siteArr.length
  ? { site: { $nin: siteArr }, ...queryFirt }
  : { ...queryFirt };

const tagNav = require("../nav.json")
  .filter((v) => v.href.includes("/cat"))
  .map((v) => ({
    ...v,
    p: v.href.replace("/cat/", "").toLowerCase(),
  }));

function escapeRegExp(str = "") {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function makeBaseLocals(lang) {
  const isCN = lang === "cn";

  return {
    IndexSite: SITE_URL,
    isCN,
    basePath: isCN ? "/zh-CN" : "",
    isMobile: false,
    siteArr,
    gNav,
    genreNav,
    isProd: process.env.NODE_ENV === "production",
    frends: [],
    curSite: "",
    tplLang: "",
    orders_id: "",
    t: (text, typeSite) => {
      if (!text || typeSite === "hanime") return text;
      const str = String(text);
      return isCN ? toCN(str) : str;
    },
    meta: {
      title:
        "porncvd - 素人av/免費A片/流出/性愛自拍/素人/成人無碼/免費成人/台灣自拍",
      keywords:
        "上萬免費在線A片，最新番號中文字幕、無碼流出、Hentai、色情動漫、JAV、國產自拍、做愛av、素人av、免費A片、流出、性愛自拍、素人、成人無碼、免費成人、台灣自拍，出處你懂的",
      desc:
        "上萬免費在線A片，最新番號中文字幕、無碼流出、Hentai、色情動漫、JAV、國產自拍、做愛av、素人av、免費A片、流出、性愛自拍、素人、成人無碼、免費成人、台灣自拍，出處你懂的",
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
    },
  };
}

async function runPool(items, worker, concurrency = CONCURRENCY) {
  let index = 0;

  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (index < items.length) {
      const currentIndex = index++;
      if (currentIndex >= items.length) break;
      const current = items[currentIndex];
      await worker(current);
    }
  });

  await Promise.all(workers);
}

async function getHomeMaxPage() {
  const total = await Jav.countDocuments(queryHome);
  const dbMaxPage = Math.max(1, Math.ceil(total / LIMIT));
  return HOME_MAX_PAGE_LIMIT
    ? Math.min(HOME_MAX_PAGE_LIMIT, dbMaxPage)
    : dbMaxPage;
}

function buildHomePage(page, lang) {
  return warm("home", makeBaseLocals(lang), page);
}

async function buildHome() {
  const maxPage = await getHomeMaxPage();

  console.log(`[home] maxPage=${maxPage}`);
  const jobs = [];

  for (const lang of CACHE_LANGS) {
    for (let page = 161; page <= maxPage; page++) {
      jobs.push({ page, lang });
    }
  }

  await runPool(jobs, ({ page, lang }) => buildHomePage(page, lang));
}

async function getTopTags() {
  const rows = await Jav.aggregate([
    {
      $match: {
        disable: { $ne: 1 },
        tag: {
          $exists: true,
          $ne: null,
        },
      },
    },

    {
      $project: {
        site: 1,

        tags: {
          $cond: [
            { $isArray: "$tag" },
            "$tag",
            ["$tag"],
          ],
        },
      },
    },

    {
      $unwind: "$tags",
    },

    {
      $match: {
        tags: {
          $type: "string",
          $ne: "",
        },
      },
    },

    {
      $group: {
        _id: {
          tag: "$tags",
          site: "$site",
        },

        count: {
          $sum: 1,
        },
      },
    },

    {
      $match: {
        count: {
          $gte: TAG_MIN_COUNT,
        },
      },
    },

    {
      $sort: {
        count: -1,
      },
    },

    {
      $limit: TAG_LIMIT,
    },
  ]).allowDiskUse(true);
  
  return rows.map((v) => ({
    text: v._id.tag,
    site: v._id.site || "",
    count: v.count,
  }));
}

function normalizeTagName(rawName) {
  let name = String(rawName || "").trim().toLowerCase();

  const findWord = tagNav.find((v) => v.p === name);

  if (findWord) {
    name = findWord.text;
  }

  return name;
}

function buildTagQuery(name, site = "") {
  let keywords = [name];

  if (name.includes("台灣")) keywords.push("台灣");
  if (name.includes("twzp")) keywords.push("TWZP");
  if (name.includes("custom udon")) keywords.push("Custom Udon");

  keywords = [...new Set(keywords)];

  const optRegexp = keywords
    .filter(Boolean)
    .map((k) => new RegExp(escapeRegExp(k.trim()), "i"));

  let query = optRegexp.length
    ? { tag: { $in: optRegexp }, ...queryFirt }
    : { ...queryFirt };

  if (site) {
    query.site = site;
  }

  if (name === "porn5f") {
    query = { site: "5f", ...queryFirt };
  }

  return query;
}

async function getTagMaxPage(name, site = "") {
  const total = await Jav.countDocuments(buildTagQuery(name, site));
  const dbMaxPage = Math.max(1, Math.ceil(total / LIMIT));

  return TAG_MAX_PAGE_LIMIT
    ? Math.min(TAG_MAX_PAGE_LIMIT, dbMaxPage)
    : dbMaxPage;
}

function buildTagPage(name, page, lang, type = "tag", site = "") {
  return warm(type, makeBaseLocals(lang), page, name, site);
}

function getNameFromNavItem(item) {
  const rawHref = String(item.href || "").split("?")[0].replace(/\/+$/, "");
  const fromHref = rawHref.split("/").filter(Boolean).pop();
  return normalizeTagName(item.text || item.name || fromHref || "");
}

function normalizeSiteName(site = "") {
  return String(site || "").trim();
}

function shouldUseSiteQuery(site = "") {
  const s = normalizeSiteName(site);
  return !!s && siteArr.includes(s);
}

async function getBuildTagItems() {
  const map = new Map();

  function addItem(name, site = "", source = "db") {
    const normalizedName = normalizeTagName(name);
    if (!normalizedName) return;

    const normalizedSite = shouldUseSiteQuery(site) ? normalizeSiteName(site) : "";
    const key = `${normalizedName}@@${normalizedSite}`;

    if (!map.has(key)) {
      map.set(key, {
        name: normalizedName,
        site: normalizedSite,
        source,
      });
    }
  }

  // 1. 数据库热门 tag。
  // 如果该 tag 的 site 在 siteArr 里面，例如 hanime，则生成 /tag/name/page?site=hanime 的缓存。
  const dbTags = await getTopTags();

  for (const row of dbTags) {
    addItem(row.text, row.site, "db");
  }

  // 2. gNav 中 type 存在的导航项也合并进 tag 构建列表。
  // type 通常代表特殊站点来源，例如 hanime。只有 type 在 siteArr 里，才带 ?site=xxx。
  for (const item of gNav.filter((v) => v && v.type)) {
    const name = getNameFromNavItem(item);
    const site = item.type;
    addItem(name, site, "gNav");
  }

  return [...map.values()];
}

async function buildTag() {
  const tags = await getBuildTagItems();

  for (const item of tags) {
    const { name, site } = item;
    const maxPage = await getTagMaxPage(name, site);

    console.log(`[tag] ${name}${site ? `?site=${site}` : ""} maxPage=${maxPage}`);

    const jobs = [];

    for (const lang of CACHE_LANGS) {
      for (let page = 161; page <= maxPage; page++) {
        jobs.push({ name, site, page, lang });
      }
    }

    await runPool(jobs, ({ name, site, page, lang }) =>
      buildTagPage(name, page, lang, "tag", site)
    );
  }
}

async function main() {
  if (!process.env.MONGO_URI) {
    process.env.MONGO_URI = "mongodb://127.0.0.1:27017/downM3u8";
  }

  console.log(`[cache] OUT_DIR=${pageCache.OUT_DIR}`);
  console.log(`[cache] CONCURRENCY=${CONCURRENCY}`);
  console.log(`[cache] CACHE_LANGS=${CACHE_LANGS.join(",")}`);
  console.log(`[cache] HOME_MAX_PAGE=${HOME_MAX_PAGE_LIMIT || "auto"}`);
  console.log(`[cache] TAG_MAX_PAGE=${TAG_MAX_PAGE_LIMIT || "auto"}`);
  console.log(`[cache] TAG_LIMIT=${TAG_LIMIT}`);
  console.log(`[cache] TAG_MIN_COUNT=${TAG_MIN_COUNT}`);
  console.log(`[cache] SITE_URL=${SITE_URL}`);

  await mongoose.connect(process.env.MONGO_URI, {
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 8000,
  });

  //await buildHome();
  await buildTag();

  await mongoose.disconnect();

  console.log("All page cache built.");
}

main().catch(async (err) => {
  console.error(err);

  try {
    await mongoose.disconnect();
  } catch (_) {}

  process.exit(1);
});