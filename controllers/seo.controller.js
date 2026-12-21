"use strict";

const fs = require("node:fs/promises");
const { pipeline } = require("node:stream/promises");
const { gzip } = require("node:zlib");
const { promisify } = require("node:util");
const store = require("../utils/sitemap/store");
const rules = require("../utils/sitemap/rules");
const xml = require("../utils/sitemap/xml");
const { getSiteUrl } = require("../middleware/crypto");
const Cache = require("../utils/cache/manager");
const manifests = new Cache({ items: 2, maxEntry: 8 * 1024 ** 2, bytes: 16 * 1024 ** 2 });
const empty = xml.start + xml.end;
const compress = promisify(gzip);
let compressedEmpty;
const emptyBody = gzip => gzip ? (compressedEmpty ||= compress(empty)) : empty;

function site(req) {
  return rules.origin(process.env.SITE_URL || getSiteUrl(req));
}

exports.robots = (req, res) => {
  res.type("text/plain; charset=utf-8");
  res.send("User-agent: *\nAllow: /\n\nSitemap: " + site(req) + "/sitemap.xml\n");
};

function headers(res, gzip) {
  res.set("Content-Type", "application/xml; charset=utf-8");
  res.set("Cache-Control", "public, max-age=600, s-maxage=600");
  res.vary("Accept-Encoding");
  if (gzip) res.set("Content-Encoding", "gzip");
}

function serve(fixed) {
  return async (req, res) => {
    try {
      const name = fixed || req.path.slice(1).replace(/\.gz$/i, "").toLowerCase();
      const gzip = /\.gz$/i.test(req.path) || req.query.gz === "1" ||
        (!!req.headers["accept-encoding"] && req.acceptsEncodings("gzip", "identity") === "gzip");
      // 原分类入口仅保留 XML 外壳，不加入索引。
      if (name === "sitemap-cat.xml") {
        headers(res, gzip);
        return res.send(await emptyBody(gzip));
      }
      // 未通过核验的旧版本可能包含已下架地址，故障时只允许重试。
      const manifest = await manifests.getOrSet("manifest", () => store.read(store.root, "manifest"),
        { ttl: v => v ? 1000 : 500 }).catch(() => null);
      if (!manifest || manifest.site !== site(req)) throw new Error("缺少本站有效地图");
      const entry = manifest.files[name];
      if (!entry) {
        if (fixed && fixed !== "sitemap.xml") {
          headers(res, gzip);
          return res.send(await emptyBody(gzip));
        }
        return res.status(404).end();
      }
      const handle = await fs.open(store.file(store.root, entry, gzip), "r").catch(() => null);
      if (!handle) throw new Error("地图文件不可用");
      try {
        const stat = await handle.stat();
        if (stat.size !== (gzip ? entry.compressed : entry.bytes) ||
            stat.mtimeMs !== (gzip ? entry.gzTime : entry.rawTime)) throw new Error("地图文件已变更");
        headers(res, gzip);
        res.set("ETag", 'W/"' + entry.hash + (gzip ? "-gz" : "") + '"');
        res.set("Last-Modified", new Date(entry.modified).toUTCString());
        if (req.fresh) return res.status(304).end();
        res.set("Content-Length", String(stat.size));
        if (req.method === "HEAD") return res.end();
        await pipeline(handle.createReadStream(), res);
        return;
      } finally {
        await handle.close();
      }
    } catch (err) {
      if (res.headersSent || res.destroyed) return;
      console.warn("[网站地图读取]", err.message);
    }
    res.set("Cache-Control", "no-store");
    res.set("Retry-After", "300");
    return res.status(503).end();
  };
}

exports.sitemapIndex = serve("sitemap.xml");
exports.sitemapJavsMix = serve("sitemap-javs.xml");
exports.sitemapHanime = serve("sitemap-hanime.xml");
exports.sitemapTagTop = serve("sitemap-tag.xml");
exports.sitemapCat = serve("sitemap-cat.xml");
exports.sitemapJavsShard = serve();
