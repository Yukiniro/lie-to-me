import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Vad, OfflineRecognizer } from "sherpa-onnx-node";
import type { ReadinessIssue, ReadinessResult, SampleResult } from "../shared/interview";

export const SPEAK_CHAR_LIMIT = 120;
export const LFS_POINTER_PREFIX = "version https://git-lfs.github.com/spec/v1";
export const MIN_ASR_MODEL_BYTES = 1_000_000;
export const ASR_MODEL_FILE = "model.int8.onnx";

const DARWIN_VOICE_PREFERENCE = ["Tingting", "Sinji", "Meijia", "Ting-Ting", "Sin-Ji"];
const LINUX_VOICE_PREFERENCE = ["cmn", "zh"];

export type SpeechPlatform = "win32" | "darwin" | "linux";

export interface RunOptions {
  timeout?: number;
  maxBuffer?: number;
  encoding?: "buffer" | "utf8";
}

export type CommandRunner = (
  file: string,
  args: readonly string[],
  options?: RunOptions,
) => Promise<{ stdout: string | Buffer }>;

export interface SpeechDeps {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  modelsRoot: string;
  run: CommandRunner;
  tmpdir: string;
}

export interface VoiceEngine {
  finish(): Promise<string>;
  input(samples: Float32Array): Promise<SampleResult>;
}

export interface TtsAdapter {
  platform: SpeechPlatform;
  probe(deps: SpeechDeps): Promise<void>;
  speak(text: string, deps: SpeechDeps): Promise<Buffer>;
}

const modelFile = (file: string, root = defaultModelsRoot()) => path.join(root, file);

export function defaultModelsRoot() {
  return path.join(__dirname, "..", "models");
}

export function clipPrompt(text: string) {
  return text.slice(0, SPEAK_CHAR_LIMIT);
}

export function defaultSpeechDeps(): SpeechDeps {
  return {
    platform: process.platform,
    env: process.env,
    modelsRoot: defaultModelsRoot(),
    run: runCommand,
    tmpdir: os.tmpdir(),
  };
}

export const runCommand: CommandRunner = (file, args, options = {}) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        timeout: options.timeout ?? 15000,
        maxBuffer: options.maxBuffer ?? 8_000_000,
        windowsHide: true,
        encoding: options.encoding === "buffer" ? "buffer" : "utf8",
      },
      (error, stdout) => {
        if (error) reject(error);
        else resolve({ stdout });
      },
    );
  });

function asText(stdout: string | Buffer) {
  return Buffer.isBuffer(stdout) ? stdout.toString("utf8") : stdout;
}

function asBytes(stdout: string | Buffer) {
  return Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
}

export function isWav(bytes: Buffer) {
  return (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WAVE"
  );
}

export function repairWavSizes(bytes: Buffer) {
  if (!isWav(bytes)) throw Error("语音合成未返回可混音的 WAV 音频");
  const wav = Buffer.from(bytes);
  wav.writeUInt32LE(wav.length - 8, 4);
  const dataAt = wav.indexOf(Buffer.from("data"));
  if (dataAt >= 12 && dataAt + 8 <= wav.length) {
    wav.writeUInt32LE(wav.length - (dataAt + 8), dataAt + 4);
  }
  return wav;
}

export function voiceUnavailableMessage(platform: NodeJS.Platform) {
  if (platform === "win32") {
    return "系统中文语音不可用。请在 Windows 设置中安装中文（简体，zh-CN）语音包后重试。";
  }
  if (platform === "darwin") {
    return "系统中文语音不可用。请打开「系统设置 → 辅助功能 → 朗读内容」，下载并启用中文语音（如婷婷、善怡或美佳）后重试。";
  }
  if (platform === "linux") {
    return "系统中文语音不可用。请安装 espeak-ng 后重试，例如：sudo apt install espeak-ng";
  }
  return "系统中文语音不可用。当前系统暂不支持原生中文语音播报。";
}

