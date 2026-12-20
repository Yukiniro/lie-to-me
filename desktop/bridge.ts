import { contextBridge, ipcRenderer } from "electron";
import type { InterviewBridge, InterviewMethod } from "../shared/interview";

/** Sandboxed preload cannot require local files; keep the IPC names inline. */
const INTERVIEW_METHODS = [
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
] as const satisfies readonly InterviewMethod[];

type Listed = (typeof INTERVIEW_METHODS)[number];
type Missing = Exclude<InterviewMethod, Listed>;
const exhaustive: Missing extends never ? true : never = true;
void exhaustive;

const api = {} as InterviewBridge;
for (const method of INTERVIEW_METHODS) {
  (api[method] as (...args: unknown[]) => Promise<unknown>) = (...args: unknown[]) =>
    ipcRenderer.invoke(method, ...args);
}
ipcRenderer.on("end", () => window.dispatchEvent(new Event("end-interview")));
contextBridge.exposeInMainWorld("interview", api);
