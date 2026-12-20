import type { Brief, Recording, SampleResult, Turn } from "./types";

/** Preload bridge exposed as `window.interview`. Issue #2 can lift this into a shared desktop contract. */
export interface InterviewBridge {
  cancel(): Promise<void>;
  prepare(enabled: boolean): Promise<void>;
  speak(text: string): Promise<Uint8Array>;
  samples(samples: Float32Array): Promise<SampleResult>;
  flush(): Promise<string>;
  disconnect(): Promise<void>;
  ask(records: Brief[], review: boolean): Promise<string>;
  begin(): Promise<string>;
  write(chunk: ArrayBuffer): Promise<void>;
  finish(data: Recording | { id: string; turns: Turn[]; duration: number }): Promise<void>;
  history(): Promise<Recording[]>;
  reveal(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  summary(id: string, summary: string): Promise<void>;
}

declare global {
  interface Window {
    interview?: InterviewBridge;
  }

  interface WindowEventMap {
    /** Preload maps the main-process IPC `end` event onto this window event. */
    "end-interview": Event;
  }
}
