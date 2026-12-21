# 验证流程

在项目根目录执行 `npm ci` 和 `npm run verify`。验证环境为 Node.js 24 和 npm 11。Windows 需要可供 PowerShell 调用的 zh-CN 语音，macOS 需要已启用的中文系统语音，Linux 需要 `espeak-ng` 及其中文语音。本地识别模型须通过 `git lfs pull` 拉取完整的 `models/model.int8.onnx`。默认测试使用本机题库。打包前执行 `npm run check:model`，确认已通过 `git lfs pull` 取得完整的 `models/model.int8.onnx`。

## 云端 Node 24

先确认当前命令走的是 Node 24 和 npm 11：

```bash
node -v
npm -v
command -v node
```

`node -v` 应为 `v24` 开头，`npm -v` 应为 `11` 开头。云端或多版本环境里，系统默认 `node` 可能仍是其他版本。若检查失败，按下面顺序把 Node 24 加入 `PATH` 后再执行 `npm ci`：

```bash
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
  nvm use 24
fi

ls -d "$NVM_DIR/versions/node"/v24* 2>/dev/null
NODE24="$(ls -d "$NVM_DIR/versions/node"/v24* 2>/dev/null | sort -V | tail -1)"
if [ -n "$NODE24" ]; then
  export PATH="$NODE24/bin:$PATH"
fi

for candidate in /usr/local/bin/node /usr/bin/node "$HOME/.local/bin/node"; do
  if [ -x "$candidate" ] && "$candidate" -v | grep -q '^v24\.'; then
    export PATH="$(dirname "$candidate"):$PATH"
    break
  fi
done

hash -r
node -v
npm -v
```

Windows 云端若 `PATH` 前方是其他 Node，把 Node 24 安装目录放到前面，例如 `C:\Program Files\nodejs`。

## Electron 43 二进制

Electron 43 不再通过 `npm ci` 的 postinstall 下载运行二进制。`npm ci` 成功后，先检查：

```bash
cat node_modules/electron/path.txt
ls -l node_modules/electron/dist/electron
node scripts/ensure-electron.mjs --check
```

Linux 上 `path.txt` 应为 `electron`，二进制为 `node_modules/electron/dist/electron`。Windows 为 `electron.exe`，macOS 为 `Electron.app/Contents/MacOS/Electron`。

若 `path.txt` 或二进制缺失，或 `electron` 无法启动：

```bash
unset ELECTRON_SKIP_BINARY_DOWNLOAD
node scripts/ensure-electron.mjs
# 或
node node_modules/electron/install.js
```

仍失败时删除 `node_modules/electron` 后重新 `npm ci`，再执行上面的补装命令。确认二进制可启动时必须加短超时。Linux 无头环境配合 `xvfb-run`：

```bash
timeout 30s xvfb-run -a node_modules/electron/dist/electron --version
```

不要无超时运行 `npx electron --help` 或裸跑界面截图命令。

GitHub Actions 在拉取请求和 `main` 推送时运行 Linux 快速检查（格式、Lint、类型、构建、Sites / 桌面 / 集成 / 打包测试）。Windows 与 macOS 的完整打包和端到端验证通过手动触发 `workflow_dispatch` 执行，不会自动发版。

| 顺序 | 命令                       | 检查内容                                                                                                      |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1    | `npm run format:check`     | Oxfmt 检查格式，不改文件                                                                                      |
| 2    | `npm run lint`             | Oxlint 检查未定义变量、模块循环依赖和 React Hooks 等问题                                                      |
| 3    | `npm run typecheck`        | TypeScript 严格模式检查前端、共享契约与桌面端源码                                                             |
| 4    | `npm run build`            | 编译桌面端 CommonJS 产物，并生成前端资源、Sites 服务入口和配置                                                |
| 5    | `npm run test:sites`       | 检查 Sites 请求处理                                                                                           |
| 6    | `npm run test:desktop`     | 检查自定义协议路径校验、录像编号校验、共享 IPC 契约、Codex 发现/回退、跨平台语音自检与 Electron 43 二进制检查 |
| 7    | `npm run test:integration` | 检查阶段边界、缺失数据、追问去重、分块写入和重新读取                                                          |
| 8    | `npm run test:packaging`   | 检查 LFS 模型拦截、版本号来源和跨平台源码 zip                                                                 |
| 9    | `npm run test:e2e`         | 在隐藏的 Electron 窗口运行语音访谈与回放                                                                      |

`npm run check` 执行前三步，`npm test` 执行后六步。格式配置见 [.oxfmtrc.json](../.oxfmtrc.json)，规则与运行环境见 [.oxlintrc.json](../.oxlintrc.json)。格式化跳过固定的 Sites 文件。两项检查都排除依赖、模型、第三方 WASM、构建产物和测试运行数据。

## 端到端测试

[测试入口](../tests/environment.cjs) 将 [固定图像视频和合成语音](../tests/input/) 接入 Chromium 虚拟设备，使用应用实际的语音合成、转写、面部分析和录制流程。测试数据写入 `tests/runtime/`，与用户录像分开。

通过条件包括识别出首轮回答中的「装睡」、本机题库据此追问、暂停时计时不变、录像可解码、可按题目定位、可变速、可从历史重新打开。本机测试让同一段合成语音循环播放，检查第二次回答和下一道不重复的追问。首轮有效样本数除以第二题开始前的录制秒数须大于 12。检查失败时查看 `tests/runtime/error.png` 和终端输出。

## 可选的 Codex 验证

完成构建并登录 Codex CLI 后执行以下命令。Windows 可在 PowerShell 中设置环境变量；macOS 与 Linux 使用同样的 `TEST_CODEX=1`。该测试会发送测试问答文本和动作摘要。

```powershell
$env:TEST_CODEX = "1"
try { npm run test:e2e } finally { Remove-Item Env:TEST_CODEX }
```

Codex 测试在第一轮回答、第二题生成后结束录制，检查第二题来源、复盘生成和历史记录回读。应用的内容安全策略会拦截 MediaPipe 向外部发送运行日志的请求。

## 界面与设备

对照[选定设计稿](../tests/input/reference.png)检查 `tests/runtime/live.png` 和 `small.png`。在 1487 × 1058 和 900 × 630 窗口下，确认问题、圆形取景框、计时器和控制按钮完整可见。

真实摄像头、麦克风和扬声器需要单独验证。预览时确认镜像方向，回答时检查回声和断句，播放录像时核对音画同步与动作峰值位置。
