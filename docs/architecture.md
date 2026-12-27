# 模块与数据

## 一次访谈的执行顺序

1. [App](../src/App.tsx) 管理页面、当前访谈和回放记录。[Session](../src/Session.tsx) 显示预览、实时问题、输入音量和录制控制。
2. [Interview](../src/interview.ts) 通过 `getUserMedia` 打开摄像头和麦克风，管理录制时钟和问答阶段。暂停时冻结时钟。
3. [语音](../src/speech.ts) 用浏览器 `speechSynthesis` 朗读中文问题，优先选择 `zh-CN` 声音；用 `SpeechRecognition` / `webkitSpeechRecognition` 识别中文回答。识别不可用时，界面提供文字回答和「下一题」。[人脸采样](../src/face.ts) 用 MediaPipe 提取单人动作系数。
4. [本机题库](../src/questions.ts) 根据最近一轮回答选择未问过的问题。
5. 结束时等待录像写入完成。[本地存储](../src/storage.ts) 用同一编号把 WebM 和 JSON 写入 IndexedDB。[Review](../src/Review.tsx) 读取记录，按时间定位，并可下载或删除。

界面不再通过桌面 IPC 访问系统能力。摄像头、语音、存储都在浏览器内完成。

## 记录格式

JSON 包含编号 `id`、总时长 `duration`、轮次 `turns`、结束原因 `reason`。时长和轮次时间均以毫秒计，排除暂停时间。`ai` 保留为兼容字段，当前固定为 `false`。

每轮保存问题 `q`、回答 `a`、问题来源 `source`、时间点和样本 `frames`。[阶段统计](../src/turn.ts) 使用左闭右开区间，回放共用同一份统计规则。

| 阶段   | 开始          | 结束               |
| ------ | ------------- | ------------------ |
| 听题   | 开始播放 `at` | 播放结束 `heard`   |
| 开口前 | `heard`       | 检测到开口 `onset` |
| 回答   | `onset`       | 本轮结束 `end`     |

样本按时间、眨眼、抬眉、嘴角上扬、皱眉排列。未检测到人脸时只存时间，统计时跳过。未开口时等待阶段延续到本轮结束。空阶段显示「—」。同一动作在一轮中有多个相同峰值时，选择第一次出现的时间。
