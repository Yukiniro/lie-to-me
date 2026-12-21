import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { repoRoot } from "./app-meta.mjs";

export const MIN_NODE_MAJOR = 24;

export function electronBinaryName(platform = process.platform) {
  switch (platform) {
    case "darwin":
      return "Electron.app/Contents/MacOS/Electron";
    case "win32":
      return "electron.exe";
    default:
      return "electron";
  }
}

export function inspectNodeVersion(version = process.versions.node) {
  const major = Number(String(version).split(".")[0]);
  if (!Number.isInteger(major) || major < MIN_NODE_MAJOR) {
    return {
      ok: false,
      reason: "node-version",
      version,
      message: [
        `当前 Node 为 ${version}，需要 Node.js 24 与 npm 11。`,
        "请按 docs/verification.md 把 Node 24 加入 PATH 后重试。",
      ].join("\n"),
    };
  }
  return { ok: true, reason: "ok", version, message: "" };
}

function missingPackage(electronDir) {
  return {
    ok: false,
    reason: "missing-package",
    path: electronDir,
    binaryPath: "",
    pathTxt: "",
    message: [`找不到 Electron 软件包：${electronDir}`, "请先确认 Node 24 后执行 npm ci。"].join(
      "\n",
    ),
  };
}

export function inspectElectron(root = repoRoot, platform = process.platform) {
  const electronDir = path.join(root, "node_modules", "electron");
  const pathTxtFile = path.join(electronDir, "path.txt");
  const expectedName = electronBinaryName(platform);

  if (!existsSync(electronDir) || !statSync(electronDir).isDirectory()) {
    return missingPackage(electronDir);
  }

  if (!existsSync(pathTxtFile)) {
    return {
      ok: false,
      reason: "missing-path-txt",
      path: pathTxtFile,
      binaryPath: path.join(electronDir, "dist", expectedName),
      pathTxt: "",
      message: [
        `找不到 ${pathTxtFile}。Electron 43 在 npm ci 后不会自动下载二进制。`,
        "请执行：node scripts/ensure-electron.mjs",
      ].join("\n"),
    };
  }

  const pathTxt = readFileSync(pathTxtFile, "utf8").trim();
  const binaryPath = path.join(electronDir, "dist", pathTxt || expectedName);
  if (!pathTxt || !existsSync(binaryPath) || !statSync(binaryPath).isFile()) {
    return {
      ok: false,
      reason: "missing-binary",
      path: binaryPath,
      binaryPath,
      pathTxt,
      message: [
        `找不到 Electron 43 二进制：${binaryPath}`,
        pathTxt ? `path.txt 当前为 ${pathTxt}` : "path.txt 为空",
        "请取消 ELECTRON_SKIP_BINARY_DOWNLOAD 后执行：",
        "  node scripts/ensure-electron.mjs",
        "或：node node_modules/electron/install.js",
      ].join("\n"),
    };
  }

  return {
    ok: true,
    reason: "ok",
    path: binaryPath,
    binaryPath,
    pathTxt,
    message: "",
  };
}

function repairEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_SKIP_BINARY_DOWNLOAD;
  return env;
}

export function ensureElectron({
  root = repoRoot,
  repair = true,
  platform = process.platform,
  version = process.versions.node,
} = {}) {
  const node = inspectNodeVersion(version);
  if (!node.ok) return node;

  let inspected = inspectElectron(root, platform);
  if (inspected.ok || !repair) return inspected;

  const installJs = path.join(root, "node_modules", "electron", "install.js");
  if (!existsSync(installJs)) {
    return inspected.reason === "missing-package"
      ? inspected
      : missingPackage(path.dirname(installJs));
  }

  const result = spawnSync(process.execPath, [installJs], {
    cwd: root,
    stdio: "inherit",
    env: repairEnv(),
  });
  if (result.status !== 0) {
    return {
      ...inspected,
      ok: false,
      reason: "install-failed",
      message: [
        inspected.message,
        "Electron 二进制补装失败。可删除 node_modules/electron 后重新执行 npm ci，再运行：",
        "  node node_modules/electron/install.js",
      ].join("\n"),
    };
  }

  inspected = inspectElectron(root, platform);
  if (!inspected.ok) {
    return {
      ...inspected,
      message: [
        inspected.message,
        "补装后仍未找到二进制。请检查网络，或删除 node_modules 后重新 npm ci。",
      ].join("\n"),
    };
  }
  return inspected;
}

function parseArgs(argv) {
  const options = { check: false, root: repoRoot };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") {
      options.check = true;
      continue;
    }
    if (arg === "--root") {
      options.root = path.resolve(argv[i + 1] || "");
      i += 1;
    }
  }
  return options;
}

const invokedDirectly =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  const options = parseArgs(process.argv.slice(2));
  const result = ensureElectron({ root: options.root, repair: !options.check });
  if (!result.ok) {
    console.error(result.message);
    process.exitCode = 1;
  } else if (result.binaryPath) {
    console.log(`Electron 43 二进制就绪：${result.binaryPath}`);
  } else {
    console.log(`Node ${result.version} 可用`);
  }
}
