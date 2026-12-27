"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const ejs = require("ejs");
const include = path.join(__dirname, "../views/include");

test("桌面、手机、推荐列表的封面优先级和地址", async () => {
  const docs = ["/1.jpg", "https://cdn.test/2.jpg?a=1&b=2", "//cdn.test/3.jpg", "4.jpg",
    "/5.webp", "", "data:text/html,test"].map((img, i) => ({
    _id: i, source: "https://img.test", img, title: '标题 "A"',
  }));
  for (const [isMobile, video, count] of [[false, null, 4], [true, null, 2], [false, {}, 0]]) {
    const html = await ejs.renderFile(path.join(include, "forItem.html"), {
      isMobile, video, docs, basePath: "", tplLang: "",
    });
    const images = html.match(/<img\b[^>]*>/g);
    assert.equal(images.length, docs.length);
    images.forEach((tag, i) => {
      assert.equal(tag.includes('loading="eager"'), i < count);
      assert.equal(tag.includes('loading="lazy"'), i >= count);
      assert.equal(tag.includes('fetchpriority="high"'), count > 0 && i === 0);
      assert.ok(tag.includes('width="640" height="360"'));
      assert.ok(tag.includes('alt="标题 &#34;A&#34;"'));
      assert.doesNotMatch(tag, /data-src|lazyload|common_pic/);
    });
    assert.ok(images[0].includes('src="https://img.test/1.jpg"'));
    assert.ok(images[1].includes('src="https://cdn.test/2.jpg?a=1&amp;b=2"'));
    assert.ok(images[2].includes('src="//cdn.test/3.jpg"'));
    assert.ok(images[3].includes('src="https://img.test/4.jpg"'));
    assert.ok(images.slice(5).every(tag => !tag.includes("src=")));
  }
});

test("WebP 封面仅重试一次，保留签名，不修改其他图片", () => {
  const head = fs.readFileSync(path.join(include, "boot-head.html"), "utf8");
  const script = head.split("<script>").find(part => part.includes('document.addEventListener("error"'));
  let fail, loaded;
  vm.runInNewContext(script.split("</script>")[0], {
    document: { addEventListener(name, fn, capture) {
      if (name === "load") { loaded = fn; return; }
      assert.equal(capture, true);
      fail = fn;
    } },
  });
  const img = {
    src: "https://img.test/1.jpg.webp?token=a.webp#x", tagName: "IMG",
    classList: { contains: name => name === "video-list-image" },
    getAttribute(k) { return this[k]; }, hasAttribute(k) { return k in this; },
    setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
  };
  const other = { ...img, classList: { contains: () => false } };
  fail({ target: other });
  assert.equal(other.src, img.src);
  fail({ target: img });
  assert.equal(img.src, "https://img.test/1.jpg?token=a.webp#x");
  loaded({ target: img });
  assert.equal(img["data-cover-ready"], "1");
  fail({ target: img });
  assert.equal(img["data-cover-ready"], undefined);
  assert.equal(img.src, undefined);
});
