# 模块与数据

## 一次访谈的执行顺序

1. [App](../src/App.tsx) 管理页面、当前访谈和回放记录。[Session](../src/Session.tsx) 显示预览、实时问题、输入音量和录制控制。
2. [Interview](../src/interview.ts) 管理媒体轨道、录制时钟和问答阶段。系统语音和麦克风混合写入录像，只有麦克风信号进入识别。暂停时冻结时钟。
3. [语音处理](../desktop/speech.ts) 按系统调用原生中文语音合成（Windows `System.Speech`、macOS `say`、Linux `espeak-ng`），并用 Silero 语音活动检测和 SenseVoice 转写。准备阶段分别检查系统中文语音与本地识别模型（含 Git LFS 指针）。[人脸采样](../src/face.ts) 用 MediaPipe 提取单人动作系数。
4. [本机题库](../src/questions.ts) 根据最近一轮回答选择未问过的问题。启用 [Codex](../desktop/codex.ts) 后，每轮发送当前问答及动作摘要。未找到 Codex、追问超时、失败或重复时使用本机候选题，准备页标明当前为本机题库。
5. 结束时等待剩余识别和录像写入完成。[录像存储](../desktop/recordings.ts) 用同一编号关联 WebM 和 JSON。[Review](../src/Review.tsx) 读取记录，按时间定位。新录制且启用 Codex 的访谈可手动复盘最近 24 轮，结果回写 JSON。

[预加载脚本](../desktop/bridge.ts) 只暴露访谈操作。[主进程](../desktop/main.ts) 校验请求来源并访问系统资源。渲染进程通过记录编号读取录像。桌面端 TypeScript 源码编译为 `desktop/*.cjs` 后由 Electron 加载；`window.interview` 的 IPC 方法与 `end` / `end-interview` 事件以 [共享契约](../shared/interview.ts) 为准。

## 记录格式

JSON 包含编号 `id`、总时长 `duration`、轮次 `turns`、Codex 开关 `ai`、结束原因 `reason` 和可选复盘 `summary`。时长和轮次时间均以毫秒计，排除暂停时间。

每轮保存问题 `q`、回答 `a`、问题来源 `source`、时间点和样本 `frames`。[阶段统计](../src/turn.ts) 使用左闭右开区间，回放和 Codex 共用同一份统计规则。

| 阶段   | 开始          | 结束               |
| ------ | ------------- | ------------------ |
| 听题   | 开始播放 `at` | 播放结束 `heard`   |
| 开口前 | `heard`       | 检测到开口 `onset` |
| 回答   | `onset`       | 本轮结束 `end`     |

样本按时间、眨眼、抬眉、嘴角上扬、皱眉排列。未检测到人脸时只存时间，统计时跳过。未开口时等待阶段延续到本轮结束。空阶段显示「—」。同一动作在一轮中有多个相同峰值时，选择第一次出现的时间。
