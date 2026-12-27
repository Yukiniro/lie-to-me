# Lie to Me

中文语音访谈网页应用。用户自由回答，应用根据回答继续追问。结束后可以按问题、说话阶段或面部动作峰值回放录像。动作系数仅用于定位画面，无法据此判断回答真假。

建议使用最新版 Chrome 或 Edge，并允许摄像头与麦克风。中文语音播报依赖浏览器 `speechSynthesis`，中文识别依赖 Web Speech API；不可用时仍可看题、打字回答并完成回放。

## 运行

从源码运行时，在项目根目录执行命令。验证环境为 Node.js 24 和 npm 11。先确认 `node -v` 为 `v24` 开头、`npm -v` 为 `11` 开头；若系统默认版本不符，按[验证流程](docs/verification.md)切换 Node 24。

```powershell
npm ci
npm run dev
```

开发服务器默认打开网页界面。生产构建后可用 `npm run preview` 预览。

```powershell
npm run build
npm run preview
```

## 完成一次访谈

1. 点击「打开摄像头」检查取景。此时尚未录制。
2. 点击「开始访谈」，听完问题后直接回答。停顿后应用会追问。
3. 若当前浏览器不能识别语音，在回答框输入文字并点击「下一题」。
4. 点击「结束并保存」，或说「结束访谈」。在回放页点击题目、阶段名或峰值时间定位录像。

录像和问答记录保存在当前浏览器的 IndexedDB 中。回放页可以下载 WebM 与 JSON，也可以删除记录。清除站点数据会同时清除这些记录。

默认使用本机题库追问。原始音视频留在本机浏览器，不会上传到应用自己的服务器。

## 开发

- `npm run format` 用 Oxfmt 整理格式。
- `npm run check` 检查格式、代码和 TypeScript 类型，Oxlint 警告也会导致失败。
- `npm run verify` 执行静态检查、构建和全部默认测试。

[模块与数据](docs/architecture.md) · [验证流程](docs/verification.md)
