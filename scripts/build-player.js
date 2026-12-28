"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

// 只编译详情页播放器，产物随代码发布，生产服务器不需要安装编译器。
const dir = path.resolve(__dirname, "../views/include");

// 统一换行符，确保 Windows 构建的文件在 Linux 检出后也能校验。
function read(file) {
  return fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

function bundle(source, code) {
  if (!code || /<\/script|<%|%>/i.test(code)) throw new Error("播放器产物无法安全内联");
  const hash = createHash("sha256").update(source).update("\0").update(code).digest("hex");
  return "/* " + hash + " */\n" + code + "\n";
}

// 运行时不加载编译器。校验源码与产物是否配套，防止漏发、截断或混用版本。
function verify(folder = dir) {
  const source = read(path.join(folder, "detail-player.js"));
  const output = read(path.join(folder, "detail-player.min.js"));
  const code = output.slice(output.indexOf("\n") + 1).trimEnd();
  if (output !== bundle(source, code)) {
    throw new Error("播放器产物校验失败，请重新执行 npm run build 并完整发布");
  }
}

if (require.main === module) {
  const { transformSync } = require("@swc/wasm");
  const source = read(path.join(dir, "detail-player.js"));
  const output = path.join(dir, "detail-player.min.js");
  const { code } = transformSync(source, {
    isModule: false,
    sourceMaps: false,
    minify: true,
    jsc: {
      parser: { syntax: "ecmascript" },
      target: "es5",
      minify: {
        compress: { passes: 2 },
        mangle: { topLevel: false },
        format: { comments: false, asciiOnly: true }
      }
    }
  });
  const result = bundle(source, code.trimEnd());
  if (!process.argv.includes("--check")) {
    fs.writeFileSync(output, result);
  } else if (read(output) !== result) {
    throw new Error("播放器产物已过期，请执行 npm run build");
  }
  verify();
  // Keep the cached player shell parseable by ES5 clients. Vue is loaded only on demand.
  const assets=path.resolve(dir,"../../public");
  const entry=["wallet-i18n.js","site-dialog.js","download-entry.js"].map(name=>read(path.join(assets,name))).join("\n;");
  const compiled=transformSync(entry,{isModule:false,minify:true,sourceMaps:false,
    jsc:{parser:{syntax:"ecmascript"},target:"es5"}}).code.trimEnd();
  const walletFile=path.join(assets,"player-wallet.min.js");
  if(!process.argv.includes("--check")) fs.writeFileSync(walletFile,compiled+"\n");
  else if(read(walletFile)!==compiled+"\n") throw Error("播放页交互脚本已过期，请执行 npm run build");
  console.log("播放器 ES5 产物校验完成", Buffer.byteLength(result), "字节");
}

module.exports = { verify };
