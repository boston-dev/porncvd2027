const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { run, send } = require("../utils/telegram");

test("preview, interval and seven-day deduplication", async t => {
  const dir = await fs.mkdtemp(path.join(require("node:os").tmpdir(), "tg-test-"));
  t.after(() => fs.rm(dir, { recursive: true }));
  let time = Date.now();
  let count = 0;
  const opts = { dir, env: { TG_CHAT_ID: "-123", SITE_URL: "https://example.org", TG_BOT_TOKEN: "123:test" },
    now: () => time, rank: async () => [{ _id: "a".repeat(24), title: "test", img: "a.jpg", source: "/upload" }],
    deliver: async () => { count++; } };
  const [item] = await run({ ...opts, preview: true });
  assert.equal(item.photo, "https://example.org/upload/a.jpg");
  assert.equal(count, 0);
  await run(opts);
  assert.deepEqual(await run(opts), []);
  time += 3600000;
  assert.deepEqual(await run(opts), []);
  time += 7 * 86400000;
  await run(opts);
  assert.equal(count, 2);
});

test("bad photo falls back to text with buttons", async () => {
  const calls = [];
  await send("dummy", "-1", { photo: "test", caption: "caption", reply_markup: {} }, async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return { json: async () => calls.length === 1 ? { error_code: 400, description: "wrong file identifier" } : { ok: true } };
  });
  assert.equal(calls[1].text, "caption");
  assert.deepEqual(calls[1].reply_markup, {});
});

test("manual send respects deduplication without moving the scheduled batch", async t => {
  const dir = await fs.mkdtemp(path.join(require("node:os").tmpdir(), "tg-test-"));
  t.after(() => fs.rm(dir, { recursive: true }));
  const opts = { dir, env: { TG_CHAT_ID: "-123", SITE_URL: "https://example.org", TG_BOT_TOKEN: "123:test", TG_PUSH_LIMIT: "1" },
    rank: async () => ["a","b","c"].map(x=>({_id:x.repeat(24),title:x})), deliver: async () => {} };
  const selected = "b".repeat(24);
  assert.equal((await run({...opts, selected}))[0].title,"b");
  assert.deepEqual(await run({...opts, selected}),[]);
  assert.equal((await run(opts))[0].title,"a");
  assert.equal((await run({...opts, selected:"c".repeat(24)}))[0].title,"c");
  assert.equal((await run({...opts,list:true})).filter(x=>x.sentAt).length,3);
});

test("public list requires exact query and send requires password", async t => {
  const express = require("express");
  const router = require("../routes/telegram");
  const app = express();
  app.engine("html",require("ejs").renderFile);
  app.set("view engine","html");
  const id="b".repeat(24);
  let calls=0;
  app.use(express.json(), router({ loadConfig:async()=>({autoPush:false,TG_ADMIN_PASSWORD:"mock"}),run:async opts=>{
    if(opts.preview) return [{id,title:"<test>",reply_markup:{inline_keyboard:[[{url:"https://example.org"}]]}}];
    assert.deepEqual(opts.batch,[id]);
    calls++;
    return [id];
  }}));
  const server=app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  t.after(()=>server.close());
  const url="http://127.0.0.1:"+server.address().port+router.page;
  for(const suffix of ["","?zmkm=2","?zmkm=1&zmkm=1"]) assert.equal((await fetch(url+suffix)).status,404);
  const page=await fetch(url+"?zmkm=1");
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/&lt;test&gt;/);
  assert.equal(html.match(/<button/g).length,1);
  assert.match(html,/一键推送/);
  new Function(html.split("<script>")[1].split("</script>")[0]);
  const post=(password,suffix="?zmkm=1")=>fetch(url+suffix,{method:"POST",headers:{"Content-Type":"application/json","X-TG-Action":"send"},body:JSON.stringify({ids:[id],password})});
  assert.equal((await post("mock","")).status,404);
  assert.equal((await post("wrong")).status,403);
  const first = await post("mock");
  assert.equal(first.status,200);
  const cookie = first.headers.get("set-cookie");
  assert.match(cookie,/HttpOnly/);
  const headers = {cookie:cookie.split(";")[0]};
  assert.match(await (await fetch(url+"?zmkm=1",{headers})).text(),/data-saved="true"/);
  const retry = () => fetch(url+"?zmkm=1",{method:"POST",headers:{...headers,"Content-Type":"application/json","X-TG-Action":"send"},body:JSON.stringify({ids:[id]})});
  assert.equal((await retry()).status,200);
  headers.cookie += "0";
  assert.equal((await retry()).status,403);
  assert.equal(calls,2);
});

test("one click sends only the previewed batch once", async t => {
  const dir = await fs.mkdtemp(path.join(require("node:os").tmpdir(), "tg-test-"));
  t.after(() => fs.rm(dir, {recursive:true,force:true}));
  const sent = [];
  const opts = {dir,env:{TG_CHAT_ID:"-123",SITE_URL:"https://example.org",TG_BOT_TOKEN:"123:test",TG_PUSH_LIMIT:"2"},
    rank:async()=>["a","b","c"].map(x=>({_id:x.repeat(24),title:x})),deliver:async(_,__,item)=>sent.push(item.title)};
  const batch=(await run({...opts,batch:true,preview:true})).map(x=>x.id);
  assert.deepEqual(await run({...opts,batch:batch.slice(1)}),[]);
  await run({...opts,batch});
  assert.deepEqual(await run({...opts,batch}),[]);
  assert.deepEqual(sent,["a","b"]);
});
