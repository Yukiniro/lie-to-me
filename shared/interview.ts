/** Shared `window.interview` contract used by the renderer, preload, and main process. */

export const INTERVIEW_ORIGIN = "interview://local/";
export const INTERVIEW_END_CHANNEL = "end";
export const INTERVIEW_END_EVENT = "end-interview";

export const INTERVIEW_METHODS = [
  "cancel",
  "prepare",
  "ready",
  "speak",
  "samples",
  "flush",
  "disconnect",
  "ask",
  "begin",
  "write",
  "finish",
  "history",
  "reveal",
  "remove",
  "summary",
] as const;

export type InterviewMethod = (typeof INTERVIEW_METHODS)[number];

export type QuestionSource = "local" | "Codex";

export type FaceSample =
  | [ms: number]
  | [ms: number, blink: number, browUp: number, smile: number, frown: number];

export type FaceCoefficients = [
  ms: number,
  blink: number,
  browUp: number,
  smile: number,
  frown: number,
];

export type FeatureName = "眨眼" | "抬眉" | "嘴角上扬" | "皱眉";

export type StageName = "听题" | "开口前" | "回答";

export interface Turn {
  at: number;
  q: string;
  a: string;
  frames: FaceSample[];
  source: QuestionSource;
  heard?: number;
  onset?: number | null;
  end?: number;
}

export interface Recording {
  id: string;
  turns: Turn[];
  duration: number;
  ai: boolean;
  reason?: string;
  summary?: string;
}

export type FinishRecording = Pick<Recording, "id" | "turns" | "duration"> & Partial<Recording>;

export interface Peak {
  name: FeatureName;
  ms: number;
  value: number;
}

export type StageMeans = Partial<Record<StageName, Record<FeatureName, number>>>;

export interface Brief {
  q: string;
  a: string;
  阶段动作系数均值: StageMeans;
  峰值: Peak[];
}

export interface SampleResult {
  onset: boolean;
  answer?: string;
}

export type ReadinessKind = "voice" | "model";

export interface ReadinessIssue {
  kind: ReadinessKind;
  message: string;
}

export interface ReadinessResult {
  ok: boolean;
  issues: ReadinessIssue[];
}

export interface InterviewInvokeMap {
  cancel: { args: []; result: void };
  prepare: { args: [enabled: boolean]; result: boolean };
  ready: { args: []; result: ReadinessResult };
  speak: { args: [text: string]; result: Uint8Array };
  samples: { args: [samples: Float32Array]; result: SampleResult };
  flush: { args: []; result: string };
  disconnect: { args: []; result: void };
  ask: { args: [records: Brief[], review: boolean]; result: string };
  begin: { args: []; result: string };
  write: { args: [chunk: ArrayBuffer]; result: void };
  finish: { args: [data: FinishRecording]; result: void };
  history: { args: []; result: Recording[] };
  reveal: { args: [id: string]; result: void };
  remove: { args: [id: string]; result: void };
  summary: { args: [id: string, summary: string]; result: void };
}

export type InterviewBridge = {
  [M in InterviewMethod]: (
    ...args: InterviewInvokeMap[M]["args"]
  ) => Promise<InterviewInvokeMap[M]["result"]>;
};

export type InterviewHandler<M extends InterviewMethod> = (
  ...args: InterviewInvokeMap[M]["args"]
) => InterviewInvokeMap[M]["result"] | Promise<InterviewInvokeMap[M]["result"]>;
