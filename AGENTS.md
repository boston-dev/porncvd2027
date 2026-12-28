# 项目界面规范

新增或修改用户界面时，遵循以下规范。

- 新增和修改的 UI 严格遵循 Element Plus 官方设计规范。使用 Vue 3 和 Element Plus 实际组件及官方主题变量，优先 ElDialog、ElButton、ElInput、ElSelect、ElCard、ElCollapse、ElTabs、ElAlert 和 ElProgress。不要自行仿制同名组件或覆盖全局组件样式。
- 下载、客人中心和充值页采用官方深色主题。主操作使用 primary，成功、警告、错误分别使用对应的语义色。避免原生 alert、confirm、prompt。使用 public/site-dialog.js 的统一入口，按钮写明具体动作，涉及扣费时展示金额。
- 组件源码位于 ui/wallet.js，构建脚本为 ui/build.cjs。修改组件后在 ui 目录运行 npm run build，随项目交付 public/vendor/element-wallet 的产物及许可。不要直接编辑编译后的文件。
- 主次操作间隔至少 12px，触控区域至少 44px。弹窗可取消、可键盘操作、有清晰焦点，关闭后恢复焦点与页面状态。不要仅靠颜色传递状态。
- 提供加载中、空状态、失败及重试反馈。用户输入和接口文本使用安全的文本节点。动态余额、订单、购买状态通过接口获取，不写入可缓存页面。
- 保持简体和繁体文案一致。交付前验证桌面与手机窄屏布局、取消与确认路径、长文本换行和重复点击。修改缓存资源时更新版本号。
下载、账户和充值界面共用 public/wallet-i18n.js，维护繁体中文、简体中文、日语、英语四套文案。优先沿用用户选择，其次匹配浏览器语言，未匹配时使用繁体中文。
