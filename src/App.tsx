import { useEffect, useState, useRef } from "react";
import { Play, ArrowLeft, ClockCounterClockwise } from "@phosphor-icons/react";
import { Interview } from "./interview";
import { Session, drawWave } from "./Session";
import { Review } from "./Review";
import { stamp, formatDate } from "./presentation";
import { inspectReadiness } from "./speech";
import { history } from "./storage";
import type { ReadinessResult, Recording, UiState } from "./types";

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
  return message || "启动失败，请检查摄像头、麦克风和浏览器权限";
}

export function App() {
  const [ui, setUi] = useState(initial);
  const [list, setList] = useState<Recording[]>([]);
  const video = useRef<HTMLVideoElement | null>(null);
  const wave = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<Interview | null>(null);
  const patch = (s: Partial<UiState>) => setUi((prev) => ({ ...prev, ...s }));

  async function refreshHome() {
    history()
      .then(setList)
      .catch(() => setList([]));
    inspectReadiness()
      .then((result) => {
        if (result.issues.length) patch({ status: readinessStatus(result) });
      })
      .catch(() => {});
  }

  useEffect(() => {
    void refreshHome();
  }, []);
  async function home() {
    sessionRef.current?.release();
    sessionRef.current = null;
    setUi(initial);
    await refreshHome();
  }
  async function preview() {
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
      const readiness = await inspectReadiness();
      patch({
        mode: "preview",
        question: "我们可以开始了吗？",
        status: readiness.issues.length ? readinessStatus(readiness) : "",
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
      const readiness = await inspectReadiness();
      if (!readiness.ok) {
        patch({ mode: "preview", status: readinessStatus(readiness) });
        return;
      }
      await sessionRef.current!.start();
    } catch (e) {
      console.error(e);
      await home();
      patch({ status: startFailureStatus(e) });
    }
  }

  const { mode, phase, paused } = ui;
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
        <Review data={ui.recording!} home={home} />
      ) : (
        <Session
          ui={ui}
          preview={preview}
          start={start}
          videoRef={video}
          waveRef={wave}
          onPause={() => sessionRef.current!.pause()}
          onStop={() => sessionRef.current!.stop()}
          onSubmit={(answer) => sessionRef.current!.submitAnswer(answer)}
          onSkip={() => sessionRef.current!.skipAnswer()}
        />
      )}
    </main>
  );
}
