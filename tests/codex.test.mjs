import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { brief } from "../src/turn.ts";

const require = createRequire(import.meta.url);
const { executable, candidates, connect, available } = require("../desktop/codex.cjs");

const turn = {
  q: "最近哪件小事让你印象很深？",
  a: "朋友送了我一份礼物。",
  at: 0,
  heard: 100,
  onset: 200,
  end: 400,
  frames: [
    [0, 0.2, 0, 0.3, 0],
    [200, 0.4, 0, 0.8, 0.1],
    [400, 1, 1, 1, 1],
  ],
};

function present(files) {
  const set = new Set(files);
  return (file) => set.has(file);
}

function fakeServerSource() {
  return `#!/usr/bin/env node
const fs = require("node:fs");
const readline = require("node:readline");
const log = process.env.CODEX_FAKE_LOG;
const mode = process.env.CODEX_FAKE_MODE || "ok";
function write(obj) {
  process.stdout.write(JSON.stringify(obj) + "\\n");
}
function note(obj) {
  if (log) fs.appendFileSync(log, JSON.stringify(obj) + "\\n");
}
note({ argv: process.argv.slice(2), shell: process.env.SHELL || "" });
const rl = readline.createInterface({ input: process.stdin });
const threadId = "thr_test";
let denied = false;
rl.on("line", (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  note({ recv: msg });
  if (msg.id === 99 && msg.error) {
    denied = msg.error.code === -32601 && msg.error.message === "Denied";
    note({ denied: msg });
    return;
  }
  if (msg.method === "initialize") {
    write({ id: msg.id, result: { userAgent: "fake-codex" } });
    if (mode === "deny") {
      write({
        id: 99,
        method: "item/commandExecution/requestApproval",
        params: { threadId },
      });
    }
    return;
  }
  if (msg.method === "initialized") return;
  if (msg.method === "thread/start") {
    write({ id: msg.id, result: { thread: { id: threadId, ephemeral: true } } });
    return;
  }
  if (msg.method === "turn/start") {
    if (mode === "timeout") return;
    if (mode === "deny" && !denied) {
      write({
        method: "turn/completed",
        params: { threadId, turn: { status: "failed", error: { message: "未拒绝服务端请求" } } },
      });
      return;
    }
    write({ id: msg.id, result: { turn: { id: "turn_1" } } });
    const key = msg.params.outputSchema.required[0];
    const text =
      mode === "malformed"
        ? "not-json"
        : JSON.stringify(key === "summary" ? { summary: "第一轮可再澄清细节。" } : { question: "当时你最先注意到什么？" });
    write({
      method: "item/completed",
      params: { threadId, item: { type: "agentMessage", text } },
    });
    write({ method: "turn/completed", params: { threadId, turn: { status: "completed" } } });
  }
});
`;
}

