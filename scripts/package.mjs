import { cp, mkdir, copyFile, rename, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { rcedit } from "rcedit";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const dist = path.dirname(require("electron"));
const out = path.resolve(process.argv[2] || "release", "Lie to Me");
const app = path.join(out, "resources", "app");
const exe = path.join(out, "Lie to Me.exe");
await mkdir(app, { recursive: true });
await cp(dist, out, {
  recursive: true,
  filter: (src) => !src.endsWith("default_app.asar"),
});
await rename(path.join(out, "electron.exe"), exe);
await rcedit(exe, {
  icon: "desktop/eye.ico",
  "version-string": {
    ProductName: "Lie to Me",
    FileDescription: "Lie to Me",
    OriginalFilename: "Lie to Me.exe",
    InternalName: "Lie to Me",
  },
  "file-version": "1.0.0",
  "product-version": "1.0.0",
});
for (const dir of [
  "desktop",
  "dist/client",
  "node_modules/sherpa-onnx-node",
  "node_modules/sherpa-onnx-win-x64",
]) {
  await cp(dir, path.join(app, dir), { recursive: true });
}
await mkdir(path.join(app, "models"), { recursive: true });
for (const name of ["LICENSE", "model.int8.onnx", "tokens.txt", "vad.onnx"])
  await copyFile("models/" + name, path.join(app, "models", name));
await copyFile("package.json", path.join(app, "package.json"));
for (const pkg of ["react", "react-dom", "@phosphor-icons/react"]) {
  const licence = await readFile("node_modules/" + pkg + "/LICENSE");
  await writeFile(path.join(app, pkg.replaceAll("/", "-") + "-LICENSE"), licence);
}
for (const name of ["NOTICE", "LICENSE"])
  await copyFile(
    "node_modules/@mediapipe/tasks-vision/" + name,
    path.join(app, "mediapipe-" + name),
  );
console.log(exe);
