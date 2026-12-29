# PornCVD 稳定性增强后端模板（Express + Mongoose）

这份模板的目标：**抗爬、抗乱参、抗崩溃、避免 PM2 无限重启**。
> 视图模板（EJS）请继续沿用你线上 porncvd.com 的结构，本模板只强化后端稳定性。

## 关键增强
- 详情页 `/javs/:id.html`：**ObjectId 正则校验**（24位hex）→ 非法直接 404，不进数据库
- 全局错误兜底：任何异常都不会泄露堆栈，并避免未处理导致重启
- Mongo 连接：失败 **指数退避重试**（不 crash-loop）
- 限速：全站 baseline + 详情页更严格
- 日志：带 request-id，方便定位哪条路由触发问题
- 安全：helmet + body 限制 + 静态缓存

## 你需要的环境变量
- PORT=4350
- HOST=0.0.0.0   （可不填）
- NODE_ENV=production
- MONGO_URI=mongodb://127.0.0.1:27017/你的库
- SITE_URL=https://porncvd.com   （推荐，sitemap/canonical更准）

## 安装依赖
npm i express mongoose ejs helmet compression morgan express-rate-limit

## 启动（PM2 推荐）
pm2 start app.js --name porncvd
pm2 save

## Nginx 建议
在 Nginx 对 `/javs/` 做 limit_req，配合本模板更抗刷。


## 统一 404 / 报错页面
- 所有 404 与 500 都会渲染同一个视图 `boot`，并随机展示 16 条视频。
- 逻辑在 `utils/renderFallback.js` 和 `middleware/errors.js`。


## v3 说明
- 静态资源与 API 的 404/500 将直接返回文本状态，不渲染 boot 页面。
- 只有页面路由的 404/500 才会统一渲染 boot 并随机 16 条。

### 官方讨论组入口

在 .env 设置 FEEDBACK_GROUP_ALLOW_CN=0（默认），浏览器首选语言为 zh-CN 或 zh-Hans 系列、或代理传入 CF-IPCountry: CN 时隐藏入口。设置为 1 后重启服务可解除这两项限制。页面语言不影响判断。FEEDBACK_GROUP_URL 设为空可关闭全部入口。

代理应覆盖客户端传入的地区头，并为 /api/feedback-group 禁用缓存。首次上线清除旧播放页缓存。已有邀请链接的访问由 Telegram 管理。

### DPlayer 前贴片

详情页和嵌入播放器共用 DPlayer。默认开启前贴片。可在 .env 配置 PREROLL_ENABLED=0 关闭，设置 PREROLL_VAST_URL 更换 HTTPS VAST 地址，重启服务生效。浏览器直接请求广告，广告源需要支持跨域。支持 Linear MP4、HLS 和最多三层 Wrapper，不执行 VPAID 或第三方脚本。广告请求总超时 4 秒，素材加载或缓冲超时 8 秒，失败自动转入正片。广告和正片默认尝试有声自动播放。浏览器拦截后保持暂停，等待用户点击，不会自动切换静音。用户手动调整的音量和静音状态在切换正片时保留。

服务端渲染前核对下架状态，不再有前端 /api/playback 请求。发布时同步清理旧详情页、嵌入页缓存。CDN 应遵守 no-store，简繁体 /javs/*.html 及 /player/javs/*.html 均应绕过 HTML 和 404 缓存。已打开的页面不能撤回已经取得的播放地址。