export function modelUnavailableMessage(reason: "missing" | "lfs" | "incomplete") {
  if (reason === "lfs") {
    return "本地语音识别模型不可用。models/model.int8.onnx 仍是 Git LFS 指针，请在项目根目录执行 git lfs pull 后重试。";
  }
  if (reason === "incomplete") {
    return "本地语音识别模型不可用。models/model.int8.onnx 不完整，请在项目根目录执行 git lfs pull 后重试。";
  }
  return "本地语音识别模型不可用。未找到 models/model.int8.onnx，请执行 git lfs pull 获取完整模型后重试。";
}

export function isLfsPointer(head: string | Buffer) {
  const text = Buffer.isBuffer(head) ? head.toString("utf8") : head;
  return text.startsWith(LFS_POINTER_PREFIX) || text.includes("git-lfs.github.com/spec/v1");
}

export async function inspectAsrModel(modelsRoot = defaultModelsRoot()) {
  const file = path.join(modelsRoot, ASR_MODEL_FILE);
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) return { ok: false as const, reason: "missing" as const };
    const handle = await fs.open(file, "r");
    try {
      const head = Buffer.alloc(Math.min(200, Math.max(stat.size, 1)));
      await handle.read(head, 0, head.length, 0);
      if (isLfsPointer(head)) return { ok: false as const, reason: "lfs" as const };
    } finally {
      await handle.close();
    }
    if (stat.size < MIN_ASR_MODEL_BYTES)
      return { ok: false as const, reason: "incomplete" as const };
    return { ok: true as const };
  } catch {
    return { ok: false as const, reason: "missing" as const };
  }
}

function windowsPowerShell(env: NodeJS.ProcessEnv) {
  const root = env.SystemRoot;
  if (!root) throw Error(voiceUnavailableMessage("win32"));
  return path.join(root, "System32/WindowsPowerShell/v1.0/powershell.exe");
}

function encodePowerShell(script: string) {
  return Buffer.from(script, "utf16le").toString("base64");
}

async function runWindowsSpeech(script: string, deps: SpeechDeps) {
  const { stdout } = await deps.run(
    windowsPowerShell(deps.env),
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShell(script)],
    { timeout: 12000, maxBuffer: 5_000_000 },
  );
  return asText(stdout);
}

const windowsAdapter: TtsAdapter = {
  platform: "win32",
  async probe(deps) {
    const output = await runWindowsSpeech(
      [
        "$ErrorActionPreference='Stop'",
        "Add-Type -AssemblyName System.Speech",
        "$v=New-Object System.Speech.Synthesis.SpeechSynthesizer",
        "$lang=$v.GetInstalledVoices() | Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'zh-CN'} | Select-Object -First 1",
        "if (!$lang) {throw 'Chinese voice unavailable'}",
        "$v.Dispose()",
        "[Console]::Write('ok')",
      ].join(";"),
      deps,
    );
    if (!output.includes("ok")) throw Error(voiceUnavailableMessage("win32"));
  },
  async speak(text, deps) {
    const data = Buffer.from(text).toString("base64");
    const stdout = await runWindowsSpeech(
      [
        "$ErrorActionPreference='Stop'",
        "Add-Type -AssemblyName System.Speech",
        "$v=New-Object System.Speech.Synthesis.SpeechSynthesizer",
        "$lang=$v.GetInstalledVoices() | Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'zh-CN'} | Select-Object -First 1",
        "if (!$lang) {throw 'Chinese voice unavailable'}",
        "$v.SelectVoice($lang.VoiceInfo.Name)",
        "$m=New-Object IO.MemoryStream",
        "$v.SetOutputToWaveStream($m)",
        "$v.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + data + "')))",
        "$v.Dispose()",
        "[Console]::Write([Convert]::ToBase64String($m.ToArray()))",
      ].join(";"),
      deps,
    );
    return Buffer.from(stdout, "base64");
  },
};

