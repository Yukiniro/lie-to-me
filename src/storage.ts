import type { FinishRecording, Recording } from "./types";

export const recordingIdPattern = /^\d{13}$/;
const DB_NAME = "lie-to-me";
const DB_VERSION = 1;
const STORE = "sessions";

export interface StoredSession {
  id: string;
  recording: Recording;
  video: Blob;
}

export function isRecordingId(id: unknown): id is string {
  return typeof id === "string" && recordingIdPattern.test(id);
}

function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? Error("IndexedDB 请求失败"));
  });
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? Error("无法打开本地访谈记录"));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE, mode);
    const result = await requestToPromise(run(tx.objectStore(STORE)));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? Error("IndexedDB 事务失败"));
      tx.onabort = () => reject(tx.error ?? Error("IndexedDB 事务中止"));
    });
    return result;
  } finally {
    db.close();
  }
}

let active: { id: string; chunks: Blob[] } | null = null;

export function isRecording() {
  return active !== null;
}

export async function begin() {
  if (active) throw Error("正在录制");
  const id = String(Date.now());
  active = { id, chunks: [] };
  return id;
}

export async function write(chunk: ArrayBuffer | Blob) {
  if (!active) throw Error("无有效录像");
  const blob = chunk instanceof Blob ? chunk : new Blob([chunk], { type: "video/webm" });
  if (!blob.size) return;
  active.chunks.push(blob);
}

export async function finish(data: FinishRecording) {
  if (!active || data.id !== active.id) throw Error("录像编号不匹配");
  const video = new Blob(active.chunks, { type: active.chunks[0]?.type || "video/webm" });
  const recording: Recording = {
    id: data.id,
    turns: data.turns,
    duration: data.duration,
    ai: Boolean(data.ai),
    reason: data.reason,
    summary: data.summary,
  };
  await withStore("readwrite", (store) => store.put({ id: recording.id, recording, video }));
  active = null;
}

export async function abort() {
  active = null;
}

export async function history() {
  const rows = (await withStore("readonly", (store) => store.getAll())) as StoredSession[];
  return rows
    .filter(
      (row) =>
        isRecordingId(row.id) &&
        row.video instanceof Blob &&
        row.video.size > 0 &&
        Array.isArray(row.recording?.turns) &&
        row.recording.turns.length > 0,
    )
    .map((row) => row.recording)
    .sort((a, b) => Number(b.id) - Number(a.id));
}

export async function load(id: string) {
  if (!isRecordingId(id)) throw Error("无效记录");
  const row = (await withStore("readonly", (store) => store.get(id))) as StoredSession | undefined;
  if (!row?.video) throw Error("找不到录像");
  return row;
}

export async function remove(id: string) {
  if (!isRecordingId(id) || active?.id === id) throw Error("无效记录");
  await withStore("readwrite", (store) => store.delete(id));
}

export async function saveSummary(id: string, summary: string) {
  const row = await load(id);
  row.recording = { ...row.recording, summary };
  await withStore("readwrite", (store) => store.put(row));
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function download(id: string) {
  const row = await load(id);
  downloadBlob(row.video, `${id}.webm`);
  downloadBlob(
    new Blob([JSON.stringify(row.recording, null, 2)], { type: "application/json" }),
    `${id}.json`,
  );
}

export async function inspectStorage() {
  try {
    await openDatabase().then((db) => db.close());
    return true;
  } catch {
    return false;
  }
}
