import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { getLandmarker, sampleFace } from "./face";
import { nextQuestion, openingQuestion } from "./questions";
import { brief } from "./turn";
import type { InterviewPhase, QuestionSource, Recording, Turn, UiState } from "./types";
import "./interview-bridge";

const api = window.interview!;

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
  pending = new Set<Promise<void>>();
  stream: MediaStream | null = null;
  context: AudioContext | null = null;
  face: FaceLandmarker | null = null;
  mix: MediaStreamAudioDestinationNode | null = null;
  recorder: MediaRecorder | null = null;
  reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
  turn: Turn | null = null;
  id: string | undefined;
  startAt = 0;
  ai = false;
  writeError = false;
  missing = 0;
  ticker: ReturnType<typeof setInterval> | undefined;
  deferred: (() => unknown) | null = null;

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
  async start(ai: boolean) {
    this.ai = ai;
    this.context = new AudioContext({ sampleRate: 16000 });
    const ctx = this.context;
    const [prompt, prepared, , face] = await Promise.all([
      api.speak(openingQuestion),
      api.prepare(ai),
      ctx.audioWorklet.addModule("/pcm.js"),
      getLandmarker(),
    ]);
    this.ai = Boolean(ai && prepared);
    this.face = face;
    const mix = ctx.createMediaStreamDestination();
    const mic = ctx.createMediaStreamSource(this.stream!);
    const tap = new AudioWorkletNode(ctx, "sampler");
    mic.connect(mix);
    mic.connect(tap);
    tap.connect(ctx.destination);
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => this.listen(e.data);
    this.mix = mix;
    await ctx.resume();
    const combined = new MediaStream([
      ...this.stream!.getVideoTracks(),
      ...mix.stream.getAudioTracks(),
    ]);
    this.recorder = new MediaRecorder(combined, {
      mimeType: "video/webm;codecs=vp8,opus",
      videoBitsPerSecond: 2400000,
    });
    this.recorder.ondataavailable = ({ data }) => {
      if (!data.size || this.writeError) return;
      this.queue = this.queue
        .then(async () => api.write(await data.arrayBuffer()))
        .catch(() => {
          this.writeError = true;
          this.stop("磁盘写入失败");
        });
    };
    this.recorder.onerror = () => this.stop("录制中断");
    this.id = await api.begin();
    this.startAt = performance.now();
    try {
      this.recorder.start(1000);
    } catch (e) {
      await api.finish({ id: this.id, turns: [], duration: 0 });
      throw e;
    }
    this.ticker = setInterval(() => this.notify({ ms: this.time() }), 200);
    this.notify({ mode: "live", status: "" });
    this.track().catch(() => {
      if (!this.closed) this.stop("面部分析启动失败");
    });
    this.ask(openingQuestion, prompt, "local");
  }
  time() {
    return Math.round(this.elapsed + (this.paused ? 0 : performance.now() - this.startAt));
  }
  async track() {
    this.missing = 0;
    const reader = new MediaStreamTrackProcessor({
      track: this.stream!.getVideoTracks()[0],
    }).readable.getReader();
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
  }
  measure(frame: VideoFrame) {
    const sample = sampleFace(this.face!, frame, this.time());
    this.turn!.frames.push(sample);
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
  async ask(q: string, bytes: Uint8Array | null, source: QuestionSource) {
    try {
      const b = bytes || (await api.speak(q));
      if (this.closed) return;
      const sound = await this.context!.decodeAudioData(
        b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
      );
      if (this.closed) return;
      if (this.paused) {
        this.deferred = () => this.ask(q, b, source);
        return;
      }
      const player = this.context!.createBufferSource();
      player.buffer = sound;
      player.connect(this.mix!);
      player.connect(this.context!.destination);
      this.turn = { at: this.time(), q, a: "", frames: [], source };
      this.turns.push(this.turn);
      this.notify({
        question: q,
        answer: "",
        fallback: this.ai && this.turns.length > 1 && source === "local",
      });
      this.setPhase("asking");
      player.onended = () => {
        if (this.closed) return;
        this.turn!.heard = this.time();
        this.setPhase("waiting");
      };
      player.start();
    } catch {
      this.stop("语音播放失败");
    }
  }
  listen(samples: Float32Array) {
    if (this.closed || this.paused || !this.turn) return;
    const level = Math.sqrt(samples.reduce((s, n) => s + n * n, 0) / samples.length);
    this.buffer.push(Math.min(1, Math.sqrt(level * 2.5)));
    if (this.buffer.length > 31) this.buffer.shift();
    this.wave(this.buffer);
    if (!["waiting", "answering"].includes(this.phase) || this.time() - this.turn.heard! < 160)
      return;
    const turn = this.turn;
    const ms = this.time();
    const work = api
      .samples(samples)
      .then((r) => {
        if (turn !== this.turn) return;
        if (r.onset && turn.onset == null) {
          turn.onset = Math.max(turn.heard!, ms - 280);
          if (!this.closed) this.setPhase("answering");
        }
        if (r.answer === undefined) return;
        if (!r.answer) {
          turn.onset = null;
          this.setPhase("waiting");
          return;
        }
        turn.a += r.answer;
        turn.end = ms;
        if (!this.closed && this.phase !== "thinking") void this.advance();
      })
      .catch(() => this.stop("语音识别失败"))
      .finally(() => this.pending.delete(work));
    this.pending.add(work);
  }
  async advance() {
    this.setPhase("thinking");
    const turn = this.turn!;
    if (/^(结束访谈|停止访谈|结束录制)[。！!]?$/u.test(turn.a.trim())) return this.stop();
    let question = nextQuestion(this.turns);
    let source: QuestionSource = "local";
    if (this.ai) {
      this.notify({ answer: turn.a });
      try {
        const response = await api.ask([brief(turn)], false);
        if (!this.turns.some((previous) => previous.q === response)) {
          question = response;
          source = "Codex";
        }
      } catch {
        if (!this.closed) this.notify({ fallback: true });
      }
    }
    if (this.closed) return;
    if (!question) return this.stop();
    await api.flush();
    if (!this.closed) this.ask(question, null, source);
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
    } else {
      this.elapsed = this.time();
      this.paused = true;
      this.recorder!.pause();
      this.context!.suspend();
    }
    this.stream!.getTracks().forEach((track) => (track.enabled = !this.paused));
    this.notify({ paused: this.paused });
  }
  release() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.reader?.cancel();
    if (this.context?.state !== "closed") this.context?.close();
    this.video!.srcObject = null;
  }
  async stop(reason = "") {
    if (this.closed || !this.id) return;
    this.closed = true;
    if (this.ai && this.phase === "thinking") void api.cancel();
    clearInterval(this.ticker);
    const duration = this.time();
    this.notify({ mode: "saving" });
    const ended = new Promise((resolve) => (this.recorder!.onstop = resolve as () => void));
    if (this.recorder!.state !== "inactive") {
      this.recorder!.stop();
      await ended;
    }
    this.release();
    await Promise.allSettled(this.pending);
    const last = this.turn;
    if (last) {
      if (!last.end) last.end = duration;
      last.a += await api.flush().catch(() => "");
    }
    await this.queue;
    const data: Recording = {
      id: this.id,
      turns: this.turns,
      duration,
      ai: this.ai,
      reason: this.writeError ? "磁盘写入失败" : reason,
    };
    try {
      await api.finish(data);
    } catch {
      data.reason = "保存记录失败，请检查磁盘空间";
    }
    this.done(data);
  }
}
