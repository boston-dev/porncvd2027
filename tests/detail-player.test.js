"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { verify } = require("../scripts/build-player");
const { maskPlaybackUrl } = require("../utils/buildMeta");

const dir = path.resolve(__dirname, "../views/include");
const read = name => fs.readFileSync(path.join(dir, name), "utf8");

test("生产校验兼容不同换行符，拒绝缺失、截断和版本不匹配的播放文件", t => {
  verify();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "player-check-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const source = path.join(tmp, "detail-player.js");
  const output = path.join(tmp, "detail-player.min.js");
  fs.writeFileSync(source, read("detail-player.js").replace(/\r?\n/g, "\r\n"));
  assert.throws(() => verify(tmp), { code: "ENOENT" });
  const code = read("detail-player.min.js").replace(/\r\n/g, "\n");
  fs.writeFileSync(output, code.slice(0, -20));
  assert.throws(() => verify(tmp));
  fs.writeFileSync(output, code);
  verify(tmp);
  fs.appendFileSync(source, "\n");
  assert.throws(() => verify(tmp));
});

// 模拟没有 fetch、URL 构造器的浏览器，在源码和生产脚本上运行相同用例。
for (const file of ["detail-player.js", "detail-player.min.js"]) {
  test(file + " 备用 HLS 配置兼容缺少 Object.assign 的环境", () => {
    let configure;
    const el = { id: "video-player", pause() {}, removeAttribute() {}, load() {}, appendChild() {} };
    const ctx = {
      document: { getElementById: id => id === el.id ? el : null, createElement: () => ({}) },
      fluidPlayer(id, options) { configure = options.modules.configureHls; return {}; },
    };
    vm.runInNewContext("Object.assign = undefined;\n" + read(file), ctx);
    ctx.switchVideo("https://media.test/sample.m3u8");
    const original = Object.freeze({ startLevel: 3, custom: true });
    assert.deepEqual({ ...configure(original) }, {
      custom: true, startLevel: -1, autoStartLoad: true, maxBufferLength: 30,
    });
    assert.equal(configure().startLevel, -1);
  });

  test(file + " 直连、原生 HLS、MP4 和单次热门上报", () => {
    const id = "123456789012345678901234";
    for (const mode of ["hls", "mp4", "error"]) {
      const url = "https://media.test/影片." + (mode === "mp4" ? "mp4" : "m3u8") + "?a=%2B&k=2";
      const input = { value: maskPlaybackUrl(url), removeAttribute() {}, getAttribute: () => "" };
      const calls = [];
      let tick, video, now = 1000;
      const context = {
        atob, window: {}, Date: { now: () => now },
        location: { pathname: (mode === "hls" ? "/zh-CN" : "") + "/javs/" + id + ".html" },
        document: {
          getElementById: () => input,
          createElement: () => new URL("https://example.org"),
          querySelector: key => ({ content: key.includes("image") ? "https://img.test/a.jpg" : "标题" })
        },
        DPlayer: function (opts) {
          video = opts.video;
          this.on = (event, cb) => { if (event === "timeupdate") tick = cb; };
        },
        XMLHttpRequest: function () {
          this.open = (...args) => { this.args = args; };
          this.setRequestHeader = (...args) => { this.header = args; };
          this.send = body => {
            calls.push({ args: this.args, header: this.header, body: JSON.parse(body) });
            if (mode === "error") throw new Error("模拟请求被拦截");
          };
        }
      };
      vm.runInNewContext(read(file), context);
      assert.equal(video.url, url);
      assert.equal(input.value, "");
      assert.equal(context.url, undefined);
      if (mode === "mp4") assert.equal(video.type, "auto");
      else {
        const el = { src: url, canPlayType: () => "probably" };
        video.customType.customHls(el);
        assert.equal(el.src, url);
        // 模拟支持 MSE 的浏览器，验证跨域签名参数完整传给 Hls.js。
        let loaded, attached;
        class Hls {
          static isSupported() { return true; }
          static Events = { ERROR: "error" };
          loadSource(src) { loaded = src; }
          attachMedia(media) { attached = media; }
          on() {}
        }
        context.window.Hls = context.Hls = Hls;
        video.customType.customHls(el);
        assert.equal(loaded, url);
        assert.equal(attached, el);
      }
      tick();
      now += 14999;
      tick();
      assert.equal(calls.length, 0);
      now++;
      tick();
      tick();
      assert.deepEqual(calls, [{
        args: ["POST", "/view/online.html", true],
        header: ["Content-Type", "application/json"],
        body: { id, source: "https://img.test", img: "/a.jpg", title: "标题" }
      }]);
    }
  });
}
