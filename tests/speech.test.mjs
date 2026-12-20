import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const speech = require("../desktop/speech.cjs");

const {
  SPEAK_CHAR_LIMIT,
  adapterFor,
  clipPrompt,
  inspectAsrModel,
  inspectReadiness,
  isLfsPointer,
  modelUnavailableMessage,
  parseDarwinVoices,
  pickDarwinVoice,
  pickLinuxVoice,
  repairWavSizes,
  say,
  ttsAdapters,
  voiceUnavailableMessage,
} = speech;

function pcmWav({ samples = 8, sampleRate = 22050, brokenSizes = false } = {}) {
  const dataSize = samples * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(brokenSizes ? 0x7fffff24 : 36 + dataSize, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(brokenSizes ? 0x7fffff00 : dataSize, 40);
  return wav;
}

function decodePowerShell(args) {
  const encoded = args[args.indexOf("-EncodedCommand") + 1];
  return Buffer.from(encoded, "base64").toString("utf16le");
}

function deps(overrides = {}) {
  return {
    platform: "linux",
    env: {},
    modelsRoot: "/missing-models",
    tmpdir: tmpdir(),
    run: async () => {
      throw Error("unexpected command");
    },
    ...overrides,
  };
}

test("platform adapter table dispatches Windows, macOS and Linux", () => {
  assert.equal(adapterFor("win32"), ttsAdapters.win32);
  assert.equal(adapterFor("darwin"), ttsAdapters.darwin);
  assert.equal(adapterFor("linux"), ttsAdapters.linux);
  assert.equal(adapterFor("aix"), null);
  assert.equal(ttsAdapters.win32.platform, "win32");
  assert.equal(ttsAdapters.darwin.platform, "darwin");
  assert.equal(ttsAdapters.linux.platform, "linux");
});

test("prompt text is truncated to 120 characters before synthesis", async () => {
  const long = "问".repeat(SPEAK_CHAR_LIMIT + 18);
  assert.equal(clipPrompt(long).length, 120);
  assert.equal(clipPrompt("短句"), "短句");

  let spoken = "";
  const wav = pcmWav();
  await say(
    long,
    deps({
      platform: "linux",
      run: async (file, args) => {
        if (file === "espeak-ng" && args[0] === "--voices") {
          return { stdout: " 5  cmn  --/M  Chinese sit/cmn (zh 5)\n" };
        }
        spoken = args.at(-1);
        return { stdout: wav };
      },
    }),
  );
  assert.equal(spoken.length, 120);
  assert.equal(spoken, "问".repeat(120));
});

test("Windows adapter keeps System.Speech zh-CN synthesis and base64 WAV output", async () => {
  const wav = pcmWav();
  const calls = [];
  const bytes = await say(
    "最近哪件小事让你印象很深？",
    deps({
      platform: "win32",
      env: { SystemRoot: "C:\\\\Windows" },
      run: async (file, args) => {
        calls.push({ file, args });
        const script = decodePowerShell(args);
        assert.match(file, /powershell\.exe$/);
        assert.match(script, /System\.Speech/);
        assert.match(script, /zh-CN/);
        assert.match(script, /SetOutputToWaveStream/);
        const payload = /FromBase64String\('([^']+)'\)/.exec(script)?.[1];
        assert.equal(Buffer.from(payload, "base64").toString("utf8"), "最近哪件小事让你印象很深？");
        return { stdout: wav.toString("base64") };
      },
    }),
  );
  assert.equal(calls.length, 1);
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
});

test("macOS adapter selects Tingting and writes mixable WAV bytes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-darwin-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const listing = [
    "Alex                en_US    # Most people recognize me by my voice.",
    "Tingting            zh_CN    # Tingting",
    "Sinji               zh_HK    # Sinji",
    "Meijia              zh_TW    # Meijia",
  ].join("\n");
  assert.equal(pickDarwinVoice(listing), "Tingting");
  assert.deepEqual(
    parseDarwinVoices(listing).map((voice) => voice.name),
    ["Alex", "Tingting", "Sinji", "Meijia"],
  );

  const wav = pcmWav();
  const bytes = await say(
    "准备好聊聊了吗？",
    deps({
      platform: "darwin",
      tmpdir: dir,
      run: async (file, args) => {
        if (file === "say" && args[0] === "-v" && args[1] === "?") return { stdout: listing };
        assert.equal(file, "say");
        assert.equal(args[1], "Tingting");
        assert.ok(args.includes("--data-format=LEI16@22050"));
        const out = args[args.indexOf("-o") + 1];
        await writeFile(out, wav);
        return { stdout: "" };
      },
    }),
  );
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.readUInt32LE(24), 22050);
});

test("Linux adapter prefers cmn and repairs espeak-ng stdout WAV sizes", async () => {
  const listing = [
    "Pty Language Age/Gender VoiceName File Other Languages",
    " 5  cmn      --/M      Chinese sit/cmn (zh-cmn 5)(zh 5)",
    " 5  yue      --/M      Chinese sit/yue (zh-yue 5)",
  ].join("\n");
  assert.equal(pickLinuxVoice(listing), "cmn");
  const broken = pcmWav({ brokenSizes: true, samples: 16 });
  const repaired = repairWavSizes(broken);
  assert.equal(repaired.readUInt32LE(4), repaired.length - 8);
  assert.equal(repaired.readUInt32LE(40), repaired.length - 44);

  const bytes = await say(
    "你好",
    deps({
      run: async (file, args) => {
        if (args[0] === "--voices") return { stdout: listing };
        assert.deepEqual(args.slice(0, 4), ["-v", "cmn", "--stdout", "--"]);
        return { stdout: broken };
      },
    }),
  );
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
});

