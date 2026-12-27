# GitHub Muggle 0.2.0

[English](README.en.md)

GitHub Muggle（GitHub 麻瓜版）是一款 Chrome 浏览器扩展，帮助不懂代码的人更轻松地探索和使用 GitHub，让更多人享受开源世界。

## 主要功能

- 简化项目阅读，方便浏览 GitHub 项目内容。
- 搜索、翻译和智能筛选下载，帮助查找和理解需要的内容。
- 收藏感兴趣的项目，方便以后查看。

## 项目截图

![发现项目](01-discover-1280x800.png)

![替代项目](02-alternatives-1280x800.png)

## Chrome 应用商店

审核中，链接待补充。

## 关于项目

欢迎提出问题、分享建议或参与贡献，。

做这个项目的初心，是因为随着ai的发展，越来越多像我这样没有技术背景的开始进入代码社区，希望用一种更“麻瓜”的方式，让更多人也能使用 GitHub，享受开源世界。

我没有技术背景，这个项目的迭代完全由 AI 帮我完成，如果您愿意帮助我们这样的群体浏览Github，欢迎加入帮助我一起把这个项目做得更好！

（虽然只是一个很小的浏览器插件）

## 构建与测试

本目录是基于 0.1.0 工程副本修改的可继续开发版本。原工程未覆盖。使用 Node.js 和 npm，本次构建使用 Node 24.16.0。

在本目录执行以下命令。首次安装依赖需要连接 npm 注册表。

```sh
npm ci
npm run typecheck
npm run build
npm test
```

构建输出到 dist。测试使用 dist 内的实际 Service Worker、清单、静态文件和同一份 TypeScript 核心逻辑。请确保 dist 与源文件同步后测试。Chrome 加载 dist。提交时只压缩 dist 内部文件。

## 关键入口

- src/core/downloader.ts 与 osDetect.ts 负责设备与文件匹配。downloadMirror.ts 校验代理链接。
- src/core/services.ts 和 src/background 负责外部请求、来源校验与授权。src/core/storage.ts 负责本地存储和升级时的默认值。
- src/content 是 GitHub 页面视图，src/popup 是扩展弹窗，src/hub 是探索大厅。
- src/i18n/locales 是界面语言，public/_locales 是商店清单语言。版本升级请同步清单、package.json、锁文件和界面版本。
- public/THIRD_PARTY_NOTICES.txt 收录所用前端库许可，依赖升级时请同步。
