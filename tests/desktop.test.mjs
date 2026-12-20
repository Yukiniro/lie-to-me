import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { resolveInterviewTarget, interviewOrigin } = require("../desktop/protocol.cjs");
const {
  createRecordings,
  isRecordingId,
  videoFileName,
  jsonFileName,
} = require("../desktop/recordings.cjs");
const {
  INTERVIEW_METHODS,
  INTERVIEW_END_CHANNEL,
  INTERVIEW_END_EVENT,
} = require("../desktop/interview-contract.cjs");

const root = "/app/dist/client";

test("interview protocol serves local assets and recording clips only", () => {
  assert.equal(interviewOrigin, "interview://local/");
  assert.deepEqual(resolveInterviewTarget("interview://local/", root), {
    allowed: true,
    kind: "asset",
    file: join(root, "index.html"),
  });
  assert.deepEqual(resolveInterviewTarget("interview://local/index.html", root), {
    allowed: true,
    kind: "asset",
    file: join(root, "index.html"),
  });
  assert.deepEqual(
    resolveInterviewTarget("interview://local/recordings/1234567890123.webm", root),
    {
      allowed: true,
      kind: "recording",
      id: "1234567890123",
    },
  );
});

test("interview protocol rejects foreign hosts and path traversal", () => {
  assert.deepEqual(resolveInterviewTarget("interview://evil/index.html", root), { allowed: false });
  assert.deepEqual(resolveInterviewTarget("interview://LOCAL/index.html", root), {
    allowed: false,
  });
  assert.deepEqual(resolveInterviewTarget("interview://local/%2e%2e%2fsecret.txt", root), {
    allowed: false,
  });
  assert.deepEqual(resolveInterviewTarget("interview://local/..%2f..%2fetc/passwd", root), {
    allowed: false,
  });
  assert.deepEqual(resolveInterviewTarget("interview://local/recordings/123.webm", root), {
    allowed: true,
    kind: "asset",
    file: join(root, "recordings/123.webm"),
  });
  assert.deepEqual(
    resolveInterviewTarget("interview://local/recordings/%2e%2e%2f%2e%2e%2fsecret.webm", root),
    { allowed: false },
  );
});

test("recording ids must be 13 digits and map to paired storage files", async (t) => {
  assert.equal(isRecordingId("1234567890123"), true);
  assert.equal(isRecordingId("123"), false);
  assert.equal(isRecordingId("../1234567890123"), false);
  assert.equal(isRecordingId("1234567890123.json"), false);
  assert.equal(videoFileName("1234567890123"), "1234567890123.webm");
  assert.equal(jsonFileName("1234567890123"), "1234567890123.json");

  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-desktop-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createRecordings(dir, {
    showItemInFolder() {},
    async trashItem() {},
  });
  assert.equal(store.videoPath("1234567890123"), join(dir, "1234567890123.webm"));
  assert.equal(store.jsonPath("1234567890123"), join(dir, "1234567890123.json"));

  const id = await store.begin();
  assert.match(id, /^\d{13}$/);
  await store.write(Uint8Array.from([1, 2, 3, 4]).buffer);
  await store.finish({
    id,
    turns: [{ at: 0, q: "q", a: "a", frames: [], source: "local" }],
    duration: 1,
  });
  await assert.rejects(store.remove("not-an-id"), /无效记录/);
  await assert.rejects(store.summary("../" + id, "x"), /无效记录/);
  store.reveal("bad");
  await store.summary(id, "复盘摘要");
  const saved = JSON.parse(await readFile(store.jsonPath(id), "utf8"));
  assert.equal(saved.summary, "复盘摘要");
  await writeFile(join(dir, "notes.json"), "{}");
  assert.equal((await store.history()).length, 1);
});

test("shared interview contract lists IPC methods and the end event", () => {
  assert.deepEqual(INTERVIEW_METHODS, [
    "cancel",
    "prepare",
    "ready",
    "speak",
    "samples",
    "flush",
    "disconnect",
    "ask",
    "begin",
    "write",
    "finish",
    "history",
    "reveal",
    "remove",
    "summary",
  ]);
  assert.equal(INTERVIEW_METHODS.length, 15);
  assert.equal(INTERVIEW_END_CHANNEL, "end");
  assert.equal(INTERVIEW_END_EVENT, "end-interview");
});

test("compiled desktop main process keeps the Electron security boundary", async () => {
  const main = await readFile(new URL("../desktop/main.cjs", import.meta.url), "utf8");
  const bridge = await readFile(new URL("../desktop/bridge.cjs", import.meta.url), "utf8");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const codex = await readFile(new URL("../desktop/codex.cjs", import.meta.url), "utf8");
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /preload:.*bridge\.cjs/);
  assert.match(main, /type === ["']media["']/);
  assert.match(bridge, /require\("electron"\)/);
  assert.doesNotMatch(bridge, /interview-contract/);
  for (const method of INTERVIEW_METHODS) assert.match(bridge, new RegExp(`["']${method}["']`));
  assert.match(bridge, /end-interview/);
  assert.match(bridge, /exposeInMainWorld\("interview"/);
  assert.match(html, /default-src 'self'; script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(codex, /web_search="disabled"/);
  assert.match(codex, /features\.shell_tool=false/);
  assert.match(codex, /mcp_servers=\{\}/);
  assert.match(codex, /sandbox: "read-only"/);
  assert.match(codex, /code: -32601, message: "Denied"/);
});
