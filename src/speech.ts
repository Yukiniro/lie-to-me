import type { ReadinessIssue, ReadinessResult } from "./types";

export const SPEAK_CHAR_LIMIT = 120;
export const SPEECH_LANG = "zh-CN";

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
}

interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

export function clipPrompt(text: string) {
  return text.slice(0, SPEAK_CHAR_LIMIT);
}

export function recognitionConstructor(): SpeechRecognitionCtor | null {
  const host = globalThis as typeof globalThis & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

export function recognitionAvailable() {
  return Boolean(recognitionConstructor());
}

export function synthesisAvailable() {
  return typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
}

export function pickChineseVoice(voices: SpeechSynthesisVoice[]) {
  const ranked = voices.filter(
    (voice) => /^zh([-_]|$)/i.test(voice.lang) || /chinese|中文|普通话/i.test(voice.name),
  );
  return (
    ranked.find((voice) => /^zh-CN$/i.test(voice.lang)) ??
    ranked.find((voice) => /^zh[-_]CN/i.test(voice.lang)) ??
    ranked.find((voice) => /^zh/i.test(voice.lang)) ??
    ranked[0] ??
    null
  );
}

function loadVoices() {
  if (!synthesisAvailable()) return Promise.resolve([] as SpeechSynthesisVoice[]);
  const existing = speechSynthesis.getVoices();
  if (existing.length) return Promise.resolve(existing);
  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    const timer = setTimeout(() => resolve(speechSynthesis.getVoices()), 800);
    speechSynthesis.addEventListener(
      "voiceschanged",
      () => {
        clearTimeout(timer);
        resolve(speechSynthesis.getVoices());
      },
      { once: true },
    );
  });
}

export async function inspectReadiness(): Promise<ReadinessResult> {
  const issues: ReadinessIssue[] = [];
  if (!navigator.mediaDevices?.getUserMedia) {
    issues.push({ kind: "media", message: "当前浏览器无法访问摄像头或麦克风。" });
  }
  if (typeof indexedDB === "undefined") {
    issues.push({ kind: "storage", message: "当前浏览器无法使用本地存储保存访谈记录。" });
  }
  if (!synthesisAvailable()) {
    issues.push({
      kind: "voice",
      message: "当前浏览器不支持语音播报，将只显示问题文字。",
    });
  } else {
    const voices = await loadVoices();
    if (voices.length && !pickChineseVoice(voices)) {
      issues.push({
        kind: "voice",
        message: "未找到中文语音，将使用系统默认声音朗读问题。",
      });
    }
  }
  if (!recognitionAvailable()) {
    issues.push({
      kind: "recognition",
      message: "当前浏览器不支持中文语音识别，请用文字回答或点击下一题。建议使用 Chrome 或 Edge。",
    });
  }
  return {
    ok: issues.every((issue) => issue.kind === "voice" || issue.kind === "recognition"),
    issues,
  };
}

export async function speak(text: string) {
  const prompt = clipPrompt(text);
  if (!synthesisAvailable()) {
    await wait(Math.min(2400, 700 + prompt.length * 80));
    return;
  }
  const voices = await loadVoices();
  const voice = pickChineseVoice(voices);
  await new Promise<void>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(prompt);
    utterance.lang = SPEECH_LANG;
    if (voice) utterance.voice = voice;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    utterance.onend = done;
    utterance.onerror = done;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
    setTimeout(() => {
      if (!speechSynthesis.speaking && !speechSynthesis.pending) done();
    }, 700);
    setTimeout(done, Math.min(12000, 1800 + prompt.length * 180));
  });
}

export function stopSpeaking() {
  if (synthesisAvailable()) speechSynthesis.cancel();
}

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export interface ListenerHandlers {
  onSpeechStart?: () => void;
  onTranscript?: (text: string, final: boolean) => void;
  onAnswer?: (text: string) => void;
  onError?: (message: string) => void;
}

export function createListener(handlers: ListenerHandlers) {
  const Ctor = recognitionConstructor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = SPEECH_LANG;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  let active = false;
  let collected = "";
  let silence: ReturnType<typeof setTimeout> | undefined;
  let restart: ReturnType<typeof setTimeout> | undefined;

  const emitAnswer = () => {
    const text = collected.trim();
    collected = "";
    if (text) handlers.onAnswer?.(text);
  };

  recognition.onspeechstart = () => handlers.onSpeechStart?.();
  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const piece = result[0]?.transcript ?? "";
      if (result.isFinal) collected += piece;
      else interim += piece;
    }
    const visible = (collected + interim).trim();
    if (visible) handlers.onTranscript?.(visible, Boolean(collected.trim()) && !interim);
    clearTimeout(silence);
    if (collected.trim()) silence = setTimeout(emitAnswer, 1600);
  };
  recognition.onerror = (event) => {
    if (event.error === "no-speech" || event.error === "aborted") return;
    if (event.error === "not-allowed") handlers.onError?.("请允许使用麦克风进行语音识别");
  };
  recognition.onend = () => {
    if (!active) return;
    restart = setTimeout(() => {
      if (!active) return;
      try {
        recognition.start();
      } catch {
        /* already started */
      }
    }, 180);
  };

  return {
    start() {
      active = true;
      collected = "";
      try {
        recognition.start();
      } catch {
        /* already started */
      }
    },
    stop() {
      active = false;
      clearTimeout(silence);
      clearTimeout(restart);
      try {
        recognition.stop();
      } catch {
        /* already stopped */
      }
    },
    abort() {
      active = false;
      collected = "";
      clearTimeout(silence);
      clearTimeout(restart);
      try {
        recognition.abort();
      } catch {
        /* already stopped */
      }
    },
  };
}

export type SpeechListener = NonNullable<ReturnType<typeof createListener>>;
