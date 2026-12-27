const { getSiteUrl } = require("../middleware/crypto");

// route 不带语言前缀，首页简体入口为 /zh-CN。
function pageLinks(req, route, bilingual = true) {
  const origin = getSiteUrl(req);
  const tw = origin + route;
  if (!bilingual) return { canonical: tw };
  const cn = origin + "/zh-CN" + route.replace(/^\/(?=\?|$)/, "");
  return {
    canonical: req.path.startsWith("/zh-CN") ? cn : tw,
    alternates: { "zh-Hant": tw, "zh-Hans": cn, "x-default": tw },
  };
}

function buildListMeta({ req, type, name, slug = name, page, totalPages, siteName = "porncvd" }) {
  const genre = type === "genre";
  const base = genre ? "/genre" : "/" + type + "/" + encodeURIComponent(slug) + "/";
  const site = genre ? "" : String(req.query.site || "").trim();
  const route = base + (page > 1 ? (genre ? "/" : "") + page : "") +
    (site ? "?site=" + encodeURIComponent(site) : "");
  const suffix = page > 1 ? " - 第" + page + "頁" : "";
  const label = name + (type === "tag" ? "影片合集" : "分類影片");
  const invalid = !name || name.length > 40 || !Number.isFinite(page) ||
    page < 1 || page > (totalPages || 0) || page > 200;
  return {
    ...pageLinks(req, route, !genre),
    title: label + suffix + " - " + siteName,
    keywords: name,
    desc: "瀏覽「" + name + "」的影片，依更新時間排列。" + suffix,
    titlePage: label + suffix,
    descPage: "依更新時間瀏覽「" + name + "」的相關影片。",
    robots: invalid ? "noindex,follow" : undefined,
  };
}

function sanitizeUnicode(str = '') {
   if (typeof str !== 'string') return ''
  // 删除未配对的 UTF-16 代理项（半个 emoji）
  return String(str).replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    ''
  );
}
const fs = require("fs/promises");
const path = require("path");

async function saveRankJson({ site, data }) {
  const filePath = path.join(process.cwd(), "ranks",`${site}.json`);
  const dir = path.dirname(filePath);

  // 1) 确保目录存在（ranks/site/）
  await fs.mkdir(dir, { recursive: true });

  // 2) 写文件（格式化，方便排查）
  const json = JSON.stringify(data, null, 2);
  await fs.writeFile(filePath, json, "utf8");

  return filePath;
}
const { randomBytes } = require("node:crypto");

// 仅用于详情页的可逆混淆。掩码随页面下发，不能替代媒体服务器鉴权。
function maskPlaybackUrl(url) {
  if (!url) return "";
  const bytes = Buffer.from(url, "utf8");
  const mask = randomBytes(bytes.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= mask[i];
  return "v2." + Buffer.concat([mask, bytes]).toString("base64");
}

// 旧版 AJAX 调用方仍使用原编码。
function encUrl(url) {
  const b64 = Buffer.from(url, "utf8").toString("base64");
  let out = "";
  for (let i = 0; i < b64.length; i++) {
    out += String.fromCharCode(b64.charCodeAt(i) + 3);
  }
  return out;
}
module.exports = {pageLinks, encUrl, maskPlaybackUrl, buildListMeta,sanitizeUnicode,saveRankJson };