export function parseDarwinVoices(listing: string) {
  const voices: { name: string; locale: string }[] = [];
  for (const line of listing.split(/\r?\n/)) {
    const match = /^(.+?)\s+([A-Za-z]{2}(?:[_-][A-Za-z0-9]+)?)\s+#/.exec(line);
    if (match) voices.push({ name: match[1].trim(), locale: match[2] });
  }
  return voices;
}

export function pickDarwinVoice(listing: string) {
  const voices = parseDarwinVoices(listing);
  for (const name of DARWIN_VOICE_PREFERENCE) {
    const found = voices.find((item) => item.name === name);
    if (found) return found.name;
  }
  return voices.find((item) => item.locale.toLowerCase().startsWith("zh"))?.name ?? null;
}

async function resolveDarwinVoice(deps: SpeechDeps) {
  try {
    const { stdout } = await deps.run("say", ["-v", "?"], { timeout: 8000 });
    const voiceName = pickDarwinVoice(asText(stdout));
    if (!voiceName) throw Error(voiceUnavailableMessage("darwin"));
    return voiceName;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("系统中文语音不可用")) throw error;
    throw Error(voiceUnavailableMessage("darwin"));
  }
}

async function readWavFile(file: string) {
  const bytes = await fs.readFile(file);
  if (!isWav(bytes)) throw Error("not-wav");
  return repairWavSizes(bytes);
}

const darwinAdapter: TtsAdapter = {
  platform: "darwin",
  async probe(deps) {
    await resolveDarwinVoice(deps);
  },
  async speak(text, deps) {
    const voiceName = await resolveDarwinVoice(deps);
    const dir = await fs.mkdtemp(path.join(deps.tmpdir, "lie-to-me-say-"));
    const wav = path.join(dir, "prompt.wav");
    const aiff = path.join(dir, "prompt.aiff");
    try {
      try {
        await deps.run(
          "say",
          ["-v", voiceName, "--data-format=LEI16@22050", "-o", wav, "--", text],
          {
            timeout: 15000,
          },
        );
        return await readWavFile(wav);
      } catch {
        await deps.run("say", ["-v", voiceName, "-o", aiff, "--", text], { timeout: 15000 });
        await deps.run("afconvert", ["-f", "WAVE", "-d", "LEI16@22050", aiff, wav], {
          timeout: 15000,
        });
        return await readWavFile(wav);
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("系统中文语音不可用")) throw error;
      throw Error(voiceUnavailableMessage("darwin"));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
};

export function pickLinuxVoice(listing: string) {
  const lines = listing.split(/\r?\n/).map((line) => line.trim().toLowerCase());
  for (const voiceName of LINUX_VOICE_PREFERENCE) {
    if (lines.some((line) => new RegExp(`(?:^|\\s)${voiceName}(?:\\s|$)`).test(line)))
      return voiceName;
  }
  return null;
}

async function resolveLinuxVoice(deps: SpeechDeps) {
  try {
    const { stdout } = await deps.run("espeak-ng", ["--voices"], { timeout: 8000 });
    const voiceName = pickLinuxVoice(asText(stdout));
    if (!voiceName) throw Error(voiceUnavailableMessage("linux"));
    return voiceName;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("系统中文语音不可用")) throw error;
    throw Error(voiceUnavailableMessage("linux"));
  }
}

const linuxAdapter: TtsAdapter = {
  platform: "linux",
  async probe(deps) {
    await resolveLinuxVoice(deps);
  },
  async speak(text, deps) {
    const voiceName = await resolveLinuxVoice(deps);
    try {
      const { stdout } = await deps.run("espeak-ng", ["-v", voiceName, "--stdout", "--", text], {
        timeout: 12000,
        maxBuffer: 8_000_000,
        encoding: "buffer",
      });
      return repairWavSizes(asBytes(stdout));
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("系统中文语音不可用")) throw error;
      throw Error(voiceUnavailableMessage("linux"));
    }
  },
};

