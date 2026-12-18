const { app, BrowserWindow, ipcMain, protocol, net, shell, session, dialog } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { say, voice } = require("./speech.cjs");
const { createRecordings } = require("./recordings.cjs");
const codex = require("./codex.cjs");
const test = !app.isPackaged && process.argv.includes("--integration");
const root = path.join(__dirname, "../dist/client");
const storage = test
  ? path.resolve("tests/runtime/recordings")
  : path.join(app.getPath("videos"), "Lie to Me");
const recordings = createRecordings(storage, shell);
let win,
  recognizer,
  client,
  assistant = false;
const origin = "interview://local/";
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
if (test) require("../tests/environment.cjs").setup(app);
async function serve(req) {
  const url = new URL(req.url);
  const file = decodeURIComponent(url.pathname.slice(1)) || "index.html";
  const clip = /^recordings\/(\d{13})\.webm$/.exec(file);
  const local = path.resolve(root, file);
  if (url.host !== "local" || (!clip && !local.startsWith(root + path.sep)))
    return new Response("", { status: 403 });
  const target = clip ? recordings.videoPath(clip[1]) : local;
  return net.fetch(pathToFileURL(target).href, { headers: req.headers });
}
function bind(name, fn) {
  ipcMain.handle(name, ({ senderFrame }, ...args) => {
    if (senderFrame !== win.webContents.mainFrame || !senderFrame.url.startsWith(origin))
      throw Error("拒绝请求");
    return fn(...args);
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
bind("prepare", async (enabled) => {
  disconnect();
  assistant = enabled === true;
  if (assistant) client = await connect();
  recognizer ??= await voice();
  await recognizer.finish();
});
bind("speak", say);
bind("samples", (samples) => recognizer.input(samples));
bind("flush", () => recognizer.finish());
bind("disconnect", disconnect);
bind("ask", async (records, review) => {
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
bind("finish", recordings.finish);
bind("history", recordings.history);
bind("reveal", recordings.reveal);
bind("remove", recordings.remove);
bind("summary", recordings.summary);
app.whenReady().then(async () => {
  protocol.handle("interview", serve);
  session.defaultSession.setPermissionRequestHandler((wc, type, answer) =>
    answer(wc === win?.webContents && wc.getURL().startsWith(origin) && type === "media"),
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
      dialog.showMessageBoxSync(win, {
        type: "question",
        buttons: ["继续访谈", "结束并保存"],
        message: "访谈正在录制",
        cancelId: 0,
      }) === 1
    )
      win.webContents.send("end");
  });
  if (test) require("../tests/environment.cjs").run(win, app);
  await win.loadURL(origin);
});
app.on("window-all-closed", () => {
  disconnect();
  app.quit();
});
