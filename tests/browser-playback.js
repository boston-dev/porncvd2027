"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {maskPlaybackUrl}=require("../utils/buildMeta");
test("DPlayer VAST: same player, tracking, skip and fallback without availability AJAX",async t=>{
  const browser=await require("playwright-core").chromium.launch({channel:"chrome",headless:true,args:["--autoplay-policy=no-user-gesture-required"]});
  t.after(()=>browser.close());
  const player=fs.readFileSync("views/include/detail-player.min.js","utf8");
  const root="https://fixture.invalid";
  const clip=fs.readFileSync("public/placeholder.mp4");
  for(const mode of ["backup","both-empty","backup-timeout","complete","skip","empty","blocked","media-error","off","timeout","hls","manual-ad","manual-main","desktop-click"]){
    const mobile=mode==="skip" || mode==="manual-ad";
    const page=await browser.newPage({locale:"zh-CN",isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?360:980,height:620}});
    page.setDefaultTimeout(6000);
    const seen=[];
    const tag=mode==="off" || mode==="manual-main"?"":root+"/vast";
    const main=mode==='hls'?'/main.m3u8':'/main.mp4';
    const mockHls='<script>window.Hls=function(){this.on=function(){};this.loadSource=function(url){window.hlsUrl=url};this.attachMedia=function(){}};Hls.isSupported=function(){return true};Hls.Events={ERROR:"error"}</script>';
    const html=mockHls+'<meta charset="utf-8"><script src="/style/js/DPlayer.min.js"></script><script defer src="/player-wallet.min.js"></script>'+
      '<div id="dplayer" style="height:260px"></div><input type="hidden" id="video-in" data-vast-backup="'+(["backup","both-empty","backup-timeout","complete","off"].includes(mode)?root+"/backup":"")+'" data-vast="'+tag+'" value="'+maskPlaybackUrl(root+main)+'"><script>'+player+'</script>';
    const event=name=>'<Tracking event="'+name+'">'+root+'/'+name+'</Tracking>';
    const vast='<VAST version="3.0"><Ad><InLine><Impression>'+root+'/impression</Impression><Creatives><Creative><Linear skipoffset="00:00:00"><TrackingEvents>'+event("start")+event("complete")+event("skip")+'</TrackingEvents><MediaFiles><MediaFile type="video/mp4">'+root+'/ad.mp4</MediaFile></MediaFiles><VideoClicks><ClickThrough>https://fixture.invalid/details</ClickThrough></VideoClicks></Linear></Creative></Creatives></InLine></Ad></VAST>';
    await page.context().route("**/*",async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==root) return route.abort();
      const p=u.pathname;
      seen.push(p);
      if(p==="/details") return route.fulfill({contentType:"text/html",body:"Local ad destination"});
      if(p==="/") return route.fulfill({contentType:"text/html",body:html});
      if(p==="/backup") return route.fulfill({contentType:"application/xml",body:mode==="both-empty"?"<VAST/>":vast});
      if(p==="/vast" && ["backup","both-empty"].includes(mode)) return route.fulfill({status:204});
      if(p==="/vast" && (mode==="timeout" || mode==="backup-timeout")) return;
      if(p==="/vast") return mode==="blocked"?route.abort():route.fulfill({contentType:"application/xml",body:mode==="empty"?"<VAST/>":vast});
      if(p==="/ad.mp4" && mode==="media-error") return route.fulfill({status:404});
      if(p.endsWith(".mp4")) return route.fulfill({contentType:"video/mp4",body:clip});
      if(p.endsWith(".js") || p.endsWith(".css")) return route.fulfill({path:"public"+p});
      return route.fulfill({status:204});
    });
    if(mode==="skip" || mode==="desktop-click") await page.addInitScript(()=>{
      const play=HTMLMediaElement.prototype.play;
      window.allowAd=false;
      HTMLMediaElement.prototype.play=function(){
        if(!window.allowAd && this.src.endsWith("/ad.mp4")) return Promise.reject(new Error("autoplay blocked"));
        return play.call(this);
      };
    });
    await page.addInitScript(blockSound=>{
      window.playedSources=[];
      document.addEventListener('playing',e=>{
        if(e.target.tagName==="VIDEO") window.playedSources.push({path:new URL(e.target.src).pathname,muted:e.target.muted,inline:e.target.playsInline});
      },true);
      if(blockSound){
        window.attempts=[];
        window.addEventListener('click',()=>{window.clicked=true;},true);
        const original=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
          window.attempts.push(this.muted);
          if(!window.clicked && !this.muted) return Promise.reject(new DOMException("Sound blocked","NotAllowedError"));
          return original.call(this);
        };
      }
    },mode.startsWith("manual-"));
    await page.goto(root);
    if(mode.startsWith("manual-")){
      await page.waitForFunction(()=>window.attempts.length && document.querySelector("video")?.readyState>=2);
      assert.deepEqual(await page.evaluate(()=>window.attempts),[false]);
      assert.ok(await page.evaluate(()=>document.querySelector("video").paused && !document.querySelector("video").muted));
      assert.equal(await page.locator(".dplayer .wallet-theme").count(),0);
      await page.locator(".dplayer-video-wrap").click({position:{x:60,y:65}});
      if(mobile && await page.evaluate(()=>!window.playedSources.length && document.querySelector("video").paused)){
        await page.locator(".dplayer-mobile-play").click();
      }
    }
    if(mode==="skip" || mode==="desktop-click"){
      await page.waitForFunction(()=>document.querySelector("video")?.readyState>=2);
      const details=page.locator(".ad-landing");
      assert.equal(await details.count(),0);
      assert.equal(await page.locator(".dplayer .wallet-theme").count(),0);
      assert.ok(!seen.includes("/impression"));
      await page.evaluate(()=>{const v=document.querySelector("video");v.playbackRate=0.25;window.allowAd=true;return v.play()});
      await details.waitFor();
      await page.evaluate(()=>document.querySelector("video").pause());
      await details.waitFor({state:"hidden"});
      await page.evaluate(()=>document.querySelector("video").play());
      await details.waitFor();
      assert.equal(await details.count(),1);
      assert.equal(await page.getByText("了解详情",{exact:true}).count(),0);
      const popup=page.waitForEvent('popup');
      if(mobile) await details.tap();
      else await details.click();
      const destination=await popup;
      await destination.waitForURL(root+"/details");
      await destination.close();
      assert.equal(seen.filter(p=>p==="/details").length,1);
      await page.getByText("跳过广告",{exact:true}).click();
      assert.equal(seen.filter(p=>p==="/details").length,1);
    }
    if(mode==="hls") await page.waitForFunction(()=>window.hlsUrl==="https://fixture.invalid/main.m3u8");
    else await page.waitForFunction(()=>window.playedSources.some(s=>s.path==="/main.mp4"));
    if(mode.startsWith("manual-")){
      const played=await page.evaluate(()=>window.playedSources);
      assert.ok(played.every(s=>!s.muted && s.inline));
      assert.equal(played[0].path,mode==="manual-ad"?"/ad.mp4":"/main.mp4");
    }
    assert.equal(await page.locator(".ad-landing").count(),0);
    assert.equal(await page.locator("video").count(),1);
    assert.ok(!seen.some(url=>url.includes("/api/playback")));
    if(mode==="complete" || mode==="skip"){
      assert.ok(seen.indexOf("/ad.mp4")<seen.indexOf("/main.mp4"));
      for(const name of ["impression","start",mode]) assert.equal(seen.filter(p=>p==="/"+name).length,1,seen.join(","));
      assert.equal(await page.locator(".dplayer .wallet-theme").count(),0);
    }
    const fallback=["backup","both-empty","backup-timeout"].includes(mode);
    assert.equal(seen.filter(p=>p==="/backup").length,fallback?1:0);
    if(fallback){
      assert.ok(seen.indexOf("/vast")<seen.indexOf("/backup"));
      assert.equal(seen.includes("/ad.mp4"),mode!=="both-empty");
    }
    if(mode==="off") assert.ok(!seen.includes("/vast"));
    await page.close();
  }
});
