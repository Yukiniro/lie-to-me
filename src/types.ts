export type AppMode = "home" | "loading" | "preview" | "live" | "saving" | "review" | "history";

export type InterviewPhase = "ready" | "asking" | "waiting" | "answering" | "thinking";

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

export type StageBound = "at" | "heard" | "onset" | "end";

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

export interface UiState {
  mode: AppMode;
  question: string;
  phase: InterviewPhase;
  ms: number;
  status: string;
  paused?: boolean;
  recording?: Recording;
  fresh?: boolean;
  fallback?: boolean;
  answer?: string;
  missing?: boolean;
}

export interface SampleResult {
  onset: boolean;
  answer?: string;
}

export function hasFace(frame: FaceSample): frame is FaceCoefficients {
  return frame.length > 1;
}