export const ttsAdapters: Record<SpeechPlatform, TtsAdapter> = {
  win32: windowsAdapter,
  darwin: darwinAdapter,
  linux: linuxAdapter,
};

export function adapterFor(platform: NodeJS.Platform) {
  if (platform === "win32" || platform === "darwin" || platform === "linux") {
    return ttsAdapters[platform];
  }
  return null;
}

async function probeVoice(deps: SpeechDeps) {
  const adapter = adapterFor(deps.platform);
  if (!adapter) throw Error(voiceUnavailableMessage(deps.platform));
  try {
    await adapter.probe(deps);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("系统中文语音不可用")) throw error;
    throw Error(voiceUnavailableMessage(deps.platform));
  }
}

export async function inspectReadiness(
  deps: SpeechDeps = defaultSpeechDeps(),
): Promise<ReadinessResult> {
  const issues: ReadinessIssue[] = [];
  try {
    await probeVoice(deps);
  } catch (error) {
    issues.push({
      kind: "voice",
      message: error instanceof Error ? error.message : voiceUnavailableMessage(deps.platform),
    });
  }
  const model = await inspectAsrModel(deps.modelsRoot);
  if (!model.ok) issues.push({ kind: "model", message: modelUnavailableMessage(model.reason) });
  return { ok: issues.length === 0, issues };
}

export async function say(text: string, deps: SpeechDeps = defaultSpeechDeps()) {
  const adapter = adapterFor(deps.platform);
  if (!adapter) throw Error(voiceUnavailableMessage(deps.platform));
  try {
    const wav = repairWavSizes(await adapter.speak(clipPrompt(text), deps));
    return wav;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("系统中文语音不可用")) throw error;
    if (error instanceof Error && error.message.startsWith("语音合成未返回")) throw error;
    throw Error(voiceUnavailableMessage(deps.platform));
  }
}

export async function voice(): Promise<VoiceEngine> {
  const model = await inspectAsrModel();
  if (!model.ok) throw Error(modelUnavailableMessage(model.reason));
  const vad = new Vad(
    {
      sileroVad: {
        model: modelFile("vad.onnx"),
        threshold: 0.48,
        minSilenceDuration: 1.65,
        minSpeechDuration: 0.22,
        windowSize: 512,
        maxSpeechDuration: 23,
      },
      sampleRate: 16000,
      numThreads: 1,
      provider: "cpu",
    },
    60,
  );
  const decoder = await OfflineRecognizer.createAsync({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: {
        model: modelFile("model.int8.onnx"),
        language: "zh",
        useInverseTextNormalization: 1,
      },
      tokens: modelFile("tokens.txt"),
      numThreads: 3,
      provider: "cpu",
    },
  });
  let pending: Promise<string>[] = [],
    speaking = false;
  function decode() {
    const samples = vad.front(false).samples;
    vad.pop();
    const stream = decoder.createStream();
    stream.acceptWaveform({ samples, sampleRate: 16000 });
    pending.push(
      decoder.decodeAsync(stream).then(
        (r) => r.text.replace(/<\|.*?\|>/g, "").trim(),
        () => "",
      ),
    );
    return samples.length;
  }
  async function finish() {
    vad.flush();
    while (!vad.isEmpty()) decode();
    const parts = pending;
    pending = [];
    speaking = false;
    vad.reset();
    return (await Promise.all(parts)).join("");
  }
  return {
    finish,
    async input(samples: Float32Array) {
      vad.acceptWaveform(samples);
      const onset = vad.isDetected() && !speaking;
      if (onset) speaking = true;
      if (vad.isEmpty()) return { onset };
      const length = decode();
      if (length >= 22.9 * 16000) return { onset };
      return { onset, answer: await finish() };
    },
  };
}
