const { contextBridge, ipcRenderer } = require("electron");
const api = {};
for (const m of [
  "cancel",
  "prepare",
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
]) {
  api[m] = (...args) => ipcRenderer.invoke(m, ...args);
}
ipcRenderer.on("end", () => window.dispatchEvent(new Event("end-interview")));
contextBridge.exposeInMainWorld("interview", api);
