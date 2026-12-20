import {
  cp,
  mkdir,
  copyFile,
  rename,
  readFile,
  writeFile,
  rm,
  access,
  chmod,
} from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readAppMeta, repoRoot } from "./app-meta.mjs";
import { checkModel } from "./check-model.mjs";

const require = createRequire(import.meta.url);

export function sherpaPlatformPackage(platform = process.platform, arch = process.arch) {
  const osName = platform === "win32" ? "win" : platform;
  const name = `sherpa-onnx-${osName}-${arch}`;
  const supported = new Set([
    "sherpa-onnx-win-x64",
    "sherpa-onnx-win-ia32",
    "sherpa-onnx-win-arm64",
    "sherpa-onnx-darwin-x64",
    "sherpa-onnx-darwin-arm64",
    "sherpa-onnx-linux-x64",
    "sherpa-onnx-linux-arm64",
  ]);
  if (!supported.has(name)) {
    throw new Error(`当前平台没有可用的 sherpa-onnx 原生包：${platform}-${arch}`);
  }
  return name;
}

export function electronDistRoot(electronBinary = require("electron")) {
  if (process.platform === "darwin") {
    return path.resolve(path.dirname(electronBinary), "../../..");
  }
  return path.dirname(electronBinary);
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function copyAppPayload(appDir, nativePackage) {
  await mkdir(path.join(appDir, "models"), { recursive: true });
  for (const dir of [
    "desktop",
    "dist/client",
    "node_modules/sherpa-onnx-node",
    `node_modules/${nativePackage}`,
  ]) {
    const from = path.join(repoRoot, dir);
    if (!(await exists(from))) {
      throw new Error(`打包缺少目录：${dir}。请先执行 npm run build，并确认已安装对应平台依赖。`);
    }
    await cp(from, path.join(appDir, dir), { recursive: true });
  }
  for (const name of ["LICENSE", "model.int8.onnx", "tokens.txt", "vad.onnx"]) {
    await copyFile(path.join(repoRoot, "models", name), path.join(appDir, "models", name));
  }
  await copyFile(path.join(repoRoot, "package.json"), path.join(appDir, "package.json"));
  for (const pkg of ["react", "react-dom", "@phosphor-icons/react"]) {
    const licence = await readFile(path.join(repoRoot, "node_modules", pkg, "LICENSE"));
    await writeFile(path.join(appDir, pkg.replaceAll("/", "-") + "-LICENSE"), licence);
  }
  for (const name of ["NOTICE", "LICENSE"]) {
    await copyFile(
      path.join(repoRoot, "node_modules/@mediapipe/tasks-vision", name),
      path.join(appDir, "mediapipe-" + name),
    );
  }
}

function replacePlistString(xml, key, value) {
  const pattern = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`);
  if (pattern.test(xml)) return xml.replace(pattern, `$1${value}$2`);
  return xml.replace("</dict>", `  <key>${key}</key>\n  <string>${value}</string>\n</dict>`);
}

async function updatePlist(plistPath, fields) {
  let xml = await readFile(plistPath, "utf8");
  for (const [key, value] of Object.entries(fields)) {
    xml = replacePlistString(xml, key, value);
  }
  await writeFile(plistPath, xml);
}

async function packageWindows(releaseRoot, productName, version) {
  const dist = electronDistRoot();
  const out = path.join(releaseRoot, productName);
  const app = path.join(out, "resources", "app");
  const exe = path.join(out, `${productName}.exe`);
  await rm(out, { recursive: true, force: true });
  await mkdir(app, { recursive: true });
  await cp(dist, out, {
    recursive: true,
    filter: (src) => !src.endsWith("default_app.asar"),
  });
  await rename(path.join(out, "electron.exe"), exe);
  const werFrom = path.join(out, "electron_wer.dll");
  if (await exists(werFrom)) {
    await rename(werFrom, path.join(out, `${productName}_wer.dll`));
  }
  const { rcedit } = await import("rcedit");
  await rcedit(exe, {
    icon: path.join(repoRoot, "desktop/eye.ico"),
    "version-string": {
      ProductName: productName,
      FileDescription: productName,
      OriginalFilename: `${productName}.exe`,
      InternalName: productName,
    },
    "file-version": version,
    "product-version": version,
  });
  return { out, app, launch: exe };
}

async function packageLinux(releaseRoot, productName) {
  const dist = electronDistRoot();
  const out = path.join(releaseRoot, productName);
  const app = path.join(out, "resources", "app");
  const binary = path.join(out, productName);
  await rm(out, { recursive: true, force: true });
  await mkdir(app, { recursive: true });
  await cp(dist, out, {
    recursive: true,
    filter: (src) => !src.endsWith("default_app.asar"),
  });
  await rename(path.join(out, "electron"), binary);
  await chmod(binary, 0o755);
  return { out, app, launch: binary };
}

async function packageDarwin(releaseRoot, productName, version) {
  const electronBinary = require("electron");
  const sourceApp = path.resolve(path.dirname(electronBinary), "../..");
  const out = path.join(releaseRoot, `${productName}.app`);
  const app = path.join(out, "Contents", "Resources", "app");
  const executable = path.join(out, "Contents", "MacOS", productName);
  await rm(out, { recursive: true, force: true });
  await cp(sourceApp, out, {
    recursive: true,
    filter: (src) => !src.endsWith("default_app.asar"),
  });
  await mkdir(app, { recursive: true });
  const defaultAsar = path.join(out, "Contents", "Resources", "default_app.asar");
  if (await exists(defaultAsar)) await rm(defaultAsar, { force: true });
  await rename(path.join(out, "Contents", "MacOS", "Electron"), executable);
  await chmod(executable, 0o755);
  const bundleId = "com.yukiniro.lie-to-me";
  await updatePlist(path.join(out, "Contents", "Info.plist"), {
    CFBundleDisplayName: productName,
    CFBundleName: productName,
    CFBundleIdentifier: bundleId,
    CFBundleExecutable: productName,
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
  });
  return { out, app, launch: out };
}

export async function packageApp({
  releaseRoot = path.resolve(repoRoot, process.argv[2] || "release"),
} = {}) {
  await checkModel();
  const { version, productName } = await readAppMeta();
  const nativePackage = sherpaPlatformPackage();
  if (!(await exists(path.join(repoRoot, "desktop", "main.cjs")))) {
    throw new Error("缺少 desktop/main.cjs。请先执行 npm run build 编译桌面端 TypeScript。");
  }
  await mkdir(releaseRoot, { recursive: true });

  let packaged;
  if (process.platform === "win32")
    packaged = await packageWindows(releaseRoot, productName, version);
  else if (process.platform === "darwin")
    packaged = await packageDarwin(releaseRoot, productName, version);
  else if (process.platform === "linux") packaged = await packageLinux(releaseRoot, productName);
  else throw new Error(`暂不支持的打包平台：${process.platform}`);

  await copyAppPayload(packaged.app, nativePackage);
  const packedModel = path.join(packaged.app, "models", "model.int8.onnx");
  await checkModel(packedModel);
  return { ...packaged, version, productName, nativePackage };
}

const invokedDirectly =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  try {
    const result = await packageApp();
    console.log(result.launch);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
