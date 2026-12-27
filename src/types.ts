export type QuestionSource = "local";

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

export type ReadinessKind = "media" | "storage" | "voice" | "recognition";

export interface ReadinessIssue {
  kind: ReadinessKind;
  message: string;
}

export interface ReadinessResult {
  ok: boolean;
  issues: ReadinessIssue[];
}

export type AppMode = "home" | "loading" | "preview" | "live" | "saving" | "review" | "history";

export type InterviewPhase = "ready" | "asking" | "waiting" | "answering" | "thinking";

export type StageBound = "at" | "heard" | "onset" | "end";

export interface UiState {
  mode: AppMode;
  question: string;
  phase: InterviewPhase;
  ms: number;
  status: string;
  paused?: boolean;
  recording?: Recording;
  fresh?: boolean;
  answer?: string;
  missing?: boolean;
  manual?: boolean;
}

export function hasFace(frame: FaceSample): frame is FaceCoefficients {
  return frame.length > 1;
}