test("LFS pointer, missing and incomplete ASR models are distinguished", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-model-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  assert.equal((await inspectAsrModel(dir)).reason, "missing");
  assert.match(modelUnavailableMessage("missing"), /git lfs pull/);

  const pointer = [
    "version https://git-lfs.github.com/spec/v1",
    "oid sha256:c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
    "size 239233841",
    "",
  ].join("\n");
  await writeFile(join(dir, "model.int8.onnx"), pointer);
  assert.equal(isLfsPointer(pointer), true);
  assert.equal((await inspectAsrModel(dir)).reason, "lfs");
  assert.match(modelUnavailableMessage("lfs"), /Git LFS 指针/);
  assert.match(modelUnavailableMessage("lfs"), /git lfs pull/);

  await writeFile(join(dir, "model.int8.onnx"), Buffer.alloc(2048, 1));
  assert.equal((await inspectAsrModel(dir)).reason, "incomplete");

  await writeFile(join(dir, "model.int8.onnx"), Buffer.alloc(1_000_000, 7));
  assert.equal((await inspectAsrModel(dir)).ok, true);
});

test("missing Chinese voice returns OS-specific actionable errors", async () => {
  assert.match(voiceUnavailableMessage("linux"), /espeak-ng/);
  assert.match(voiceUnavailableMessage("darwin"), /系统设置/);
  assert.match(voiceUnavailableMessage("win32"), /zh-CN/);

  await assert.rejects(
    say(
      "你好",
      deps({
        run: async () => {
          throw Object.assign(Error("spawn espeak-ng ENOENT"), { code: "ENOENT" });
        },
      }),
    ),
    /系统中文语音不可用。请安装 espeak-ng/,
  );

  await assert.rejects(
    say(
      "你好",
      deps({
        platform: "darwin",
        run: async () => ({ stdout: "Alex                en_US    # Alex\n" }),
      }),
    ),
    /系统中文语音不可用。请打开「系统设置/,
  );

  await assert.rejects(
    say(
      "你好",
      deps({
        platform: "win32",
        env: { SystemRoot: "C:\\\\Windows" },
        run: async () => {
          throw Error("Chinese voice unavailable");
        },
      }),
    ),
    /系统中文语音不可用。请在 Windows 设置中安装中文/,
  );
});

test("readiness reports voice and model issues separately", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-ready-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    join(dir, "model.int8.onnx"),
    "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 12\n",
  );

  const both = await inspectReadiness(
    deps({
      modelsRoot: dir,
      run: async () => {
        throw Object.assign(Error("spawn espeak-ng ENOENT"), { code: "ENOENT" });
      },
    }),
  );
  assert.equal(both.ok, false);
  assert.deepEqual(
    both.issues.map((issue) => issue.kind),
    ["voice", "model"],
  );
  assert.match(both.issues[0].message, /espeak-ng/);
  assert.match(both.issues[1].message, /Git LFS 指针/);

  await writeFile(join(dir, "model.int8.onnx"), Buffer.alloc(1_000_000, 3));
  const voiceOnly = await inspectReadiness(
    deps({
      modelsRoot: dir,
      run: async () => {
        throw Object.assign(Error("spawn espeak-ng ENOENT"), { code: "ENOENT" });
      },
    }),
  );
  assert.deepEqual(
    voiceOnly.issues.map((issue) => issue.kind),
    ["voice"],
  );

  const modelOnly = await inspectReadiness(
    deps({
      modelsRoot: dir,
      run: async () => ({ stdout: " 5  cmn --/M Chinese sit/cmn\n" }),
    }),
  );
  assert.equal(modelOnly.ok, true);
});

test("real Linux espeak-ng synthesizes a WAV header when available", async (t) => {
  const probe = spawnSync("espeak-ng", ["--version"], { encoding: "utf8" });
  if (probe.status !== 0) {
    t.skip("espeak-ng is not installed");
    return;
  }
  const wav = await say("最近哪件小事让你印象很深？");
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  const dataAt = wav.indexOf(Buffer.from("data"));
  assert.ok(dataAt >= 36);
  assert.equal(wav.readUInt32LE(dataAt + 4), wav.length - (dataAt + 8));
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 22050);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.ok(wav.length > 1000);
});

test("repository LFS pointer is detected from models/model.int8.onnx when still a stub", async () => {
  const file = new URL("../models/model.int8.onnx", import.meta.url);
  const bytes = await readFile(file);
  const inspected = await inspectAsrModel(new URL("../models", import.meta.url).pathname);
  if (bytes.length < 1000 && isLfsPointer(bytes)) {
    assert.equal(inspected.ok, false);
    assert.equal(inspected.reason, "lfs");
  } else {
    assert.equal(inspected.ok, true);
  }
});
