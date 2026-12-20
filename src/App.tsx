import { useEffect, useState, useRef } from "react";
import { Play, ArrowLeft, ClockCounterClockwise } from "@phosphor-icons/react";
import { Interview } from "./interview";
import { Session, drawWave } from "./Session";
import { Review } from "./Review";
import { stamp, formatDate } from "./presentation";
import type { ReadinessResult } from "../shared/interview";
import type { Recording, UiState } from "./types";
import "./interview-bridge";

const api = window.interview;
const initial: UiState = {
  mode: "home",
  question: "准备好聊聊了吗？",
  phase: "ready",
  ms: 0,
  status: "",
};

function Brand() {
  return (
    <div className="brand">
      <img src="/eye.png" alt="" />
      Lie to Me
    </div>
  );
}

function readinessStatus(result: ReadinessResult) {
  return result.issues.map((issue) => issue.message).join("\n");
}

function startFailureStatus(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("Codex")) return "未找到 Codex，请关闭追问开关后重试";
  const markers = ["系统中文语音不可用", "本地语音识别模型不可用"]
    .map((marker) => message.indexOf(marker))
    .filter((index) => index >= 0);
  if (markers.length) return message.slice(Math.min(...markers));
  return "启动失败，请检查中文语音包和本地模型";
}

export function App() {
  const [ui, setUi] = useState(initial);
  const [ai, setAi] = useState(false);
  const [codexFallback, setCodexFallback] = useState(false);
  const [list, setList] = useState<Recording[]>([]);
  const video = useRef<HTMLVideoElement | null>(null);
  const wave = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<Interview | null>(null);
  const patch = (s: Partial<UiState>) => setUi((prev) => ({ ...prev, ...s }));

  useEffect(() => {
    api?.history().then(setList);
    api
      ?.ready()
      .then((result) => {
        if (!result.ok) patch({ status: readinessStatus(result) });
      })
      .catch(() => {});
    const end = () => sessionRef.current?.stop();
    window.addEventListener("end-interview", end);
    return () => window.removeEventListener("end-interview", end);
  }, []);
  async function home() {
    sessionRef.current?.release();
    sessionRef.current = null;
    await api!.disconnect();

    setUi(initial);
    setCodexFallback(false);
    api?.history().then(setList);
    api
      ?.ready()
      .then((result) => {
        if (!result.ok) patch({ status: readinessStatus(result) });
      })
      .catch(() => {});
  }
  async function chooseAi(enabled: boolean) {
    setAi(enabled);
    if (!enabled) {
      setCodexFallback(false);
      await api?.prepare(false);
      return;
    }
    try {
      setCodexFallback(!(await api!.prepare(true)));
    } catch {
      setCodexFallback(true);
    }
  }
  async function preview() {
    if (!api) return patch({ status: "请在 Lie to Me 桌面应用中开启摄像头" });
    patch({ mode: "loading", status: "" });
    const session = new Interview(
      video.current,
      patch,
      (buffer) => drawWave(wave.current, buffer),
      (data) => {
        patch({ mode: "review", recording: data, fresh: true });
      },
    );
    sessionRef.current = session;
    try {
      await session.preview();
      const readiness = await api.ready();
      patch({
        mode: "preview",
        question: "我们可以开始了吗？",
        status: readiness.ok ? "" : readinessStatus(readiness),
      });
    } catch (e) {
      session.release();
      setUi({
        ...initial,
        status:
          (e as { name?: string }).name === "NotAllowedError"
            ? "请允许访问摄像头和麦克风，再试一次"
            : "未能打开摄像头或麦克风，请检查设备连接和占用情况",
      });
    }
  }
  async function start() {
    patch({ mode: "loading", status: "" });
    try {
      const readiness = await api!.ready();
      if (!readiness.ok) {
        patch({ mode: "preview", status: readinessStatus(readiness) });
        return;
      }
      await sessionRef.current!.start(ai);
    } catch (e) {
      console.error(e);
      await home();
      patch({ status: startFailureStatus(e) });
    }
  }

  const { mode, phase, paused } = ui;
  const live = mode === "live";
  return (
    <main data-mode={mode} data-phase={paused ? "paused" : phase}>
      <header>
        <Brand />
        {mode === "home" && list.length > 0 && (
          <button className="history" onClick={() => patch({ mode: "history" })}>
            <ClockCounterClockwise />
            访谈记录
          </button>
        )}
        {mode === "preview" && (
          <button className="history" onClick={home}>
            取消
          </button>
        )}
        {mode === "review" || mode === "history" ? (
          <button className="history" onClick={home}>
            <ArrowLeft />
            返回首页
          </button>
        ) : null}
        {live && ui.fallback && (
          <small title="Codex 响应超时或不可用，已切换到本机题库">本机追问</small>
        )}
      </header>

      {mode === "history" ? (
        <section className="archive">
          <h2>访谈记录</h2>
          {list.map((d) => (
            <button
              key={d.id}
              onClick={() => {
                patch({ mode: "review", recording: d, fresh: false });
              }}
            >
              <Play weight="fill" />
              <span>{formatDate(d.id)}</span>
              <b>{d.turns.length} 轮</b>
              {stamp(d.duration)}
            </button>
          ))}
        </section>
      ) : mode === "review" ? (
        <Review data={ui.recording!} home={home} fresh={ui.fresh} />
      ) : (
        <Session
          ui={ui}
          ai={ai}
          setAi={chooseAi}
          codexFallback={codexFallback}
          preview={preview}
          start={start}
          videoRef={video}
          waveRef={wave}
          onPause={() => sessionRef.current!.pause()}
          onStop={() => sessionRef.current!.stop()}
        />
      )}
    </main>
  );
}
