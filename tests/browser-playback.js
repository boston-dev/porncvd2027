"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ejs=require("ejs");

test("CDN playback gate: hidden until fresh, reject stale responses, retry and restore",async t=>{
  const browser=await require("playwright-core").chromium.launch({channel:"chrome",headless:true});
  t.after(()=>browser.close());
  const id="a".repeat(24);
  const gate=ejs.render(fs.readFileSync("views/include/playback-check.html","utf8"),{video:{_id:id},isCN:true});
  const html='<meta charset="utf-8">'+gate+'<div id="playback-content" hidden>Player<input id="video-in"></div>'+
    '<script>window.onPlaybackReady(function(){window.started=true})</script>';
  for(const width of [360,1280]){
    const page=await browser.newPage({viewport:{width,height:720}});
    page.setDefaultTimeout(5000);
    let status=410,stale=false;
    await page.route("**/*",async route=>{
      const req=route.request();
      if(req.method()==="GET") return route.fulfill({contentType:"text/html",body:html});
      const check=req.headers()["x-playback-check"];
      assert.ok(check);
      await new Promise(resolve=>setTimeout(resolve,500));
      return route.fulfill({status,headers:{"X-Playback-Check":stale?"old-response":check},json:{url:"v2.fixture"}});
    });
    await page.goto("https://fixture.invalid/");
    assert.equal(await page.isVisible("#playback-content"),false);
    await page.getByText("该视频已无法播放").waitFor();
    assert.equal(await page.evaluate(()=>!!window.started),false);
    status=200;stale=true;
    await page.reload();
    await page.waitForSelector("#playback-retry");
    assert.equal(await page.isVisible("#playback-content"),false);
    assert.equal(await page.evaluate(()=>!!window.started),false);
    stale=false;status=503;
    await page.click("#playback-retry");
    await page.waitForSelector("#playback-retry");
    assert.equal(await page.isVisible("#playback-content"),false);
    status=200;
    await page.click("#playback-retry");
    await page.waitForFunction(()=>window.started);
    assert.equal(await page.isVisible("#playback-content"),true);
    await page.close();
  }
});
