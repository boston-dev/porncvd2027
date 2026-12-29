"use strict";
const asyncHandler = require("../utils/asyncHandler");
const crypto = require("../middleware/crypto");

const {
  encUrl,
  maskPlaybackUrl,
  buildListMeta,
  pageLinks,
  sanitizeUnicode,
  saveRankJson,
} = require("../utils/buildMeta");
const {
  detailLimiter,
  withPageRange,
  searchLimiter,
} = require("../middleware/rateLimit");
const renderFallback = require("../utils/renderFallback");
const pageCache = require("../utils/pageCache");
const OpenCC = require("opencc-js");
const toTwp = OpenCC.Converter({ from: "cn", to: "twp" });
const Jav = require("../models/Jav");
const GuestEntry = require("../models/GuestEntry");
const {paidRecord}=require("../utils/delist");
const hasRemoval = id => GuestEntry.exists(paidRecord(String(id).toLowerCase())).read("primary").maxTimeMS(4000);
const Online = require("../models/Online");
const OldUrlMap = require("../models/OldUrlMap");
const tagNav = require("../nav.json")
  .filter((v) => v.href.includes("/cat"))
  .map((v) => {
    return { ...v, p: v.href.replace("/cat/", "").toLowerCase() };
  });
/**
 * 线上一致：字段不改、集合不改、分页使用 mongoose-paginate-v2
 * 视图模板：继续用你线上 porncvd.com 的 ejs（home/search/tag/cat/nice/boot 等）
 */
function escReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
const slectConfig = {
  _id: 1,
  url: 1,
  keywords: 1,
  desc: 1,
  title: 1,
  source: 1,
  img: 1,
  tag: 1,
  site: 1,
  disable: 1,
  title_en: 1,
  keywords_en: 1,
  desc_en: 1,
  cat: 1,
  date: 1,
  id: 1,
  path: 1,
  vipView: 1,
  actor: 1,
  type: 1,
};
const queryFirt = { disable: { $ne: 1 } };
const REALTIME_MAX_PAGE = 160;
// 分页插件默认不会把查询时间限制传给计数查询。
function cacheQueryOptions(query) {
  return {
    options: { maxTimeMS: 12000 },
    useCustomCountFn: () => Jav.countDocuments(query).maxTimeMS(12000).exec(),
  };
}
exports.search = [
  searchLimiter,
  asyncHandler(async (req, res) => {
    res.setHeader("X-Robots-Tag", "noindex, follow");
    let qRaw = String(req.query.search_query || "").trim();

    const MAX_SEARCH_PAGE = 2;
    const limit = 40;

    let page = Math.max(1, parseInt(req.query.page || "1", 10));

    // 搜索页永远最多 2 页，防止 page=999 爆破
    if (page > MAX_SEARCH_PAGE) {
      return res.redirect(
        301,
        `${res.locals.basePath}/search/javs?search_query=${encodeURIComponent(qRaw)}&page=${MAX_SEARCH_PAGE}`,
      );
    }

    // 搜索词过长直接拒绝
    if (qRaw.length > 40) {
      return res.status(404).render("NotFound");
    }

    // 空搜索回首页
    if (!qRaw || qRaw.length < 2) {
      return res.status(404).render("NotFound");
    }

    const { t, isCN } = res.locals;
    res.locals.meta = {
      title: qRaw + (isCN ? " 搜索结果" : " 搜尋結果") + " - " + (process.env.SITE_NAME || "porncvd"),
      desc: qRaw, keywords: qRaw, robots: "noindex,follow",
    };

    // 简体环境转繁体搜索
    if (isCN) {
      qRaw = toTwp(qRaw);
    }

    const query = { ...queryFirt };

    const reg = new RegExp(escReg(qRaw), "i");

    query.$or = [{ title: reg }, { desc: reg }];

    const skip = (page - 1) * limit;

    // 不用 paginate，避免 countDocuments 压力
    let docs = await pageCache.data("search", [isCN, qRaw, page, limit], () => Jav.find(query)
      .sort({ date: -1 })
      .skip(skip)
      .limit(limit + 1)
      .select(
        "title title_en img site tag cat date id path vipView source desc",
      )
      .maxTimeMS(12000).lean(), 20000);
    docs = docs.slice();

    // limit + 1 判断是否还有下一页
    const realHasNextPage = docs.length > limit;

    if (realHasNextPage) {
      docs.pop();
    }

    // 简体环境翻译展示内容
    if (isCN) {
      docs = docs.map((video) => {
        if (video.site === "hanime") return video;

        return {
          ...video,
          title: t(video.title),
          keywords: t(video.title),
          desc: t(video.desc),
        };
      });
    }

    // 兼容 mongoose-paginate-v2 的视图字段
    const result = {
      docs,

      // 基础分页字段
      totalDocs: 0,
      limit,
      page,
      totalPages: MAX_SEARCH_PAGE,
      pagingCounter: skip + 1,

      // 兼容模板常用字段
      hasPrevPage: page > 1,
      hasNextPage: page < MAX_SEARCH_PAGE && realHasNextPage,
      prevPage: page > 1 ? page - 1 : null,
      nextPage: page < MAX_SEARCH_PAGE && realHasNextPage ? page + 1 : null,

      // 兼容旧模板
      search_query: qRaw,
    };

    Object.assign(result, {
      ...withPageRange(result, {
        prelink: `${res.locals.basePath}/search/javs?search_query=${encodeURIComponent(
          qRaw,
        )}&page=pageTpl`,
      }),
    });

    res.setHeader("Cache-Control", "public, max-age=60");

    if (req.query.ajax) {
      return res.json(result);
    }

    return res.render("boot", result);
  }),
];
function escapeRegExp(str = "") {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
exports.tag = asyncHandler(async (req, res) => {
  const site = String(req.query.site || "").trim();

  const rawName = (req.params.name || "").trim();
  if (!rawName || rawName.length < 2) {
    return res.status(404).render("NotFound");
  }
  let name = rawName.toLowerCase();

  const findWord = tagNav.find((v) => v.p == name);

  if (findWord) name = findWord.text;

  const MAX_SAFE_PAGE = 1000;

  let page = Math.max(1, parseInt(req.params.p || "1", 10));

  page = Math.min(page, MAX_SAFE_PAGE);

  const limit = 40;

  if (!name) {
    return renderFallback(req, res, {
      status: 404,
      view: "boot",
      limit: 16,
    });
  }

  const { t, isCN } = res.locals;

  const type = req.path.includes("/cat/") ? "cat" : "tag";
  const shouldRealtime = page <= REALTIME_MAX_PAGE;

  return pageCache.respond(req, res, {
    type,
    name, site, page, realtime: shouldRealtime,
  }, async () => {
    let keywords = Array.isArray(name) ? name : [name];

    if (name.includes("台灣")) keywords.push("台灣");

    if (name.includes("twzp")) keywords.push("TWZP");

    if (name.includes("custom udon")) keywords.push("Custom Udon");

    keywords = [...new Set(keywords)];

    const optRegexp = keywords
      .filter(Boolean)
      .map((k) => new RegExp(escapeRegExp(k.trim()), "i"));

    let query = optRegexp.length ? { tag: { $in: optRegexp } } : {};

    let prelink = res.locals.basePath + "/" + type + "/" + encodeURIComponent(rawName) + "/pageTpl";

    Object.assign(query, queryFirt);

    if (site) {
      res.locals.curSite = site;

      Object.assign(query, { site });

      prelink += "?site=" + encodeURIComponent(site);
    }

    if (name == "porn5f") {
      query = {
        site: "5f",
        ...queryFirt,
      };
    }

    const result = await Jav.paginate(query, {
      ...cacheQueryOptions(query),
      page,
      limit,
      sort: {
        date: -1,
      },
      select:
        "title title_en img site tag cat date id path vipView source site",
      lean: true,
      leanWithId: false,
    });

    result.name = name;

    res.locals.meta = buildListMeta({
      req,
      type,
      slug: rawName,
      name,
      page,
      totalPages: result.docs.length ? result.totalPages : 0,
      siteName: process.env.SITE_NAME,
    });

    Object.assign(result, {
      ...withPageRange(result, {
        prelink,
      }),
    });

    if (isCN) {
      result.docs = result.docs.map((video) => {
        const isHanime = video.site == "hanime";

        if (isHanime) return video;

        return {
          ...video,
          title: t(video.title),
          keywords: t(video.title),
          desc: t(video.desc),
        };
      });

      res.locals.meta = {
        ...res.locals.meta,
        title: t(res.locals.meta.title),
        keywords: t(res.locals.meta.title),
        desc: t(res.locals.meta.desc),
        titlePage: t(res.locals.meta.titlePage),
        descPage: t(res.locals.meta.descPage),
      };
    }
    return result;
  });
});
exports.genre = asyncHandler(async (req, res) => {
  const MAX_SAFE_PAGE = 2865;

  let page = Math.max(1, parseInt(req.params.p || "1", 10));
  page = Math.min(page, MAX_SAFE_PAGE);

  const limit = 40;
  const shouldRealtime = page <= REALTIME_MAX_PAGE;

  res.locals.curSite = "hanime";

  return pageCache.respond(req, res, {
    type: "genre", site: req.query.site || "", page, realtime: shouldRealtime,
  }, async () => {
    const query = {
      site: "hanime",
      ...queryFirt,
    };

    const prelink = `/genre/pageTpl`;

    const result = await Jav.paginate(query, {
      ...cacheQueryOptions(query),
      page,
      limit,
      sort: { date: -1 },
      select:
        "title title_en img site tag cat date id path vipView source site",
      lean: true,
      leanWithId: false,
    });

    Object.assign(result, {
      ...withPageRange(result, { prelink }),
    });

    res.locals.meta = buildListMeta({
      req,
      type: "genre",
      name: "動漫",
      page,
      totalPages: result.docs.length ? result.totalPages : 0,
      siteName: process.env.SITE_NAME,
    });
    return result;
  });
});
// Only cached f7716b4 / 27d239b documents need this handshake.
exports.legacyPlayback = [
  detailLimiter,
  asyncHandler(async (req, res) => {
    res.set({"Cache-Control":"private, no-store", "CDN-Cache-Control":"no-store", "X-Robots-Tag":"noindex"});
    const site = req.get("Sec-Fetch-Site");
    if (req.get("X-Requested-With") !== "XMLHttpRequest" || (site && site !== "same-origin")) {
      return res.status(403).end();
    }
    const { id } = req.params;
    const check = req.get("X-Playback-Check") || "";
    if (!/^[a-f0-9]{24}$/i.test(id) || !/^[a-z0-9-]{8,64}$/.test(check)) return res.status(400).end();
    res.set("X-Playback-Check", check);
    const [video, removed] = await Promise.all([
      Jav.findById(id).select("disable url source img site").read("primary").maxTimeMS(4000).lean(),
      hasRemoval(id)
    ]);
    if (removed || !video || video.disable || typeof video.url !== "string" || !video.url.trim()) {
      return res.status(410).end();
    }
    return res.json({url: maskPlaybackUrl(video.url), source: video.source || "", img: video.img || "", site: video.site || ""});
  })
];

exports.detail = [
  detailLimiter,
  asyncHandler(async (req, res) => {
    const id = (req.params.id || "").replace(/\.html$/i, "");
    const { t, isCN, playerOnly } = res.locals;
    // 页面含按请求生成的播放数据，避免代理混用 HTML、AJAX 或已过期的签名。
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("CDN-Cache-Control", "no-store");
    if (req.query.ajax) res.setHeader("X-Robots-Tag", "noindex");
    if (!/^[a-f\d]{24}$/i.test(id)) return res.status(404).render("NotFound");

    let video = await pageCache.data("detail", [id.toLowerCase()],
      () => Jav.findById(id).select(slectConfig).maxTimeMS(12000).lean(), 30000);
    // 原记录恢复后优先使用原片。只读历史映射，不再为缺失 ID 随机配片。
    if (!video) {
      const map = await OldUrlMap.findOne({ oldId: id }).select("newId").maxTimeMS(3000).lean();
      if (map) video = await Jav.findById(map.newId).select(slectConfig).maxTimeMS(12000).lean();
    }
    if (!video || video.disable || typeof video.url !== "string" || !video.url.trim() ||
        await hasRemoval(video._id)) {
      if (playerOnly) return res.status(404).end();
      // 旧地址可能集中回访，避免每个 404 都执行全表随机抽样。
      const docs = await pageCache.data("missing-recommendations", [], () =>
        Jav.find(queryFirt).sort({ _id: -1 }).limit(16)
          .select("title img site source").maxTimeMS(1500).lean(), 30000
      ).catch(() => []);
      return res.status(404).render("404", { docs });
    }
    video = { ...video };
    const isHanime = video.site == "hanime";
    if (isHanime) {
      res.locals.curSite = "hanime";
    }

    const tags = Array.isArray(video.tag) ? video.tag.filter(Boolean) : [];
    const relateDoc = {
      ...queryFirt,
      _id: { $ne: video._id },
      ...(tags.length ? { tag: { $in: tags } } : {}),
    };
    if (video.site === "hanime") relateDoc.site = { $eq: "hanime" };
    else relateDoc.site = { $ne: "hanime" };

    const related = playerOnly ? [] : await pageCache.data("related", [String(video._id), video.site, tags], () => Jav.find(relateDoc)
      .sort({ date: -1 })
      .limit(22)
      .select({
        title: 1,
        img: 1,
        site: 1,
        tag: 1,
        cat: 1,
        date: 1,
        id: 1,
        path: 1,
        source: 1,
      })
      .maxTimeMS(12000).lean(), 120000);
    const docs = related.map(item => ({ ...item }));

    const SITE = crypto.getSiteUrl(req);

    const route = "/javs/" + video._id + ".html";
    const links = pageLinks(req, route, !isHanime);
    let title = sanitizeUnicode(video.title || "Video");
    let desc = sanitizeUnicode((video.desc || title).slice(0, 160));
    if (isCN && !isHanime) {
      title = t(title);
      desc = t(desc);
      docs.forEach((v) => {
        if (v.site !== "hanime") {
          v.title = t(v.title);
          v.desc = t(v.desc);
        }
      });
    }
    video.title = title;
    video.desc = desc;
    const ajax = req.query.ajax && !playerOnly;
    video.url = ajax ? encUrl(video.url || "") : maskPlaybackUrl(video.url);
    const tag=(process.env.PREROLL_VAST_URL ?? "https://kutajyxosicary.com/do2/4215fb4b69574dbca6161dad0540b366/vast").trim();
    res.locals.prerollTag=process.env.PREROLL_ENABLED==="0" || !/^https:\/\//i.test(tag) ? "" : tag;
    const backup=(process.env.PREROLL_VAST_BACKUP_URL || "").trim();
    res.locals.prerollBackup=res.locals.prerollTag && backup!==tag && /^https:\/\/[^\s]+$/i.test(backup) ? backup : "";
    let img;
    if (video.img) {
      try {
        const cover = new URL(/^(?:https?:)?\/\//i.test(video.img) ? video.img : (video.source || "") + video.img, SITE);
        if (/^https?:$/.test(cover.protocol)) img = cover.href;
      } catch { /* 无效封面不应中断播放 */ }
    }
    const date = new Date(Number(video.date));
    const validDate = +date > 0 && +date <= Date.now();
    res.locals.meta = {
      title: title + " - " + (process.env.SITE_NAME || "porncvd"),
      keywords: tags.join(","),
      desc,
      ...links,
      og: { type: "video.movie", title, desc, image: img },
      jsonLd: !playerOnly && video.url && img && validDate ? {
        "@context": "https://schema.org",
        "@type": "VideoObject",
        name: title,
        description: desc,
        thumbnailUrl: [img],
        uploadDate: date.toISOString(),
        embedUrl: SITE + (isHanime ? "" : res.locals.basePath) + "/player" + route,
      } : undefined,
    };
    if (playerOnly) {
      return res.render("player", { video });
    }
    const fentData = { video, docs };
    if (ajax) return res.send(fentData);

    const feedbackGroupUrl = require("../utils/feedback-group")() ? "/api/feedback-group" : "";
    res.set("Referrer-Policy","same-origin");
    return res.render("nice", { ...fentData, feedbackGroupUrl });
  }),
];
// 只解码用于识别标签的副本，不能重写 CDN 签名、查询参数或正常的图片片段。
function inspectImageText(text) {
  for (let i = 0; i < 3; i++) {
    const decoded = text
      .replace(/%([\da-f]{2})|\\u([\da-f]{4})|\\x([\da-f]{2})/gi,
        (_, pct, unicode, hex) => String.fromCharCode(parseInt(pct || unicode || hex, 16)))
      .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
      .replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi,
        (raw, hex, dec) => {
          const n = hex ? parseInt(hex, 16) : Number(dec);
          return n <= 127 ? String.fromCharCode(n) : raw;
        });
    if (decoded === text) break;
    text = decoded;
  }
  return text.replace(/[\x00-\x20\x7f]/g, "");
}

function crawlerImage(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const hash = value.indexOf("#");
  const img = hash !== -1 && /<\\?\/?script\b/i.test(inspectImageText(value.slice(hash + 1)))
    ? value.slice(0, hash) : value;
  const probe = inspectImageText(img);
  if (!probe || /[\x00-\x1f\x7f<>]/.test(img) || /<\\?\/?[a-z]/i.test(probe) ||
      /^(?!https?:\/\/)[a-z][a-z\d+.-]*:/i.test(probe)) return undefined;
  return img;
}

exports.resourcePost = asyncHandler(async (req, res) => {
  const obj = req.body || {};

  const id=Number.isSafeInteger(obj.id)?String(obj.id):obj.id;
  const site=Number.isSafeInteger(obj.site)?String(obj.site):obj.site;
  const validKey=v=>typeof v==="string" && v.trim().length>0;
  if (!validKey(id) || !validKey(site)) {
    return res.status(400).json({ ok: false, msg: "id 和 site 必填" });
  }

  // Imports cannot modify visibility, including when refreshing a paid takedown.
  const $set = {id,site};
  for(const field of ["title","title_en","desc","desc_en","keywords","keywords_en","img","tran",
    "uri","url","relate","cat","date","vipView","tag","type","path","source","actor","hot"]){
    if(Object.hasOwn(obj,field)) $set[field]=obj[field];
  }
  if(typeof $set.url!=="string" || !$set.url.trim()) delete $set.url;
  if (Object.hasOwn($set, "img")) {
    const img = crawlerImage($set.img);
    // 无法恢复的封面不覆盖旧值，新记录使用模型默认值。
    if (img === undefined) delete $set.img;
    else $set.img = img;
  }

  // upsert：有就更新，没有就创建
  const doc = await Jav.findOneAndUpdate(
    { id, site },
    { $set },
    {
      upsert: true,
      new: true, // 返回更新后的文档
      setDefaultsOnInsert: true,
    },
  ).lean();

  await pageCache.changed(doc._id, doc.disable).catch(err => console.warn("[缓存通知]", err.message));
  return res.json({ ok: true, data: doc });
});

exports.resourceFind = asyncHandler(async (req, res) => {
  const obj = req.body || {};
  console.log(obj, "-------");
  // upsert：有就更新，没有就创建
  const doc = await Jav.findOne(obj).lean();
  if (doc) {
    return res.json({
      code: 600,
      msg: "已经存在",
      data: doc,
    });
  }
  return res.json({ code: 200, data: doc });
});
exports.chatsHost = asyncHandler(async (req, res) => {
  const arr = req.body || {};
  if (!arr.length) {
    return res.json({
      code: 600,
      msg: "不能是空数组",
    });
  }
  const file = await saveRankJson({ site: arr[0].site, data: arr });
  return res.json({
    code: 200,
    file,
  });
});

exports.findMyTag = asyncHandler(async (req, res) => {
  const agg = await Jav.aggregate([
    { $match: { disable: { $ne: 1 }, tag: { $exists: true, $ne: null } } },
    { $project: { tag: 1 } },
    { $project: { tags: { $cond: [{ $isArray: "$tag" }, "$tag", ["$tag"]] } } },
    { $unwind: "$tags" },
    { $match: { tags: { $type: "string", $ne: "" } } },
    { $group: { _id: "$tags", cnt: { $sum: 1 } } },
    { $match: { cnt: { $gte: 50 } } },
    { $sort: { cnt: -1 } },
    { $limit: 5000 },
  ]);

  const filename = `tags_${Date.now()}.json`;

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

  // 美化输出（可选）
  res.send(JSON.stringify(agg, null, 2));
});

let watchingCache = {
  data: [],
  expire: 0,
};

async function getWatchingList({ siteArr = [], limit = 10 }) {
  const now = Date.now();

  // 30秒内直接走内存
  if (watchingCache.expire > now && watchingCache.data.length) {
    return watchingCache.data;
  }

  const watching = await Online.aggregate([
    {
      $group: {
        _id: "$vid",
        count: { $sum: 1 },
      },
    },
    { $sort: { count: -1 } },
    { $limit: limit * 2 },
  ]);

  const ids = watching.map((v) => v._id);

  let list = [];

  if (ids.length) {
    const videos = await Jav.find({
      _id: { $in: ids },
      site: { $nin: siteArr },
      disable: { $ne: 1 },
    }).lean();

    const map = new Map(videos.map((v) => [String(v._id), v]));
    list = ids.map((id) => map.get(String(id))).filter(Boolean);
  }

  if (list.length < limit) {
    const existIds = list.map((v) => v._id);

    const fillList = await Jav.find({
      _id: { $nin: existIds },
      site: { $nin: siteArr },
      disable: { $ne: 1 },
    })
      .sort({ createdAt: -1 })
      .limit(limit - list.length)
      .lean();

    list = list.concat(fillList);
  }

  list = list.slice(0, limit);

  watchingCache = {
    data: list,
    expire: now + 3 * 60 * 1000,
  };

  return list;
}

exports.home = asyncHandler(async (req, res) => {
  const { siteArr } = res.locals;

  const MAX_SAFE_PAGE = 2869;

  let page = Math.max(1, parseInt(req.query.page || "1", 10));
  page = Math.min(page, MAX_SAFE_PAGE);

  const limit = 40;
  const { t, isCN } = res.locals;

  const shouldRealtime = page <= REALTIME_MAX_PAGE;

  return pageCache.respond(req, res, { type: "home", page, realtime: shouldRealtime }, async () => {
    const query = { site: { $nin: siteArr }, ...queryFirt };

    const result = await Jav.paginate(query, {
      ...cacheQueryOptions(query),
      page,
      limit,
      sort: { date: -1 },
      select:
        "title title_en img site tag cat date id path vipView source site",
      lean: true,
      leanWithId: false,
    });

    const suffix = page > 1 ? " - 第" + page + (isCN ? "页" : "頁") : "";
    const label = isCN ? "最新成人视频" : "最新成人影片";
    res.locals.meta = {
      ...pageLinks(req, page > 1 ? "/?page=" + page : "/"),
      title: label + suffix + " - " + (process.env.SITE_NAME || "porncvd"),
      titlePage: label + suffix,
      desc: isCN ? "按更新时间浏览最新视频，探索热门分类和标签。" : "依更新時間瀏覽最新影片，探索熱門分類和標籤。",
      keywords: label,
      robots: result.docs.length ? undefined : "noindex,follow",
    };
    Object.assign(result, {
      ...withPageRange(result, { prelink: (res.locals.basePath || "/") + "?page=pageTpl" }),
      userVideo: {
        docs: [],
        title: "現正熱播中",
      },
    });

    if (isCN) {
      result.docs = result.docs.map((video) => {
        const isHanime = video.site == "hanime";
        if (isHanime) return video;

        return {
          ...video,
          title: t(video.title),
          keywords: t(video.title),
          desc: t(video.desc),
        };
      });
    }
    return result;
  });
});

const { addHotVideo, getHotVideos } = require("../utils/hot-memory");
exports.view = asyncHandler(async (req, res) => {
  if (!addHotVideo({ _id: req.body?.id }, req.ip, req.get("user-agent") || "")) {
    return res.status(400).json({ code: 1 });
  }

  return res.json({ code: 0 });
});

exports.hot = asyncHandler(async (req, res) => {
  let limit = parseInt(req.query.limit, 10);

  if (!Number.isFinite(limit) || limit <= 0) {
    limit = 48;
  }

  limit = Math.min(limit, 48);

  const { isCN, t } = res.locals;
  const docs = await getHotVideos(limit);
  if (isCN) {
    for (const video of docs) {
      if (video.site !== "hanime") video.title = t(video.title);
    }
  }
  res.locals.meta = {
    ...res.locals.meta,
    title: isCN ? "热门视频 - " + (process.env.SITE_NAME || "porncvd")
      : "熱門影片 - " + (process.env.SITE_NAME || "porncvd"),
    ...pageLinks(req, "/hot"),
    desc: isCN ? "浏览近期热门视频。" : "瀏覽近期熱門影片。",
  };
  if (!docs.length) res.setHeader("X-Robots-Tag", "noindex, follow");
  const result = {
    docs,
    code: 0,
  };
  if (req.query.ajax) {
    return res.send(result);
  }
  if (req.query.index) {
    return res.render("include/boot-list.html", result);
  }
  return res.render("boot", result);
});
