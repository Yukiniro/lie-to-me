import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
const session = await readFile(new URL("../src/Session.tsx", import.meta.url), "utf8");
const review = await readFile(new URL("../src/Review.tsx", import.meta.url), "utf8");
const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
const interview = await readFile(new URL("../src/interview.ts", import.meta.url), "utf8");
const storage = await readFile(new URL("../src/storage.ts", import.meta.url), "utf8");
const speech = await readFile(new URL("../src/speech.ts", import.meta.url), "utf8");

const fonts = [
  "Microsoft YaHei UI",
  "PingFang SC",
  "Hiragino Sans GB",
  "Noto Sans CJK SC",
  "Source Han Sans SC",
  "WenQuanYi Micro Hei",
  "sans-serif",
];

test("跨平台中文字体栈按 Windows、macOS、Linux 顺序回退", () => {
  const stack = css.match(/--sans:\s*([^;]+);/)?.[1] ?? "";
  let cursor = -1;
  for (const font of fonts) {
    const at = stack.indexOf(font);
    assert.ok(at > cursor, font);
    cursor = at;
  }
  assert.match(css, /font-family:\s*var\(--sans\)/);
  assert.match(css, /\.hint\s*\{[^}]*font:\s*500 15px var\(--sans\)/s);
  assert.doesNotMatch(css, /font:\s*500 15px "Microsoft YaHei UI"/);
});

test("参考稿视觉 token 与关键布局选择器保持不变", () => {
  assert.match(css, /--blue:\s*#68c8ff/);
  assert.match(css, /background:\s*#edf8ff/);
  assert.match(css, /\.timer i\s*\{[^}]*background:\s*#ff4746/s);
  assert.match(css, /--lens:\s*min\(65vh,\s*46vw\)/);
  assert.match(css, /@media \(max-width: 980px\), \(max-height: 720px\)/);
  for (const selector of [
    ".session",
    ".stage",
    ".lens",
    ".listener",
    ".writer",
    ".enter",
    ".timer",
    ".hint",
    ".transcript",
    ".controls",
    ".audio",
    ".review",
    ".archive",
    ".turn",
    ".confirm",
    ".answer",
  ]) {
    assert.match(css, new RegExp(selector.replace(".", "\\.") + "\\b"));
  }
  assert.match(session, /strokeStyle = "#119ffa"/);
  assert.match(session, /className="listener"/);
  assert.match(session, /className="writer"/);
  assert.match(session, /<u>\{term\}<\/u>/);
});

test("录制界面不渲染面部统计，回放页才展示动作表", () => {
  assert.doesNotMatch(session, /<table|ActionTable|动作均值|面部动作系数/);
  assert.match(review, /function ActionTable/);
  assert.match(review, /面部动作系数仅描述动作强度，无法判断回答真假。/);
  assert.match(app, /mode === "review"/);
});

test("网页访谈使用浏览器存储、语音和摄像头，不再依赖桌面 IPC", () => {
  assert.match(storage, /indexedDB\.open/);
  assert.match(speech, /speechSynthesis/);
  assert.match(speech, /zh-CN/);
  assert.match(speech, /webkitSpeechRecognition/);
  assert.match(interview, /getUserMedia/);
  assert.match(interview, /getLandmarker/);
  assert.doesNotMatch(app, /window\.interview/);
  assert.doesNotMatch(interview, /window\.interview/);
  assert.doesNotMatch(review, /window\.interview/);
  assert.match(session, /aria-label="文字回答"/);
  assert.match(session, /下一题/);
  assert.match(review, /download\(data\.id\)/);
});

test("端到端测试依赖的选择器仍由界面提供", async () => {
  const presentation = await readFile(new URL("../src/presentation.tsx", import.meta.url), "utf8");
  const e2e = await readFile(new URL("../tests/e2e.mjs", import.meta.url), "utf8");
  for (const selector of [
    ".enter",
    ".primary",
    "[aria-label=暂停]",
    "[aria-label=继续]",
    "[aria-label=结束并保存]",
    "[aria-label=文字回答]",
    ".timer",
    "h1",
    ".speed button",
    "video",
    ".turn",
    "header button",
    ".archive button",
  ]) {
    assert.match(e2e, new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(session, /className="enter"/);
  assert.match(session, /className="primary"/);
  assert.match(session, /className="timer"/);
  assert.match(session, /label=\{paused \? "继续" : "暂停"\}/);
  assert.match(session, /label="结束并保存"/);
  assert.match(review, /className="peak"/);
  assert.match(review, /className="speed"/);
  assert.match(review, /className=\{"turn "/);
  assert.match(review, /<video/);
  assert.match(app, /className="archive"/);
  assert.match(app, /<header>/);
  assert.match(app, /data-mode=\{mode\}/);
  assert.match(presentation, /aria-label=\{label\}/);
});
