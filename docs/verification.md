# 验证流程

在项目根目录执行 `npm ci` 和 `npm run verify`。验证环境为 Node.js 24 和 npm 11。默认测试使用本机题库，不需要 Git LFS 模型，也不需要 Electron。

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

GitHub Actions 在拉取请求和 `main` 推送时运行 Linux 检查（格式、Lint、类型、构建、Sites、单元测试和 Playwright 端到端）。

| 顺序 | 命令                   | 检查内容                                                       |
| ---- | ---------------------- | -------------------------------------------------------------- |
| 1    | `npm run format:check` | Oxfmt 检查格式，不改文件                                       |
| 2    | `npm run lint`         | Oxlint 检查未定义变量、模块循环依赖和 React Hooks 等问题       |
| 3    | `npm run typecheck`    | TypeScript 严格模式检查前端源码                                |
| 4    | `npm run build`        | 生成前端资源、Sites 服务入口和配置                             |
| 5    | `npm run test:sites`   | 检查 Sites 请求处理                                            |
| 6    | `npm run test:unit`    | 检查阶段统计、本机追问、IndexedDB 存储、语音回退和界面契约     |
| 7    | `npm run test:e2e`     | 用 Playwright 打开构建后的网页，走通预览、文字回答、暂停和回放 |

`npm run check` 执行前三步，`npm test` 先构建再执行后四步。格式配置见 [.oxfmtrc.json](../.oxfmtrc.json)，规则与运行环境见 [.oxlintrc.json](../.oxlintrc.json)。格式化跳过固定的 Sites 文件。两项检查都排除依赖、第三方 WASM、构建产物和测试运行数据。

首次在本机跑端到端前，执行 `npx playwright install chromium`。

## 端到端测试

[测试入口](../tests/e2e.mjs) 启动 `vite preview`，用 Chromium 虚拟摄像头和麦克风打开构建后的网页。无语音识别时走文字回答和「下一题」。测试截图写入 `tests/runtime/`。

通过条件包括打开摄像头、完成至少两轮问答、暂停时计时不变、录像可解码、可按题目定位、可变速、可从历史重新打开。检查失败时查看 `tests/runtime/error.png` 和终端输出。

不要无超时地挂起浏览器或预览进程。

## 界面与设备

对照[选定设计稿](../tests/input/reference.png)检查 `tests/runtime/live.png` 和 `small.png`。在 1487 × 1058 和 900 × 630 窗口下，确认问题、圆形取景框、计时器和控制按钮完整可见。

真实摄像头、麦克风、中文语音播报和 Chrome / Edge 的中文识别需要在 macOS 或 Windows 的真实浏览器里单独验证。预览时确认镜像方向，回答时检查回声和断句，播放录像时核对画面与动作峰值位置。
