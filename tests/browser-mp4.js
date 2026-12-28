"use strict";
// Browser regression: provide playwright-core via NODE_PATH, plus Chrome, ffmpeg and ffprobe.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const {randomBytes}=require("node:crypto");
const exec=require("node:util").promisify(require("node:child_process").execFile);
const express=require("express");
test("browser MP4: clear and AES-128, desktop and mobile",{timeout:90000},async t=>{
  const {chromium}=require("playwright-core");
  const dir=await fs.mkdtemp(path.join(require("os").tmpdir(),"mp4-local-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.writeFile(path.join(dir,"fixture.key"),randomBytes(16));
  await fs.writeFile(path.join(dir,"keyinfo"),"fixture.key\nfixture.key\n");
  for(const type of ["plain","aes"]){
    await exec("ffmpeg",["-v","error","-f","lavfi","-i","color=c=blue:size=160x90:rate=25","-f","lavfi","-i","anullsrc=r=44100:cl=stereo","-t","3","-c:v","libx264","-g","25","-c:a","aac","-f","hls","-hls_time","1",...(type==="aes"?["-hls_key_info_file","keyinfo"]:[]),type+".m3u8"],{cwd:dir,windowsHide:true});
  }
  const app=express(),id="a".repeat(24),cdn="https://red.hjduas.xyz";
  const guest="A".repeat(16),account={guest,rechargeEnabled:true,balance:6000000,totals:{credit:6000000,debit:0},credit:[],debit:[]};
  let signedIn=false;
  let type,buys=0,checking=false,checks=0;
  app.set("view engine","html");app.engine("html",require("ejs").renderFile);
  app.use(express.json());
  let previewOwned=false;
  let removals=0;
  app.get("/admin-fixture",(_,res)=>res.render("delist-admin"));
  let restored=false;
  app.post("/admin-fixture",(req,res)=>{
    if(req.body.action==="restore"){restored=true;return res.json({ok:true});}
    res.json({rows:[{_id:"fixture",title:"Fixture",item:id,guest,micros:30000000,postedAt:new Date(),reportReason:"<b>reason</b>",restoredAt:restored?new Date():null}]});
  });
  app.get("/test",(_,res)=>res.send('<form class="buy-form" method="post" action="/zh-CN/customer"><input name="video" value="'+id+'"><input name="price" value="2990000"><button id="download-guest"><span data-download-label>Download</span></button></form><a hidden id="guest-entry"></a><a id="delist-entry" href="/zh-CN/customer#delist-'+id+'">Report and remove</a><link rel="stylesheet" href="/style/css/site-dialog.css?v=2"><script defer src="/player-wallet.min.js?v=1"></script>'));
  app.post("/api/download/:action",(req,res)=>{
    const action=req.params.action;
    if(action==="delist-intent") return res.json({intent:"report-proof"});
    if(action==="delist-quote") return res.json({direct:req.body.intent==="report-proof",title:"Fixture",price:30000000,balance:account.balance,authorization:"remove-ticket"});
    if(action==="delist"){
      assert.equal(req.body.authorization,"remove-ticket");
      assert.equal(req.body.price,"30000000");
      removals++;
      return res.json({done:true,charged:true});
    }
    if(action==="create"){
      signedIn=true;
      return res.json({guest,password:"temporary-fixture-password-12345"});
    }
    if(action==="account") return signedIn?res.json(account):res.status(401).json({legacy:false});
    if(action==="login"){
      signedIn=req.body.guest===guest && req.body.password==="test-login-password";
      return signedIn?res.json({guest}):res.sendStatus(401);
    }
    if(action==="entry") return res.json({visible:true,owned:req.body.video===id && previewOwned});
    if(action==="intent") return res.json(account.balance<2990000?{insufficient:true,price:2990000}:{intent:"mock"});
    if(action==="quote") return res.json({price:2990000,balance:account.balance,title:"Local fixture",authorization:'test-ticket',owned:false,direct:req.body.intent==="mock"});
    if(action==="buy"){assert.equal(req.body.authorization,"test-ticket");buys++;return res.json({charged:true,url:cdn+"/"+type+".m3u8",origins:[cdn]});}
    if(checking && action.startsWith('deposit-')){
      if(action==='deposit-check'){
        assert.equal(req.body.id,'fixture-order');
        checks++;
      }
      const order={status:checks>1?'credit':'pending',id:'fixture-order',qr:require('../utils/deposit-qr.json').rows,address:'T000000000000000000000000000000000',amount:'10.002826',serverTime:Date.now(),expiresAt:Date.now()+300000,txId:'mock'};
      return setTimeout(()=>res.json({order}),action==='deposit-check'?250:0);
    }
    res.json({order:null});
  });
  app.use(require("../routes/download-guest")(randomBytes(32)),express.static("public"));
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("events").once(server,"listening");
  const origin="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--disable-background-networking"]});
  t.after(()=>browser.close());
  for(const mobile of [false,true]){
    signedIn=false;
    const save=await browser.newPage({locale:'zh-CN',isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?360:1180,height:780},acceptDownloads:true});
    save.setDefaultTimeout(5000);
    await save.goto(origin+'/customer');
    await save.click('#create');
    await save.waitForSelector('#copy:visible');
    let count=0;
    save.on('download',()=>count++);
    const download=save.waitForEvent('download');
    await save.evaluate(()=>{const btn=document.getElementById('saved');btn.click();btn.click();});
    const png=await download;
    assert.equal(png.suggestedFilename(),'account-AAAA.png');
    const bytes=await fs.readFile(await png.path());
    assert.equal(bytes.toString('ascii',1,4),'PNG');
    assert.equal(bytes.readUInt32BE(16),1200);
    await save.waitForSelector('#gc-data:visible');
    assert.equal(await save.textContent('#initial'),'');
    assert.equal(count,1);
    await save.close();
  }
  signedIn=false;
  const login=await browser.newPage({locale:'en-US',viewport:{width:360,height:740}});
  login.setDefaultTimeout(4000);
  await login.goto(origin+'/customer');
  await login.fill('[data-action=login] input[name=guest]',guest);
  await login.fill('[data-action=login] input[name=password]','test-login-password');
  await login.click('[data-action=login] button.el-button');
  await login.waitForSelector('#gc-data:visible');
  assert.equal(await login.inputValue('[data-action=login] input[type=password]'),'');
  await login.click('#deposit .el-collapse-item__header');
  await login.fill('#dep-value','9.99');
  await login.click('#dep-create');
  await login.waitForSelector('#dep-feedback[data-state=error]');
  assert.match(await login.textContent('#dep-feedback'),/10–500/);
  await login.fill('#dep-value','15.25');
  assert.equal(await login.inputValue('#dep-value'),'15.25');
  await login.click('#tab-debit');
  assert.equal(await login.getAttribute('#tab-debit','aria-selected'),'true');
  await login.close();
  const remove=await browser.newPage({locale:"zh-CN",viewport:{width:320,height:640}});
  remove.setDefaultTimeout(5000);
  await remove.goto(origin+"/zh-CN/customer#delist-"+id);
  await remove.click("#delist-start");
  await remove.click(".sp-ok");
  await remove.waitForSelector("#deposit[open]");
  assert.equal(removals,0);
  account.balance=30000000;
  await remove.reload();
  await remove.click("#delist-start");
  await remove.click(".sp-cancel");
  assert.equal(removals,0);
  await remove.click("#delist-start");
  assert.match(await remove.textContent(".sp-ok"),/30 USDT/);
  assert.ok(await remove.isDisabled(".sp-ok"));
  await remove.fill("#report-reason","测试理由");
  await remove.click(".sp-ok");
  await remove.getByText("视频已下架。",{exact:true}).waitFor();
  assert.equal(removals,1);
  assert.equal(buys,0);
  await remove.route("**/test",async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace(/<form.*?<\/form>/,"")});
  });
  await remove.goto(origin+"/test");
  await remove.click("#delist-entry");
  await remove.fill("#report-reason","测试理由");
  await remove.click(".sp-ok");
  await remove.getByText("视频已下架。",{exact:true}).waitFor();
  assert.equal(removals,2);
  await remove.goto(origin+"/admin-fixture");
  await remove.locator("article").getByText("恢复上架",{exact:true}).waitFor();
  assert.match(await remove.textContent("article"),/30.00 USDT/);
  assert.match(await remove.textContent("article"),/<b>reason<\/b>/);
  assert.ok(await remove.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await remove.locator("article").getByText("恢复上架",{exact:true}).click();
  await remove.click(".sp-cancel");
  assert.equal(restored,false);
  await remove.setViewportSize({width:1200,height:800});
  await remove.locator("article").getByText("恢复上架",{exact:true}).click();
  await remove.click(".sp-ok");
  await remove.getByText(/已恢复 ·/).waitFor();
  await remove.close();
  account.balance=0;
  for (const [locale,expected,title] of [
    ['zh-HK','zh-TW','餘額不足'],['zh-Hans','zh-CN','余额不足'],
    ['ja-JP','ja','残高が不足しています'],['en-US','en','Insufficient balance'],
    ['fr-FR','zh-TW','餘額不足']]){
    const sample=await browser.newPage({locale,viewport:{width:320,height:650}});
    sample.setDefaultTimeout(5000);
    sample.on('pageerror',err=>console.log(err.stack?.slice(0,500)));
    await sample.goto(origin+'/test');
    await sample.click('button');
    await sample.waitForSelector('.site-prompt');
    assert.equal(await sample.locator('.el-dialog').count(),1);
    assert.equal(await sample.evaluate(()=>walletLocale.language),expected);
    assert.equal(await sample.textContent('#sp-title'),title);
    await sample.click('.wallet-language .el-select__wrapper');
    await sample.getByRole('option',{name:'English'}).click();
    assert.equal(await sample.textContent('.sp-ok'),'Add funds');
    await sample.click('.sp-ok');
    await sample.waitForSelector('#deposit[open]',{timeout:5000});
    assert.equal(await sample.evaluate(()=>walletLocale.language),'en');
    assert.equal(await sample.textContent('#dep-create'),'Create deposit order');
    assert.deepEqual(await sample.evaluate(()=>document.querySelector('main').innerText.replace(/繁體中文|简体中文|日本語/g,'').match(/[\u4e00-\u9fff]+/g)),null);
    await sample.click('.wallet-language .el-select__wrapper');
    await sample.getByRole('option',{name:'日本語'}).click();
    assert.equal(await sample.textContent('#dep-create'),'チャージ注文を作成');
    await sample.reload();
    assert.equal(await sample.evaluate(()=>walletLocale.language),'ja');
    await sample.close();
  }
  checking=true;
  const wallet=await browser.newPage({locale:'zh-CN',viewport:{width:375,height:700}});
  await wallet.goto(origin+'/zh-CN/customer');
  wallet.on('pageerror',err=>console.log(err.stack?.slice(0,500)));
  await wallet.waitForSelector('#dep-refresh:visible',{timeout:5000});
  await wallet.waitForTimeout(500);
  assert.doesNotMatch(await wallet.textContent('#dep-note'),/NaN/);
  assert.ok(await wallet.locator('#dep-qr').isVisible());
  assert.ok(await wallet.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.WALLET_PREVIEW) await wallet.screenshot({path:process.env.WALLET_PREVIEW,fullPage:true});
  await wallet.click('#dep-refresh');
  await wallet.waitForSelector('#dep-feedback[data-state=busy]',{timeout:2000});
  await wallet.waitForSelector('#dep-feedback[data-state=pending]',{timeout:3000});
  assert.match(await wallet.textContent('#dep-feedback'),/请勿重复转账/);
  await wallet.click('#dep-refresh');
  await wallet.waitForSelector('#dep-feedback[data-state=credit]',{timeout:3000});
  assert.equal(checks,2);
  await wallet.close();
  checking=false;
  const check=await browser.newPage({locale:"en-US"});
  previewOwned=true;
  await check.goto(origin+"/test");
  await check.getByText('Download for free',{exact:true}).waitFor({timeout:4000});
  previewOwned=false;
  await check.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await check.waitForFunction(()=>document.querySelector('[data-download-label]').textContent.includes('2.99 USDT'),null,{timeout:4000});

  await check.click("button");
  await check.waitForSelector(".sp-cancel");
  await check.keyboard.press("Escape");
  await check.waitForSelector(".buy-form button:enabled",{timeout:3000});
  await check.setViewportSize({width:320,height:540});
  await check.click("button");
  await check.waitForTimeout(400);
  const box=await check.locator(".sp-panel").boundingBox();
  assert.ok(box.x>=0 && box.x+box.width<=320);
  assert.match(await check.locator("#sp-text").textContent(),/2.99 USDT/);
  if(process.env.PROMPT_PREVIEW) await check.screenshot({path:process.env.PROMPT_PREVIEW});
  await check.click(".sp-cancel");
  await check.waitForSelector(".buy-form button:enabled",{timeout:3000});
  assert.equal(check.url(),origin+"/test");

  await check.click("button");
  await check.click(".sp-ok");
  await check.waitForSelector("#deposit[open]",{timeout:5000});
  assert.equal(buys,0);
  await check.close();
  account.balance=6000000;
  for(const mode of ["desktop","mobile","memory"]){
    const mobile=mode!=="desktop";
    type=mobile?"aes":"plain";
    const context=await browser.newContext({isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?375:1200,height:800},acceptDownloads:true});
    const seen=[];
    await context.route("**/*",async route=>{
      const u=new URL(route.request().url());
      if(u.origin===origin && mode==="memory" && u.pathname==="/mp4-worker.mjs"){
        const response=await route.fetch();
        const source=await response.text();
        return route.fulfill({response,body:source.replace("root=await navigator.storage.getDirectory();","throw Error('OPFS unavailable');")});
      }
      if(u.origin===origin) return route.continue();
      if(u.origin!==cdn) return route.abort();
      const name=path.basename(u.pathname);
      seen.push(name);
      const body=await fs.readFile(path.join(dir,name));
      return route.fulfill({status:200,headers:{"access-control-allow-origin":"*","content-type":name.endsWith("m3u8")?"application/vnd.apple.mpegurl":"application/octet-stream","content-length":String(body.length)},body});
    });
    const page=await context.newPage();
    page.on("pageerror",e=>console.log("page",e.message));
    page.on("console",m=>{if(m.type()==="error") console.log(m.text().slice(0,220));});
    let warned=false;

    await page.goto(origin+"/zh-CN/customer#download-"+id);
    await page.waitForSelector("#purchase-start:visible",{timeout:5000});
    assert.equal(buys,mode==="memory"?2:mobile?1:0);
    await page.goto(origin+"/test");
    const event=page.waitForEvent("download",{timeout:20000}).catch(()=>null);
    await page.click("button");
    if(mode==="memory"){await page.click(".sp-ok",{timeout:5000});warned=true;}
    try{
      await page.waitForSelector("#purchase-file:visible",{timeout:12000});
    }catch(err){console.log("status",await page.locator("#purchase-status").textContent(),seen);throw err;}
    if(mobile) await page.click("#purchase-file");
    const dl=await event;
    assert.ok(dl);
    assert.equal(warned,mode==="memory");
    const filename=path.join(dir,mode+".mp4");
    await dl.saveAs(filename);
    const probe=await exec("ffprobe",["-v","error","-show_entries","stream=codec_name,duration","-of","json",filename],{windowsHide:true});
    const tracks=JSON.parse(probe.stdout).streams;
    assert.ok(tracks.some(x=>x.codec_name==="h264" && Number(x.duration)>2.8));
    assert.ok(tracks.some(x=>x.codec_name==="aac"));
    if(mobile) assert.ok(seen.includes("fixture.key"));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await context.close();
  }
});
