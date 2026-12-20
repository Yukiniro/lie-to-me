import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRecordings } from "../desktop/recordings.cjs";
import {
  isApplePlatform,
  revealActionLabel,
  trashConfirmText,
  trashName,
} from "../src/platform.ts";

const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
const session = await readFile(new URL("../src/Session.tsx", import.meta.url), "utf8");
const review = await readFile(new URL("../src/Review.tsx", import.meta.url), "utf8");
const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
const environment = await readFile(new URL("../tests/environment.cjs", import.meta.url), "utf8");
const main = await readFile(new URL("../desktop/main.cjs", import.meta.url), "utf8");
const recordings = await readFile(new URL("../desktop/recordings.cjs", import.meta.url), "utf8");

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

test("端到端测试依赖的选择器仍由界面提供", async () => {
  const presentation = await readFile(new URL("../src/presentation.tsx", import.meta.url), "utf8");
  for (const selector of [
    ".enter",
    ".primary",
    "input",
    "[aria-label=暂停]",
    "[aria-label=继续]",
    "[aria-label=结束并保存]",
    ".timer",
    "h1",
    ".speed button",
    ".peak",
    "video",
    ".turn",
    "header button",
    ".archive button",
    "main[data-mode=home] header button",
  ]) {
    assert.match(environment, new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(session, /className="enter"/);
  assert.match(session, /className="primary"/);
  assert.match(session, /className="timer"/);
  assert.match(session, /<input type="checkbox"/);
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

test("回放页按平台使用访达与废纸篓或文件夹与回收站文案", () => {
  assert.equal(
    isApplePlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel"),
    true,
  );
  assert.equal(isApplePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Win32"), false);
  assert.equal(isApplePlatform("Mozilla/5.0 (X11; Linux x86_64)", "Linux x86_64"), false);
  assert.equal(trashName(true), "废纸篓");
  assert.equal(trashName(false), "回收站");
  assert.equal(revealActionLabel(true), "在访达中显示");
  assert.equal(revealActionLabel(false), "打开所在文件夹");
  assert.equal(trashConfirmText(true), "将录像与访谈记录移入废纸篓？");
  assert.equal(trashConfirmText(false), "将录像与访谈记录移入回收站？");
  assert.match(review, /revealActionLabel\(\)/);
  assert.match(review, /trashConfirmText\(\)/);
  assert.match(review, /api\.reveal\(data\.id\)/);
  assert.match(review, /api\.remove\(data\.id\)/);
});

test("录像保存到系统视频目录，定位与删除走跨平台 shell 接口", async (t) => {
  assert.match(main, /path\.join\(app\.getPath\("videos"\), "Lie to Me"\)/);
  assert.match(recordings, /shell\.showItemInFolder\(videoPath\(id\)\)/);
  assert.match(recordings, /shell\.trashItem\(videoPath\(id\)\)/);
  assert.match(recordings, /shell\.trashItem\(jsonPath\(id\)\)/);

  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-layout-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const revealed = [];
  const trashed = [];
  const store = createRecordings(dir, {
    showItemInFolder(file) {
      revealed.push(file);
    },
    async trashItem(file) {
      trashed.push(file);
      await rm(file);
    },
  });
  const id = await store.begin();
  await store.write(Uint8Array.from([1, 2, 3, 4]).buffer);
  const data = {
    id,
    turns: [{ q: "准备好聊聊了吗？", a: "好。", at: 0, heard: 1, onset: 2, end: 3, frames: [[0]] }],
    duration: 3,
    ai: false,
  };
  await store.finish(data);
  store.reveal(id);
  store.reveal("../" + id);
  assert.deepEqual(revealed, [store.videoPath(id)]);
  await store.remove(id);
  assert.deepEqual(trashed, [store.videoPath(id), store.videoPath(id).replace(/\.webm$/, ".json")]);
  await writeFile(store.videoPath(id), "x");
  assert.deepEqual(await store.history(), []);
});
