import { useState, useEffect, useRef, useMemo } from "react";
import { FolderOpen, Trash } from "@phosphor-icons/react";
import { fixWebmDuration } from "@fix-webm-duration/fix";
import { brief, features, stages } from "./turn";
import { Icon, stamp, formatDate } from "./presentation";
import { revealActionLabel, trashConfirmText } from "./platform";
import type { Recording, Turn } from "./types";
import "./interview-bridge";

const api = window.interview!;
function ActionTable({ turn, seek }: { turn: Turn; seek: (ms: number) => void }) {
  const { 阶段动作系数均值: stats, 峰值: top } = useMemo(() => brief(turn), [turn]);
  return (
    <table>
      <thead>
        <tr>
          <th>动作均值</th>
          {stages.map(({ name, start }) => (
            <th key={name}>
              <button disabled={turn[start] == null} onClick={() => seek(turn[start]!)}>
                {name}
              </button>
            </th>
          ))}
          <th>峰值时间</th>
        </tr>
      </thead>
      <tbody>
        {features.map((f, i) => (
          <tr key={f}>
            <td>{f}</td>
            {stages.map(({ name }) => (
              <td key={name}>{stats[name]?.[f]?.toFixed(2) ?? "—"}</td>
            ))}
            <td>
              {top[i] ? (
                <button
                  className="peak"
                  title={"峰值 " + top[i].value}
                  onClick={() => seek(Math.max(turn.at, top[i].ms - 400))}
                >
                  {stamp(top[i].ms)}.{String(Math.floor((top[i].ms % 1000) / 10)).padStart(2, "0")}
                </button>
              ) : (
                "—"
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
export function Review({
  data,
  home,
  fresh,
}: {
  data: Recording;
  home: () => void;
  fresh?: boolean;
}) {
  const player = useRef<HTMLVideoElement | null>(null);
  const [active, setActive] = useState(0);
  const [url, setUrl] = useState("");
  const [summary, setSummary] = useState(data.summary);
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(false);
  const turn = data.turns[active];
  useEffect(() => {
    let alive = true,
      object: string | undefined;
    const file = "/recordings/" + data.id + ".webm";
    async function open() {
      try {
        const response = await fetch(file);
        const blob = await response.blob();
        if (!alive) return;
        const video =
          blob.size > 350 * 1024 * 1024
            ? blob
            : await fixWebmDuration(blob, data.duration, { logger: false });
        if (!alive) return;
        object = URL.createObjectURL(video);
        setUrl(object);
      } catch {
        if (alive) setUrl(file);
      }
    }
    open();
    return () => {
      alive = false;
      if (object) URL.revokeObjectURL(object);
    };
  }, [data.id, data.duration]);
  async function review() {
    setBusy(true);
    try {
      const result = await api.ask(data.turns.slice(-24).map(brief), true);
      setSummary(result);
      await api.summary(data.id, result);
    } catch {
      setSummary("Codex 暂时不可用，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }
  function seek(at: number, i: number) {
    setActive(i);
    player.current!.currentTime = at / 1000;
    player.current!.play().catch(() => {});
  }
  const [speed, setSpeed] = useState(1);
  return (
    <section className="review">
      <div className="title">
        <h2>访谈回放</h2>
        <small>
          {formatDate(data.id)} · {stamp(data.duration)}
        </small>
        <Icon label={revealActionLabel()} icon={FolderOpen} action={() => api.reveal(data.id)} />
        <Icon label="删除记录" icon={Trash} action={() => setRemove(true)} />
      </div>
      {remove && (
        <div className="confirm">
          {trashConfirmText()}
          <button onClick={() => setRemove(false)}>取消</button>
          <button
            onClick={async () => {
              await api.remove(data.id);
              home();
            }}
          >
            删除
          </button>
        </div>
      )}
      {data.reason && <p>{data.reason}</p>}
      <div className="grid">
        <div>
          <video
            preload="auto"
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = 0.3;
            }}
            ref={player}
            controls
            src={url || undefined}
            onTimeUpdate={(e) =>
              setActive(
                Math.max(
                  0,
                  data.turns.findLastIndex((t) => t.at <= e.currentTarget.currentTime * 1000),
                ),
              )
            }
          />
          {turn && (
            <>
              <div className="speed">
                {[0.25, 0.5, 1].map((n) => (
                  <button
                    key={n}
                    aria-pressed={n === speed}
                    onClick={() => {
                      player.current!.playbackRate = n;
                      setSpeed(n);
                    }}
                  >
                    {n}×
                  </button>
                ))}
              </div>
              <ActionTable turn={turn} seek={(ms) => seek(ms, active)} />
              <small>面部动作系数仅描述动作强度，无法判断回答真假。</small>
            </>
          )}
        </div>
        <div className="turns">
          {fresh && data.ai && turn && (
            <button className="primary" disabled={busy} onClick={review}>
              {busy ? "复盘中…" : data.turns.length > 24 ? "复盘最近 24 轮" : "Codex 复盘"}
            </button>
          )}
          {summary && <p className="summary">{summary}</p>}
          {data.turns.map((t, i) => (
            <button
              key={i}
              className={"turn " + (active === i ? "chosen" : "")}
              onClick={() => seek(t.at, i)}
            >
              <small>
                {stamp(t.at)} · {t.source === "Codex" ? "Codex" : "本机"}
              </small>
              <strong>{t.q}</strong>
              <span>{t.a || "未识别到回答"}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
