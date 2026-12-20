import path from "node:path";
import { INTERVIEW_ORIGIN } from "../shared/interview";

export const interviewOrigin = INTERVIEW_ORIGIN;

export type InterviewTarget =
  | { allowed: false }
  | { allowed: true; kind: "recording"; id: string }
  | { allowed: true; kind: "asset"; file: string };

export function resolveInterviewTarget(requestUrl: string, root: string): InterviewTarget {
  const url = new URL(requestUrl);
  const file = decodeURIComponent(url.pathname.slice(1)) || "index.html";
  const clip = /^recordings\/(\d{13})\.webm$/.exec(file);
  const local = path.resolve(root, file);
  if (url.host !== "local" || (!clip && !local.startsWith(root + path.sep)))
    return { allowed: false };
  if (clip) return { allowed: true, kind: "recording", id: clip[1] };
  return { allowed: true, kind: "asset", file: local };
}