async function withFake(t, mode = "ok") {
  const dir = await mkdtemp(path.join(tmpdir(), "lie-to-me-codex-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "codex-fake");
  const log = path.join(dir, "rpc.jsonl");
  await writeFile(bin, fakeServerSource());
  await chmod(bin, 0o755);
  await writeFile(log, "");
  const previous = {
    CODEX_FAKE_LOG: process.env.CODEX_FAKE_LOG,
    CODEX_FAKE_MODE: process.env.CODEX_FAKE_MODE,
  };
  process.env.CODEX_FAKE_LOG = log;
  process.env.CODEX_FAKE_MODE = mode;
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return { dir, bin, log };
}

async function readLog(file) {
  const text = await readFile(file, "utf8");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("Windows 布局能从 npm 全局目录发现原生 codex.exe", () => {
  const home = "C:\\Users\\me";
  const npm = "C:\\Users\\me\\AppData\\Roaming\\npm";
  const native = path.win32.join(
    npm,
    "node_modules",
    "@openai",
    "codex",
    "node_modules",
    "@openai",
    "codex-win32-x64",
    "vendor",
    "x86_64-pc-windows-msvc",
    "bin",
    "codex.exe",
  );
  const ctx = {
    platform: "win32",
    arch: "x64",
    home,
    env: {
      PATH: "C:\\Windows\\System32;" + npm,
      APPDATA: "C:\\Users\\me\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
    },
    exists: present([native, path.win32.join(npm, "codex.exe")]),
    list: () => [],
  };
  assert.equal(executable(ctx), native);
  assert.equal(available(ctx), true);
  assert.ok(candidates(ctx).includes(path.win32.join(npm, "codex.exe")));
});

test("macOS 布局能在 GUI 精简 PATH 下发现 Homebrew 与 darwin 原生包", () => {
  const home = "/Users/me";
  const brew = "/opt/homebrew/bin/codex";
  const native = path.posix.join(
    "/opt/homebrew/lib/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex",
  );
  const ctx = {
    platform: "darwin",
    arch: "arm64",
    home,
    env: { PATH: "/usr/bin:/bin" },
    exists: present([native, brew, "/usr/local/bin/codex", home + "/.npm-global/bin/codex"]),
    list: () => [],
  };
  assert.equal(executable(ctx), native);
  const search = candidates(ctx);
  assert.ok(search.includes("/opt/homebrew/bin/codex"));
  assert.ok(search.includes("/usr/local/bin/codex"));
  assert.ok(search.includes("/Users/me/.npm-global/bin/codex"));
});

test("Linux 布局能从 PATH、npm-global 与 linux-x64 原生包发现 codex", () => {
  const home = "/home/me";
  const pathBin = "/usr/local/bin/codex";
  const native = path.posix.join(
    home,
    ".npm-global/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex",
  );
  const gui = {
    platform: "linux",
    arch: "x64",
    home,
    env: { PATH: "/usr/bin" },
    exists: present([native, pathBin, home + "/.npm-global/bin/codex"]),
    list: () => [],
  };
  assert.equal(executable(gui), native);
  const search = candidates(gui);
  assert.ok(search.includes("/usr/local/bin/codex"));
  assert.ok(search.includes("/usr/bin/codex"));
  assert.ok(search.includes("/home/me/.npm-global/bin/codex"));

  const pathOnly = {
    ...gui,
    env: { PATH: "/usr/local/bin:/usr/bin" },
    exists: present([pathBin]),
  };
  assert.equal(executable(pathOnly), pathBin);
});

test("缺失二进制时 executable 为空，connect 直接失败", () => {
  const ctx = {
    platform: "linux",
    arch: "x64",
    home: "/home/missing",
    env: { PATH: "/missing/bin" },
    exists: () => false,
    list: () => [],
  };
  assert.equal(executable(ctx), undefined);
  assert.equal(available(ctx), false);
  assert.throws(() => connect("/tmp", ""), /未找到 Codex/);
  assert.throws(() => connect("/tmp", "codex"), /未找到 Codex/);
});

test("JSON-RPC 握手后可解析追问与复盘，并拒绝服务端请求", async (t) => {
  const fake = await withFake(t, "deny");
  const client = connect(fake.dir, fake.bin);
  t.after(() => client.close());
  const follow = await client.ask([brief(turn)], false, 4000);
  assert.equal(follow.question, "当时你最先注意到什么？");
  const review = await client.ask([brief(turn)], true, 4000);
  assert.equal(review.summary, "第一轮可再澄清细节。");

  const events = await readLog(fake.log);
  const argv = events.find((event) => event.argv)?.argv;
  assert.deepEqual(argv.slice(0, 3), ["app-server", "--listen", "stdio://"]);
  assert.ok(argv.includes('web_search="disabled"'));
  assert.ok(argv.includes("features.shell_tool=false"));
  assert.ok(argv.includes("mcp_servers={}"));

  const received = events.filter((event) => event.recv).map((event) => event.recv);
  const initialize = received.find((msg) => msg.method === "initialize");
  const started = received.find((msg) => msg.method === "thread/start");
  const denied = events.find((event) => event.denied)?.denied;
  assert.equal(initialize.params.clientInfo.name, "lie_to_me");
  assert.equal(started.params.ephemeral, true);
  assert.equal(started.params.approvalPolicy, "never");
  assert.equal(started.params.sandbox, "read-only");
  assert.equal(denied.error.code, -32601);
  assert.equal(denied.error.message, "Denied");
});

test("畸形响应与超时会失败，便于上层回退本机题库", async (t) => {
  const malformed = await withFake(t, "malformed");
  const bad = connect(malformed.dir, malformed.bin);
  t.after(() => bad.close());
  await assert.rejects(bad.ask([brief(turn)], false, 4000), /返回格式异常/);

  const hanging = await withFake(t, "timeout");
  const slow = connect(hanging.dir, hanging.bin);
  t.after(() => slow.close());
  await assert.rejects(slow.ask([brief(turn)], false, 400), /Codex 超时/);
});

test("发给 Codex 的载荷只含问答与三阶段动作摘要", async (t) => {
  const fake = await withFake(t, "ok");
  const client = connect(fake.dir, fake.bin);
  t.after(() => client.close());
  const payload = brief(turn);
  assert.deepEqual(Object.keys(payload).sort(), ["a", "q", "峰值", "阶段动作系数均值"].sort());
  await client.ask([payload], false, 4000);

  const events = await readLog(fake.log);
  const turnStart = events.map((event) => event.recv).find((msg) => msg?.method === "turn/start");
  const text = turnStart.params.input[0].text;
  assert.match(text, /朋友送了我一份礼物/);
  assert.match(text, /阶段动作系数均值/);
  assert.match(text, /峰值/);
  assert.doesNotMatch(text, /"frames"/);
  assert.doesNotMatch(text, /webm|audio|microphone|raw/i);
  assert.doesNotMatch(JSON.stringify(turnStart), /\[0,0\.2,0,0\.3,0\]/);

  const interview = await readFile(new URL("../src/interview.ts", import.meta.url), "utf8");
  const review = await readFile(new URL("../src/Review.tsx", import.meta.url), "utf8");
  const main = await readFile(new URL("../desktop/main.ts", import.meta.url), "utf8");
  const session = await readFile(new URL("../src/Session.tsx", import.meta.url), "utf8");
  const source = await readFile(new URL("../desktop/codex.ts", import.meta.url), "utf8");
  assert.match(interview, /api\.ask\(\[brief\(turn\)\], false\)/);
  assert.match(review, /api\.ask\(data\.turns\.slice\(-24\)\.map\(brief\), true\)/);
  assert.match(main, /review \? 60000 : 20000/);
  assert.match(main, /result\.length > 38/);
  assert.match(session, /未找到 Codex，当前使用本机题库。/);
  assert.match(source, /shell: false/);
  assert.match(source, /sandbox: "read-only"/);
  assert.match(source, /code: -32601, message: "Denied"/);
});
