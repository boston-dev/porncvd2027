// scripts/warm-genre-cache.js
// 单独处理动漫缓存：1) /genre/页码 2) genreNav.json -> /tag/name/页码?site=hanime
"use strict";

const dotenv = require("dotenv");

dotenv.config({
  path: `.env.${process.env.NODE_ENV || "development"}`,
});
dotenv.config();

const mongoose = require("mongoose");
const warm = require("../utils/cache/warm");

const Jav = require("../models/Jav");
const gNav = require("../nav.json");
const genreNav = require("../genreNav.json");
const pageCache = require("../utils/pageCache");

const LIMIT = 40;
const CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.CONCURRENCY) || 3));
const GENRE_MAX_PAGE_LIMIT = process.env.GENRE_MAX_PAGE ? Number(process.env.GENRE_MAX_PAGE) : null;
const TAG_MAX_PAGE_LIMIT = process.env.TAG_MAX_PAGE ? Number(process.env.TAG_MAX_PAGE) : null;

const SITE_URL = (process.env.SITE_URL || "http://127.0.0.1:4350").replace(/\/+$/, "");
const siteArr = JSON.parse(process.env.siteArr || "[]");
const queryFirt = { disable: { $ne: 1 } };
const queryGenre = { site: "hanime", ...queryFirt };


function escapeRegExp(str = "") {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function makeBaseLocals() {
  return {
    IndexSite: SITE_URL,
    isCN: false,
    basePath: "",
    isMobile: false,
    siteArr,
    gNav,
    genreNav,
    isProd: process.env.NODE_ENV === "production",
    frends: [],
    curSite: "hanime",
    tplLang: "",
    orders_id: "",
    t: (text) => text,
    meta: {
      title: "動漫 - H Anime 線上看",
      keywords: "動漫,里番,同人作品,Motion Anime,2d動畫,泡面番,3DCG,Cosplay,H Anime",
      desc: "動漫分類首頁，整理 hanime 動漫相關內容，包含里番、同人作品、Motion Anime、2d動畫、泡面番、3DCG、Cosplay 等分類。",
      title_en: "H Anime Online",
      keywords_en: "H Anime, anime, hentai, doujin, cosplay, 3DCG",
      desc_en: "H Anime online category pages.",
    },
  };
}

async function runPool(items, worker, concurrency = CONCURRENCY) {
  let index = 0;
  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (index < items.length) {
      const currentIndex = index++;
      if (currentIndex >= items.length) break;
      await worker(items[currentIndex]);
    }
  });
  await Promise.all(workers);
}

async function getGenreMaxPage() {
  const total = await Jav.countDocuments(queryGenre);
  const dbMaxPage = Math.max(1, Math.ceil(total / LIMIT));
  return GENRE_MAX_PAGE_LIMIT ? Math.min(GENRE_MAX_PAGE_LIMIT, dbMaxPage) : dbMaxPage;
}

function buildGenrePage(page) {
  return warm("genre", makeBaseLocals(), page);
}

async function buildGenre() {
  const maxPage = await getGenreMaxPage();
  console.log(`[genre] maxPage=${maxPage}`);

  const jobs = [];
  for (let page = 161; page <= maxPage; page++) jobs.push({ page });
  await runPool(jobs, ({ page }) => buildGenrePage(page));
}

function getNameFromNavItem(item) {
  const rawHref = String(item.href || "").split("?")[0].replace(/\/+$/, "");
  const fromHref = rawHref.split("/").filter(Boolean).pop();
  return String(item.text || item.name || fromHref || "").trim();
}

function buildGenreTagQuery(name) {
  const re = new RegExp(escapeRegExp(name), "i");
  return { tag: { $in: [re] }, site: "hanime", ...queryFirt };
}

async function getTagMaxPage(name) {
  const total = await Jav.countDocuments(buildGenreTagQuery(name));
  const dbMaxPage = Math.max(1, Math.ceil(total / LIMIT));
  return TAG_MAX_PAGE_LIMIT ? Math.min(TAG_MAX_PAGE_LIMIT, dbMaxPage) : dbMaxPage;
}

function buildGenreTagPage(name, page) {
  return warm("tag", makeBaseLocals(), page, name, "hanime");
}

async function getBuildGenreTagItems() {
  const map = new Map();
  for (const item of genreNav) {
    const name = getNameFromNavItem(item);
    if (!name) continue;
    if (!map.has(name)) map.set(name, { name });
  }
  return [...map.values()];
}

async function buildGenreTags() {
  const tags = await getBuildGenreTagItems();
  console.log(`[genre-tag] items=${tags.length}`);

  for (const { name } of tags) {
    const maxPage = await getTagMaxPage(name);
    console.log(`[genre-tag] ${name}?site=hanime maxPage=${maxPage}`);

    const jobs = [];
    for (let page = 161; page <= maxPage; page++) jobs.push({ name, page });
    await runPool(jobs, ({ name, page }) => buildGenreTagPage(name, page));
  }
}

async function main() {
  if (!process.env.MONGO_URI) {
    process.env.MONGO_URI = "mongodb://127.0.0.1:27017/downM3u8";
  }

  console.log(`[cache] OUT_DIR=${pageCache.OUT_DIR}`);
  console.log(`[cache] CONCURRENCY=${CONCURRENCY}`);
  console.log(`[cache] GENRE_MAX_PAGE=${GENRE_MAX_PAGE_LIMIT || "auto"}`);
  console.log(`[cache] TAG_MAX_PAGE=${TAG_MAX_PAGE_LIMIT || "auto"}`);
  console.log(`[cache] SITE_URL=${SITE_URL}`);
  console.log("[cache] only build anime pages, no multilingual");

  await mongoose.connect(process.env.MONGO_URI, {
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 8000,
  });

  await buildGenre();
  await buildGenreTags();

  await mongoose.disconnect();
  console.log("Anime page cache built.");
}

main().catch(async (err) => {
  console.error(err);
  try {
    await mongoose.disconnect();
  } catch (_) {}
  process.exit(1);
});
