import fs from "node:fs/promises";
import path from "node:path";
import type { FinishRecording, Recording } from "../shared/interview";

export const recordingIdPattern = /^\d{13}$/;

export function isRecordingId(id: unknown): boolean {
  return recordingIdPattern.test(id as string);
}

export function videoFileName(id: string): string {
  return id + ".webm";
}

export function jsonFileName(id: string): string {
  return id + ".json";
}

export interface RecordingShell {
  showItemInFolder(fullPath: string): void;
  trashItem(fullPath: string): Promise<void>;
}

export function createRecordings(storage: string, shell: RecordingShell) {
  const videoPath = (id: string) => path.join(storage, videoFileName(id));
  const jsonPath = (id: string) => path.join(storage, jsonFileName(id));
  let record: { id: string; file: fs.FileHandle } | null = null;

  return {
    videoPath,
    jsonPath,
    isRecording: () => record !== null,

    async begin() {
      if (record) throw Error("正在录制");
      await fs.mkdir(storage, { recursive: true });
      const id = String(Date.now());
      record = { id, file: await fs.open(videoPath(id), "wx") };
      return id;
    },

    async write(chunk: ArrayBuffer) {
      if (!record || !(chunk instanceof ArrayBuffer)) throw Error("无有效录像");
      await record.file.writeFile(new Uint8Array(chunk));
    },

    async finish(data: FinishRecording) {
      if (data.id !== record?.id) throw Error("录像编号不匹配");
      await record.file.close();
      record = null;
      await fs.writeFile(jsonPath(data.id), JSON.stringify(data));
    },

    async history() {
      await fs.mkdir(storage, { recursive: true });
      const files = await fs.readdir(storage);
      const sessions = files.filter((file) => /^\d{13}\.json$/.test(file));
      const list: Recording[] = [];
      for (const file of sessions.sort().reverse()) {
        try {
          const data = JSON.parse(await fs.readFile(path.join(storage, file), "utf8")) as Recording;
          if (isRecordingId(data.id) && files.includes(data.id + ".webm") && data.turns?.length)
            list.push(data);
        } catch {}
      }
      return list;
    },

    reveal(id: string) {
      if (isRecordingId(id)) shell.showItemInFolder(videoPath(id));
    },

    async remove(id: string) {
      if (!isRecordingId(id) || record?.id === id) throw Error("无效记录");
      await shell.trashItem(videoPath(id));
      await shell.trashItem(jsonPath(id));
    },

    async summary(id: string, summary: string) {
      if (!isRecordingId(id)) throw Error("无效记录");
      const file = jsonPath(id);
      const data = JSON.parse(await fs.readFile(file, "utf8")) as Recording;
      await fs.writeFile(file, JSON.stringify({ ...data, summary }));
    },
  };
}

export type RecordingsStore = ReturnType<typeof createRecordings>;
