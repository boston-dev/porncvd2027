"use strict";

const path = require("node:path");
const ejs = require("ejs");
const controllers = require("../../controllers/javs.controller");

// 复用线上控制器生成分页、语言和规范地址，不启动应用、不发送 HTTP 请求。
module.exports = function warm(type, locals, page, name, site) {
  if (!process.env.SITE_URL || process.env.CACHE_ENABLED === "0" || process.env.PAGE_DISK_CACHE_ENABLED === "0") {
    throw new Error("预热需要配置 SITE_URL 并启用页面磁盘缓存");
  }
  const origin = new URL(locals.IndexSite);
  const home = type === "home";
  const route = home ? "/" : "/" + type + "/" + (name ? encodeURIComponent(name) + "/" : "") + page;
  const req = {
    protocol: origin.protocol.slice(0, -1),
    headers: { host: origin.host },
    get: field => field === "host" ? origin.host : undefined,
    path: locals.basePath + route,
    params: { name, p: String(page) },
    query: home ? { page: String(page) } : site ? { site } : {},
  };
  locals.cacheWarm = true;
  return new Promise((resolve, reject) => {
    const res = {
      locals, setHeader() {}, send: () => resolve(),
      render(view, result, callback) {
        if (!callback) return reject(new Error("预热页面无法渲染：" + route));
        ejs.renderFile(path.resolve(__dirname, "../../views", view + ".html"),
          { ...locals, ...result }, callback);
      },
    };
    controllers[type](req, res, reject);
  });
};
