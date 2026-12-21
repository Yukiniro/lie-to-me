# 项目约定

- 界面代码放在 `src/`。沿用[选定稿](tests/input/reference.png)的布局、控件结构、视觉层次、密度、间距、配色、字体、内容和留白。手绘插画围绕圆形取景框，录制中隐藏统计数据。
- 中文实时语音问答允许自由回答，自动追问。将用户明确的长期设计要求更新到本文件。
- 视觉依据不明确或与目标不一致时，在大幅修改前通过 Product Design 的 get-context 核对设计上下文。自行启动本地服务并打开预览检查。
- 遵循[验证流程](docs/verification.md)。交付前运行 `npm run verify`。访谈和回放需在 Electron 中验证。
- 使用 Node.js 24 与 npm 11。若 `node -v` 不是 `v24`，先按验证流程把 Node 24 加入 `PATH`，再执行 `npm ci`。
- Electron 43 在 `npm ci` 后不会通过 postinstall 下载二进制。启动前按验证流程检查 `path.txt` 与平台二进制；缺失时运行 `node scripts/ensure-electron.mjs`。
- 保持 `.openai/hosting.json`、`worker/index.js`、`scripts/prepare-sites-build.mjs` 和 `tests/sites-worker.test.mjs` 原样。移交 Sites 前执行 `npm run build` 和 `npm run test:sites`，确认生成 `dist/client/index.html`、`dist/server/index.js`、`dist/.openai/hosting.json`。
