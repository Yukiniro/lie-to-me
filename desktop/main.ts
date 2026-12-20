import { app, BrowserWindow, ipcMain, protocol, net, shell, session, dialog } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { inspectReadiness, say, voice, type VoiceEngine } from "./speech";
import { createRecordings } from "./recordings";
import * as codex from "./codex";
import type { CodexClient } from "./codex";
import { interviewOrigin, resolveInterviewTarget } from "./protocol";
import {
  INTERVIEW_END_CHANNEL,
  type Brief,
  type FinishRecording,
  type InterviewHandler,
  type InterviewMethod,
  type ReadinessResult,
} from "../shared/interview";

const load = createRequire(__filename);
const test = !app.isPackaged && process.argv.includes("--integration");
const root = path.join(__dirname, "../dist/client");
const storage = test
  ? path.resolve("tests/runtime/recordings")
  : path.join(app.getPath("videos"), "Lie to Me");
const recordings = createRecordings(storage, shell);
let win: BrowserWindow | undefined,
  recognizer: VoiceEngine | undefined,
  client: CodexClient | null = null,
  assistant = false;

protocol.registerSchemesAsPrivileged([
  {
    scheme: "interview",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);
if (test) load("../tests/environment.cjs").setup(app);

async function serve(req: Request) {
  const resolved = resolveInterviewTarget(req.url, root);
  if (!resolved.allowed) return new Response("", { status: 403 });
  const target = resolved.kind === "recording" ? recordings.videoPath(resolved.id) : resolved.file;
  return net.fetch(pathToFileURL(target).href, { headers: req.headers });
}

function bind<M extends InterviewMethod>(name: M, fn: InterviewHandler<M>) {
  ipcMain.handle(name, ({ senderFrame }, ...args) => {
    if (senderFrame !== win!.webContents.mainFrame || !senderFrame.url.startsWith(interviewOrigin))
      throw Error("拒绝请求");
    return fn(...(args as Parameters<InterviewHandler<M>>));
  });
}

function disconnect() {
  client?.close();
  client = null;
  assistant = false;
}

async function connect() {
  const cwd = path.join(app.getPath("userData"), "interview");
  await fs.mkdir(cwd, { recursive: true });
  return codex.connect(cwd);
}

bind("ready", (): Promise<ReadinessResult> => inspectReadiness());
bind("prepare", async (enabled) => {
  disconnect();
  const readiness = await inspectReadiness();
  if (!readiness.ok) throw Error(readiness.issues.map((issue) => issue.message).join(" "));
  if (enabled === true) {
    try {
      client = await connect();
      assistant = true;
    } catch {
      client = null;
      assistant = false;
    }
  }
  recognizer ??= await voice();
  await recognizer.finish();
  return assistant;
});
bind("speak", (text) => say(text));
bind("samples", (samples) => recognizer!.input(samples));
bind("flush", () => recognizer!.finish());
bind("disconnect", disconnect);
bind("ask", async (records: Brief[], review: boolean) => {
  if (!assistant) throw Error("未启用 Codex");
  client ??= await connect();
  const current = client;
  try {
    const r = await current.ask(records.slice(-24), review, review ? 60000 : 20000);
    const result =
      (review ? (r.summary ?? r["总结"]) : (r.question ?? r["追问"])) ?? Object.values(r)[0];
    if (typeof result !== "string" || !result.trim() || (!review && result.length > 38))
      throw Error("内容格式异常");
    return result.trim();
  } catch (e) {
    current.close();
    if (current === client) client = null;
    throw e;
  }
});
bind("cancel", () => {
  client?.close();
  client = null;
});
bind("begin", recordings.begin);
bind("write", recordings.write);
bind("finish", (data: FinishRecording) => recordings.finish(data));
bind("history", recordings.history);
bind("reveal", recordings.reveal);
bind("remove", recordings.remove);
bind("summary", recordings.summary);

app.whenReady().then(async () => {
  protocol.handle("interview", serve);
  session.defaultSession.setPermissionRequestHandler((wc, type, answer) =>
    answer(wc === win?.webContents && wc.getURL().startsWith(interviewOrigin) && type === "media"),
  );
  session.defaultSession.setPermissionCheckHandler(
    (wc, type) => wc === win?.webContents && type === "media",
  );
  win = new BrowserWindow({
    title: "Lie to Me",
    width: 1280,
    height: 900,
    minWidth: 780,
    minHeight: 590,
    useContentSize: true,
    backgroundColor: "#fff",
    autoHideMenuBar: true,
    icon: path.join(root, "eye.png"),
    show: !test,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      preload: path.join(__dirname, "bridge.cjs"),
    },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("before-input-event", (e, k) => {
    if (k.key === "F5" || (k.control && k.key.toLowerCase() === "r")) e.preventDefault();
  });
  win.on("close", (e) => {
    if (!recordings.isRecording() || test) return;
    e.preventDefault();
    if (
      dialog.showMessageBoxSync(win!, {
        type: "question",
        buttons: ["继续访谈", "结束并保存"],
        message: "访谈正在录制",
        cancelId: 0,
      }) === 1
    )
      win!.webContents.send(INTERVIEW_END_CHANNEL);
  });
  if (test) load("../tests/environment.cjs").run(win, app);
  await win.loadURL(interviewOrigin);
});
app.on("window-all-closed", () => {
  disconnect();
  app.quit();
});
