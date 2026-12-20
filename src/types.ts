export type {
  Brief,
  FaceCoefficients,
  FaceSample,
  FeatureName,
  FinishRecording,
  Peak,
  QuestionSource,
  Recording,
  SampleResult,
  StageMeans,
  StageName,
  Turn,
} from "../shared/interview";

import type { FaceCoefficients, FaceSample, Recording } from "../shared/interview";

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
  fallback?: boolean;
  answer?: string;
  missing?: boolean;
}

export function hasFace(frame: FaceSample): frame is FaceCoefficients {
  return frame.length > 1;
}
