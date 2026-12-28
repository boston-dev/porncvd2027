"use strict";

// 只读取候选实例的 HTML，不打印响应正文、播放参数或数据库配置。
const http = require("node:http");
const assert = require("node:assert/strict");

async function checkCanary(port, origin, id) {
  const site = new URL(origin);
  assert.ok(site.protocol === "https:" && site.origin === origin, "需要 HTTPS 站点根地址，不带末尾斜线");
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, "本机端口无效");
  assert.ok(/^[a-f0-9]{24}$/.test(id), "需要有效的普通视频 ID");
  function get(path, status = 200) {
    return new Promise((resolve, reject) => {
      const request = http.get({
        hostname: "127.0.0.1", port, path, signal: AbortSignal.timeout(10000),
        headers: { host: site.host, "x-forwarded-proto": "https" },
      }, response => {
        response.on("error", reject);
        if (response.statusCode !== status) {
          response.resume();
          return reject(new Error("预期 HTTP " + status + "，实际 " + response.statusCode));
        }
        let html = "";
        response.setEncoding("utf8");
        response.on("data", chunk => { html += chunk; });
        response.on("end", () => resolve({ html, headers: response.headers }));
      });
      request.on("error", reject);
    });
  }
  const libraries = ["hls", "DPlayer", "fluidplayer"].map(name => "/style/js/" + name + ".min.js");
  const home = await get("/");
  assert.ok(!libraries.some(path => home.html.includes(path)) &&
    !home.html.includes("/style/js/lazyload.min.js"), "首页仍加载播放器或旧懒加载脚本");
  const covers = home.html.match(/<img\b[^>]*video-list-image[^>]*>/g) || [];
  const first = covers.find(tag => /\ssrc="[^"]+"/.test(tag));
  assert.ok(first && first.includes('loading="eager"') &&
    first.includes('fetchpriority="high"') && covers.filter(tag => tag.includes('fetchpriority="high"')).length === 1,
    "首页首屏封面或优先级异常");
  assert.ok(covers.slice(4).every(tag => tag.includes('loading="lazy"')), "首页非首屏封面未延迟加载");
  for (const prefix of ["", "/zh-CN"]) {
    const path = "/javs/" + id + ".html";
    const detail = await get(prefix + path);
    const embed = prefix + "/player" + path;
    assert.ok(detail.html.includes('rel="canonical" href="' + origin + prefix + path + '"'), "详情规范地址错误");
    const raw = detail.html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(raw, "缺少结构化数据，请选用有封面和发布日期的普通视频");
    let data;
    try { data = JSON.parse(raw[1]); } catch { throw Error("结构化数据解析失败"); }
    assert.ok(data.embedUrl === origin + embed && !data.contentUrl, "播放器地址错误");
    const player = await get(embed);
    assert.ok(player.headers["x-frame-options"] === "SAMEORIGIN", "缺少同源嵌入限制");
    assert.ok(/noindex/.test(player.headers["x-robots-tag"]), "缺少独立播放器索引限制");
    for (const { html, headers } of [detail, player]) {
      const hls = html.indexOf(libraries[0]);
      const dp = html.indexOf(libraries[1]);
      assert.ok(hls >= 0 && dp > hls && dp < html.indexOf('id="video-in"'), "播放器依赖缺失或顺序异常");
      assert.ok(/no-store/.test(headers["cache-control"]), "播放页面缓存策略错误");
      assert.ok(html.includes("/api/playback/"+id) && html.includes('id="playback-content" hidden') && !html.includes('value="v2.') && !html.includes("/placeholder/"), "播放数据异常");
    }
  }
  await get("/javs/invalid.html", 404);
  for (const path of libraries) {
    const asset = await get(path);
    assert.ok(/javascript/.test(asset.headers["content-type"]) && asset.html.length > 1000, "播放器脚本不可用");
  }
}

if (require.main === module) {
  const [, , port, origin, id] = process.argv;
  checkCanary(Number(port), origin, id).then(() => console.log("候选实例 HTTP 检查通过")).catch(err => {
    console.error("候选实例检查失败", err.message);
    process.exitCode = 1;
  });
}
module.exports = checkCanary;
