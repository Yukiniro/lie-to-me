# Lie to Me

中文语音访谈应用，支持 Windows、macOS 与 Linux。用户自由回答，应用根据回答继续追问。结束后可以按问题、说话阶段或面部动作峰值回放录像。动作系数仅用于定位画面，无法据此判断回答真假。

## 运行

已打包的版本需要保留整个应用目录。Windows 双击 `Lie to Me.exe`，macOS 打开 `Lie to Me.app`，Linux 运行 `Lie to Me` 可执行文件。启用摄像头、麦克风，以及当前系统的中文语音：Windows 使用 zh-CN 语音包，macOS 启用系统中文语音，Linux 安装 `espeak-ng`。

从 GitHub 克隆时，先安装 Git LFS，在克隆后的项目根目录执行 `git lfs pull`，获取语音模型 `models/model.int8.onnx`。若该文件仍是 LFS 占位指针，打包脚本会报错并提示重新拉取。应用生成的 `Lie-to-Me-source.zip` 已包含该模型。

从源码运行时，在项目根目录执行命令。验证环境为 Node.js 24 和 npm 11。先确认 `node -v` 为 `v24` 开头、`npm -v` 为 `11` 开头；若系统默认版本不符，按[验证流程](docs/verification.md)切换 Node 24。`npm ci` 只安装 Electron 43 的 JS 包，二进制在首次运行或执行 `node scripts/ensure-electron.mjs` 时下载。已打包版本包含对应平台的 Electron、原生识别库和本机模型。

```powershell
npm ci
npm run build
npm start
```

修改前端后重新构建并重启应用。`npm run dev` 只预览网页界面，摄像头访谈和历史记录需要 Electron。

## 完成一次访谈

1. 点击「打开摄像头」检查取景。此时尚未录制。
2. 点击「开始访谈」，听完问题后直接回答。停顿后应用会追问。
3. 点击「结束并保存」，或说「结束访谈」。在回放页点击题目、阶段名或峰值时间定位录像。

录像和问答记录保存在系统「视频」文件夹下的 `Lie to Me` 目录。删除一条记录会把配对的 WebM 和 JSON 移入回收站。

默认使用本机题库。预览时可选「Codex 追问与复盘」，需要已登录的 Codex CLI；应用会在 PATH 以及各系统常见的 npm、pnpm、Homebrew 安装位置查找。未找到或调用失败时回退本机题库。应用会将问答文本和面部动作摘要交给 Codex，可能联网。原始音视频留在本机。

## 开发

- `npm run format` 用 Oxfmt 整理格式。
- `npm run check` 检查格式、代码和 TypeScript 类型，Oxlint 警告也会导致失败。
- `npm run verify` 执行静态检查、构建和全部默认测试。
- `npm run check:model` 校验 `models/model.int8.onnx` 不是 Git LFS 占位指针。
- `npm run ensure:electron` 检查并在缺失时补装 Electron 43 二进制。
- `npm run package` 按当前系统生成便携可运行包：Windows 为 `release/Lie to Me/Lie to Me.exe`，macOS 为 `release/Lie to Me.app`，Linux 为 `release/Lie to Me/Lie to Me`。
- `npm run package:source` 生成 `release/Lie-to-Me-source.zip`，包含本机模型和测试输入。

[模块与数据](docs/architecture.md) · [验证流程](docs/verification.md)
