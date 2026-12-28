# USDT 一次性购买与浏览器下载

## 复用支付模块

业务服务端用固定的业务名称和价格创建商品。账户必须来自已验证会话，资源编号和标题来自业务数据库。价格单位为百万分之一 USDT。字符串编号仅支持字母、数字、下划线、连字符，最长 128 字符。

```js
const Entry = require("./models/GuestEntry");
const wallet = require("./utils/usdt-billing").createBilling(Entry);
const report = wallet.product("report", 1990000);

async function unlockReport(user, document) {
  const item = String(document._id);
  const charged = await report.buy(user.ledger, item, document.title);
  return { charged, item };
}
```

- `wallet.summary(account)` 查询汇总及最近的收支。
- `report.quote(account, item)` 查询余额、定价和是否已购买。报价不会冻结余额。
- `report.owns(account, item)` 检查交付权限。
- `report.buy(account, item, title)` 首次扣款返回 true，已购买返回 false。两者均可交付。捕获 funds 提示充值，busy 提示稍后重试，其余错误禁止交付。
- 所有业务共用一个只追加的账本。业务名和资源编号共同标识购买权，旧的 download 记录继续有效。禁止删除已结算的流水或绕开该模块直接写入消费流水。
- 仅适用于一次购买长期使用的商品。重复计次服务须为每笔独立交易设计稳定且唯一的服务端订单编号。

## 视频下载

详情页只缓存视频编号和显示价格。点击后调用 POST /api/download/intent，再跳转到客人中心。短时意图只用于同一账户、同一视频和同一价格的自动购买。单独打开或刷新带视频编号的链接只显示报价。已有缓存的旧表单进入报价页后需再点击一次。

客户页调用 account、quote、buy。由服务端核验余额、写入购买权后返回源站 URL。首次扣费发生在发放 URL 时，浏览器中断或合成失败可免费重试。永久可读的 CDN 链接无法阻止外部分享，需严格控制分发时应在源站实现临时授权并同时约束播放接口。

生产使用 HTTPS。站点代理不可缓存 /api/download/* 或含个人数据的接口，按原样转发 Origin、Referer、Cookie 和 X-Forwarded-Proto。发布时刷新旧详情模板、客人中心及相关脚本缓存。服务器无需 FFmpeg，不再使用 .paid-media。保留 .download-secret 和 MongoDB 数据，所有实例共享同一密钥。

DOWNLOAD_ORIGINS 为逗号分隔的 HTTPS 源站列表，默认值在 utils/paid-media.js。清单、嵌套清单、分片及合法密钥必须均在列表内，允许浏览器跨域读取且无需重定向或额外 Cookie。移动端保持页面在前台，合成后可保存或使用系统分享。无 OPFS 同步写入能力时使用上限 128 MiB 的内存模式。

浏览器库随 public/vendor/mediabunny 发布。测试脚本 tests/browser-mp4.js 使用本地 Chrome、playwright-core、FFmpeg 和 ffprobe，使用自生成静音视频和模拟 CDN。浏览器测试工具无需部署。tests/purchases.test.js 使用独立临时 MongoDB 数据库。
充值订单金额为 10–500 USDT，最多两位小数。请按订单显示的完整金额转账，识别尾数一并入账。

购买前用 quote 获取有效期 180 秒的 authorization，提交 buy 时原样带回。凭证绑定会话、账户、视频、源地址和价格。收到 409 时重新获取报价并确认。浏览器临时磁盘文件上限为 4 GiB，能估算配额时同时限制为剩余配额的 80%。内存模式上限为 128 MiB。

### 按视频付费下架

播放页「举报删除」要求填写理由并明确确认 30 USDT。理由最多 120 个字符，不写进 URL。余额不足时只跳转充值，充值后仍需确认。只下架本站视频，不清除外部 CDN、已下载副本。原下载购买记录保留，下架期间无法再次下载。

POST /api/download/delist-intent 签发 90 秒短时流程凭证，绑定当前会话、视频、价格、理由和恢复记录。客人中心通过 delist-quote 核对后调用 delist。每部视频只允许一笔有效下架流水，扣款与待办写入同一条账本记录。HTTP 202 表示正在处理。应用启动及每 30 秒重试 pendingDelist。下架通过 disable=1 触发现有模板，恢复通过 disable=0 重新开放。两者都刷新站内缓存。

### 私有管理入口

采集接口沿用原请求方式，不需要新增密钥。采集字段不能设置 disable，空播放地址不会覆盖原地址。付费下架任务核对账单 ID、视频 ID、消费类型、扣款序号及 30 USDT 金额。delistCycle 唯一索引保留每次上架期间的扣费标识，恢复后旧请求不能再次提交。部署时需要允许账本创建该索引，索引创建失败会阻止新扣款。

在服务所在项目根目录运行 node routes/delist-admin.js 查看本机管理链接。线上保留路径，换成该服务的 HTTPS 域名。不要分享完整链接或把它放进公开页面。链接本身授予查询与恢复权限。密钥保存在项目根目录的 .delist-key，已忽略提交，多实例需要共享该文件。反向代理须关闭该路径的访问日志和缓存。轮换时将文件内容替换为新的 32 字节随机值的 64 位十六进制文本，并重启所有实例。

管理页按时间倒序列出付费下架记录，每页 20 条。确认恢复后保留收费历史并标注恢复时间，不自动退款。恢复后可再次发起新的付费下架。
