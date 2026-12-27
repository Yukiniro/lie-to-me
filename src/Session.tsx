import { useState, type CSSProperties, type FormEvent, type RefObject } from "react";
import {
  Pause,
  Play,
  Stop,
  Microphone,
  VideoCamera,
  ArrowRight,
  SpeakerHigh,
  DotsThree,
  UserFocus,
  SpinnerGap,
} from "@phosphor-icons/react";
import { Icon, stamp } from "./presentation";
import type { InterviewPhase, UiState } from "./types";

export function drawWave(canvas: HTMLCanvasElement | null, buffer: number[]) {
  if (!canvas) return;
  const c = canvas.getContext("2d")!;
  c.clearRect(0, 0, 600, 128);
  c.strokeStyle = "#119ffa";
  c.lineCap = "round";
  c.lineWidth = 11;
  for (let i = 0; i < 31; i++) {
    const h = 2 + 53 * (buffer.at(i - 31) ?? 0);
    c.beginPath();
    c.moveTo(12 + i * 19, 64 - h);
    c.lineTo(12 + i * 19, 64 + h);
    c.stroke();
  }
}

function Question({ value }: { value: string }) {
  const term =
    value.match(/装睡|印象|消息|细节|什么|后来|最近|心里|是谁|开始|准备好/)?.[0] ||
    value.slice(-3, -1);
  const at = value.indexOf(term);
  const style: CSSProperties & { "--len": number } = { "--len": Math.max(13, value.length) };
  return (
    <h1 key={value} style={style}>
      {value.slice(0, at)}
      <u>{term}</u>
      {value.slice(at + term.length)}
    </h1>
  );
}

function AudioStatus({
  paused,
  phase,
  waveRef,
}: {
  paused?: boolean;
  phase: InterviewPhase;
  waveRef: RefObject<HTMLCanvasElement | null>;
}) {
  if (paused)
    return (
      <>
        <Pause weight="fill" />
        已暂停
      </>
    );
  if (phase === "thinking")
    return (
      <>
        <DotsThree weight="bold" />
        正在准备追问
      </>
    );
  if (phase === "asking")
    return (
      <>
        <SpeakerHigh />
        正在提问
      </>
    );
  return (
    <>
      <Microphone weight="bold" />
      <canvas width="600" height="128" ref={waveRef} aria-label="实时麦克风音量" />
    </>
  );
}
export function Session({
  ui,
  preview,
  start,
  videoRef,
  waveRef,
  onPause,
  onStop,
  onSubmit,
  onSkip,
}: {
  ui: UiState;
  preview: () => void;
  start: () => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  waveRef: RefObject<HTMLCanvasElement | null>;
  onPause: () => void;
  onStop: () => void;
  onSubmit: (answer: string) => void;
  onSkip: () => void;
}) {
  const { mode, phase, paused, ms, question, status } = ui;
  const live = mode === "live";
  const busy = mode === "saving" || mode === "loading";
  const ready = mode === "home" || mode === "preview";
  const answering = live && !paused && (phase === "waiting" || phase === "answering" || ui.manual);
  const [draft, setDraft] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim() || ui.answer?.trim() || "";
    if (text) onSubmit(text);
    else onSkip();
    setDraft("");
  }

  return (
    <section className="session">
      <Question value={paused ? "访谈已暂停" : question} />
      <div className="stage">
        <img className="listener" src="/listener.png" alt="" />
        <div className="lens">
          <video ref={videoRef} muted autoPlay playsInline />
          {mode === "home" && (
            <button className="enter" onClick={preview}>
              <VideoCamera weight="duotone" />
              <span>打开摄像头</span>
            </button>
          )}
          {busy && (
            <div className="busy">
              <SpinnerGap />
              {mode === "saving" ? "保存中" : "准备中"}
            </div>
          )}
          {ui.answer && (phase === "thinking" || phase === "answering") && !paused && (
            <div className="transcript">{ui.answer}</div>
          )}
          {live && (
            <div className="timer">
              {paused ? <Pause weight="fill" /> : <i />}
              {stamp(ms)}
            </div>
          )}
          {live && ui.missing && !paused && (
            <div className="hint">
              <UserFocus />
              未检测到人脸
            </div>
          )}
        </div>
        <img className="writer" src="/writer.png" alt="" />
      </div>
      <footer>
        {live && (
          <div className="live-footer">
            <div className="controls">
              <Icon
                label={paused ? "继续" : "暂停"}
                icon={paused ? Play : Pause}
                kind="fill"
                action={onPause}
              />
              <Icon label="结束并保存" icon={Stop} kind="fill" action={onStop} />
              <div className="audio" aria-live="polite">
                <AudioStatus paused={paused} phase={phase} waveRef={waveRef} />
              </div>
            </div>
            {answering && (
              <form className="answer" onSubmit={submit}>
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={ui.manual ? "输入回答，或直接说出来" : "识别不准时可在这里改答案"}
                  aria-label="文字回答"
                />
                <button className="primary" type="submit">
                  下一题
                  <ArrowRight weight="bold" />
                </button>
              </form>
            )}
          </div>
        )}
        {ready && (
          <div className="setup">
            {mode === "preview" && (
              <div className="options">
                <button className="primary" onClick={start}>
                  开始访谈
                  <ArrowRight weight="bold" />
                </button>
              </div>
            )}
            <small role="status">
              {status ||
                (mode === "home"
                  ? "摄像头与麦克风仅用于访谈，预览时不录制。"
                  : "音视频和转写保存在此浏览器，使用本机题库追问。")}
            </small>
          </div>
        )}
      </footer>
    </section>
  );
}
