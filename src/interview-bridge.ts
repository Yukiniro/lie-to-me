import type { InterviewBridge } from "../shared/interview";

export type {
  Brief,
  FinishRecording,
  InterviewBridge,
  InterviewInvokeMap,
  InterviewMethod,
  ReadinessIssue,
  ReadinessKind,
  ReadinessResult,
  Recording,
  SampleResult,
  Turn,
} from "../shared/interview";
export {
  INTERVIEW_END_CHANNEL,
  INTERVIEW_END_EVENT,
  INTERVIEW_METHODS,
  INTERVIEW_ORIGIN,
} from "../shared/interview";

declare global {
  interface Window {
    interview?: InterviewBridge;
  }

  interface WindowEventMap {
    /** Preload maps the main-process IPC `end` event onto this window event. */
    "end-interview": Event;
  }
}
