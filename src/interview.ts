import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { getLandmarker, sampleFace } from "./face";
import { nextQuestion, openingQuestion } from "./questions";
import {
  createListener,
  recognitionAvailable,
  speak,
  stopSpeaking,
  type SpeechListener,
} from "./speech";
import * as store from "./storage";
import type { InterviewPhase, Recording, Turn, UiState } from "./types";

const recorderTypes = [
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9,opus",
  "video/webm",
  "video/mp4",
];

function pickMimeType() {
  return recorderTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export class Interview {
  video: HTMLVideoElement | null;
  notify: (patch: Partial<UiState>) => void;
  wave: (buffer: number[]) => void;
  done: (data: Recording) => void;
  turns: Turn[] = [];
  queue: Promise<void> = Promise.resolve();
  elapsed = 0;
  phase: InterviewPhase = "ready";
  closed = false;
  paused = false;
  buffer: number[] = [];
  stream: MediaStream | null = null;
  context: AudioContext | null = null;
  face: FaceLandmarker | null = null;
  recorder: MediaRecorder | null = null;
  reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
  frameLoop = 0;
  turn: Turn | null = null;
  id: string | undefined;
  startAt = 0;
  writeError = false;
  missing = 0;
  ticker: ReturnType<typeof setInterval> | undefined;
  listener: SpeechListener | null = null;
  advancing = false;
  deferred: (() => void) | null = null;

  constructor(
    video: HTMLVideoElement | null,
    notify: (patch: Partial<UiState>) => void,
    wave: (buffer: number[]) => void,
    done: (data: Recording) => void,
  ) {
    this.video = video;
    this.notify = notify;
    this.wave = wave;
    this.done = done;
  }
  async preview() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    this.video!.srcObject = this.stream;
    await this.video!.play();
    for (const track of this.stream.getTracks())
      track.onended = () => (this.id ? this.stop("设备已断开") : this.release());
  }
  async start() {
    this.context = new AudioContext();
    const ctx = this.context;
    const face = await getLandmarker().catch(() => null);
    this.face = face;
    await ctx.audioWorklet.addModule("/pcm.js");
    const mic = ctx.createMediaStreamSource(this.stream!);
    const tap = new AudioWorkletNode(ctx, "sampler");
    mic.connect(tap);
    tap.connect(ctx.destination);
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => this.listen(e.data);
    await ctx.resume();
    const mimeType = pickMimeType();
    this.recorder = mimeType
      ? new MediaRecorder(this.stream!, { mimeType, videoBitsPerSecond: 2400000 })
      : new MediaRecorder(this.stream!, { videoBitsPerSecond: 2400000 });
    this.recorder.ondataavailable = ({ data }) => {
      if (!data.size || this.writeError) return;
      this.queue = this.queue
        .then(() => store.write(data))
        .catch(() => {
          this.writeError = true;
          this.stop("录像写入失败");
        });
    };
    this.recorder.onerror = () => this.stop("录制中断");
    this.id = await store.begin();
    this.startAt = performance.now();
    try {
      this.recorder.start(1000);
    } catch (e) {
      await store.abort();
      throw e;
    }
    this.listener = createListener({
      onSpeechStart: () => this.markOnset(),
      onTranscript: (text) => {
        if (!this.turn || this.closed) return;
        this.turn.a = text;
        this.notify({ answer: text });
      },
      onAnswer: (text) => this.submitAnswer(text),
    });
    this.ticker = setInterval(() => this.notify({ ms: this.time() }), 200);
    this.notify({
      mode: "live",
      status: "",
      manual: !recognitionAvailable(),
    });
    this.track().catch(() => {
      if (!this.closed) this.notify({ missing: true });
    });
    void this.ask(openingQuestion);
  }
  time() {
    return Math.round(this.elapsed + (this.paused ? 0 : performance.now() - this.startAt));
  }
  async track() {
    this.missing = 0;
    const track = this.stream!.getVideoTracks()[0];
    if (typeof MediaStreamTrackProcessor === "function") {
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      this.reader = reader;
      while (!this.closed) {
        const { value, done } = await reader.read();
        if (done) break;
        try {
          if (!this.paused && this.turn) this.measure(value);
        } finally {
          value.close();
        }
      }
      return;
    }
    const video = this.video;
    if (!video?.requestVideoFrameCallback) return;
    const loop = () => {
      if (this.closed) return;
      if (!this.paused && this.turn && video.readyState >= 2) this.measure(video);
      this.frameLoop = video.requestVideoFrameCallback!(loop);
    };
    this.frameLoop = video.requestVideoFrameCallback(loop);
  }
  measure(frame: VideoFrame | HTMLVideoElement) {
    if (!this.face || !this.turn) {
      this.turn?.frames.push([this.time()]);
      return;
    }
    const sample = sampleFace(this.face, frame, this.time());
    this.turn.frames.push(sample);
    if (sample.length === 1) {
      if (++this.missing === 28) this.notify({ missing: true });
      return;
    }
    if (this.missing >= 28) this.notify({ missing: false });
    this.missing = 0;
  }
  setPhase(phase: InterviewPhase) {
    this.phase = phase;
    this.notify({ phase });
  }
  markOnset() {
    if (this.closed || this.paused || !this.turn || this.turn.heard == null) return;
    if (!["waiting", "answering"].includes(this.phase)) return;
    if (this.turn.onset == null) {
      this.turn.onset = Math.max(this.turn.heard, this.time() - 280);
      this.setPhase("answering");
    }
  }
  async ask(q: string) {
    if (this.closed) return;
    this.listener?.stop();
    this.turn = { at: this.time(), q, a: "", frames: [], source: "local" };
    this.turns.push(this.turn);
    this.notify({ question: q, answer: "" });
    this.setPhase("asking");
    try {
      await speak(q);
    } catch {
      /* text prompt remains visible */
    }
    if (this.closed) return;
    if (this.paused) {
      this.deferred = () => this.beginAnswer();
      return;
    }
    this.beginAnswer();
  }
  beginAnswer() {
    if (this.closed || !this.turn || this.turn.heard != null) return;
    this.turn.heard = this.time();
    this.setPhase("waiting");
    this.listener?.start();
  }
  listen(samples: Float32Array) {
    if (this.closed || this.paused || !this.turn) return;
    const level = Math.sqrt(samples.reduce((s, n) => s + n * n, 0) / samples.length);
    this.buffer.push(Math.min(1, Math.sqrt(level * 2.5)));
    if (this.buffer.length > 31) this.buffer.shift();
    this.wave(this.buffer);
    if (!["waiting", "answering"].includes(this.phase) || this.time() - this.turn.heard! < 160)
      return;
    if (level > 0.045) this.markOnset();
  }
  submitAnswer(text: string) {
    if (this.closed || this.paused || !this.turn || this.advancing) return;
    if (!["waiting", "answering", "asking"].includes(this.phase)) return;
    const answer = text.trim();
    if (!answer) return;
    this.turn.a = answer;
    this.turn.end = this.time();
    if (this.turn.onset == null) this.turn.onset = this.turn.heard ?? this.turn.at;
    this.notify({ answer });
    void this.advance();
  }
  skipAnswer() {
    if (this.closed || this.paused || !this.turn || this.advancing) return;
    if (this.phase === "asking") {
      stopSpeaking();
      this.turn.heard = this.time();
    }
    this.turn.a = this.turn.a.trim();
    this.turn.end = this.time();
    void this.advance();
  }
  async advance() {
    if (this.closed || this.advancing) return;
    this.advancing = true;
    this.listener?.stop();
    this.setPhase("thinking");
    const turn = this.turn!;
    if (/^(结束访谈|停止访谈|结束录制)[。！!]?$/u.test(turn.a.trim())) {
      this.advancing = false;
      return this.stop();
    }
    const question = nextQuestion(this.turns);
    if (this.closed) return;
    if (!question) {
      this.advancing = false;
      return this.stop();
    }
    this.advancing = false;
    if (!this.closed) void this.ask(question);
  }
  pause() {
    if (this.closed) return;
    if (this.paused) {
      this.startAt = performance.now();
      this.paused = false;
      this.recorder!.resume();
      this.context!.resume();
      this.deferred?.();
      this.deferred = null;
      if (this.phase === "asking") this.beginAnswer();
      else if (this.phase === "waiting" || this.phase === "answering") this.listener?.start();
    } else {
      this.elapsed = this.time();
      this.paused = true;
      this.listener?.stop();
      stopSpeaking();
      this.recorder!.pause();
      this.context!.suspend();
    }
    this.stream!.getTracks().forEach((track) => (track.enabled = !this.paused));
    this.notify({ paused: this.paused });
  }
  release() {
    this.listener?.abort();
    stopSpeaking();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.reader?.cancel();
    if (this.frameLoop && this.video?.cancelVideoFrameCallback)
      this.video.cancelVideoFrameCallback(this.frameLoop);
    if (this.context?.state !== "closed") this.context?.close();
    if (this.video) this.video.srcObject = null;
  }
  async stop(reason = "") {
    if (this.closed || !this.id) return;
    this.closed = true;
    this.listener?.abort();
    stopSpeaking();
    clearInterval(this.ticker);
    const duration = this.time();
    this.notify({ mode: "saving" });
    const ended = new Promise((resolve) => (this.recorder!.onstop = resolve as () => void));
    if (this.recorder && this.recorder.state !== "inactive") {
      if (this.recorder.state === "recording") this.recorder.requestData();
      this.recorder.stop();
      await ended;
    }
    this.release();
    const last = this.turn;
    if (last && !last.end) last.end = duration;
    await this.queue;
    const data: Recording = {
      id: this.id,
      turns: this.turns,
      duration,
      ai: false,
      reason: this.writeError ? "录像写入失败" : reason,
    };
    try {
      await store.finish(data);
    } catch {
      data.reason = "保存记录失败，请检查浏览器存储空间";
    }
    this.done(data);
  }
}
