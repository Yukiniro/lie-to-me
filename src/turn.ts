import {
  hasFace,
  type Brief,
  type FeatureName,
  type StageBound,
  type StageName,
  type Turn,
} from "./types.ts";

export const features: FeatureName[] = ["眨眼", "抬眉", "嘴角上扬", "皱眉"];
export const stages: { name: StageName; start: StageBound; end: StageBound }[] = [
  { name: "听题", start: "at", end: "heard" },
  { name: "开口前", start: "heard", end: "onset" },
  { name: "回答", start: "onset", end: "end" },
];

export function brief(turn: Turn): Brief {
  const { q, a, end, frames } = turn;
  const means: Brief["阶段动作系数均值"] = {};
  const peaks: Brief["峰值"] = [];
  const valid = frames.filter(hasFace).filter((frame) => frame[0] < (end ?? Infinity));
  if (valid.length) {
    for (const [i, name] of features.entries()) {
      const index = (i + 1) as 1 | 2 | 3 | 4;
      const peak = valid.reduce((best, frame) => (frame[index] > best[index] ? frame : best));
      peaks.push({ name, ms: peak[0], value: peak[index] });
    }
  }
  for (const { name, start, end: until } of stages) {
    const from = turn[start] ?? end;
    const to = turn[until] ?? end;
    const samples = valid.filter(([ms]) => ms >= from! && ms < to!);
    if (!samples.length) continue;
    means[name] = Object.fromEntries(
      features.map((feature, index) => {
        const sum = samples.reduce((acc, frame) => acc + frame[index + 1], 0);
        return [feature, Number((sum / samples.length).toFixed(3))];
      }),
    ) as Record<FeatureName, number>;
  }
  return { q, a, 阶段动作系数均值: means, 峰值: peaks };
}
