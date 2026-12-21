import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { repoRoot } from "../scripts/app-meta.mjs";
import {
  electronBinaryName,
  ensureElectron,
  inspectElectron,
  inspectNodeVersion,
} from "../scripts/ensure-electron.mjs";

async function makeRoot(t) {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-electron-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("Linux、Windows 与 macOS 使用各自的 Electron 二进制名", () => {
  assert.equal(electronBinaryName("linux"), "electron");
  assert.equal(electronBinaryName("win32"), "electron.exe");
  assert.equal(electronBinaryName("darwin"), "Electron.app/Contents/MacOS/Electron");
});

test("Node 主版本低于 24 时检查失败", () => {
  const result = inspectNodeVersion("22.24.0");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "node-version");
  assert.match(result.message, /Node\.js 24/);
});

test("Node 24 通过版本检查", () => {
  const result = inspectNodeVersion("24.22.2");
  assert.equal(result.ok, true);
});

test("缺少 electron 软件包时提示先 npm ci", async (t) => {
  const root = await makeRoot(t);
  const result = inspectElectron(root, "linux");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing-package");
  assert.match(result.message, /npm ci/);
});

test("有软件包但缺少 path.txt 时判定二进制未下载", async (t) => {
  const root = await makeRoot(t);
  await mkdir(join(root, "node_modules", "electron"), { recursive: true });
  const result = inspectElectron(root, "linux");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing-path-txt");
  assert.match(result.message, /npm ci 后不会自动下载/);
});

test("path.txt 存在但 Linux 二进制缺失时给出补装命令", async (t) => {
  const root = await makeRoot(t);
  const electronDir = join(root, "node_modules", "electron");
  await mkdir(join(electronDir, "dist"), { recursive: true });
  await writeFile(join(electronDir, "path.txt"), "electron\n");
  const result = inspectElectron(root, "linux");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing-binary");
  assert.equal(result.binaryPath, join(electronDir, "dist", "electron"));
  assert.match(result.message, /node_modules\/electron\/install\.js/);
});

test("path.txt 与二进制齐全时检查通过", async (t) => {
  const root = await makeRoot(t);
  const electronDir = join(root, "node_modules", "electron");
  const binary = join(electronDir, "dist", "electron");
  await mkdir(join(electronDir, "dist"), { recursive: true });
  await writeFile(join(electronDir, "path.txt"), "electron\n");
  await writeFile(binary, "fake-electron");
  const result = inspectElectron(root, "linux");
  assert.equal(result.ok, true);
  assert.equal(result.binaryPath, binary);
});

test("--check 在二进制缺失时失败且不尝试下载", async (t) => {
  const root = await makeRoot(t);
  await mkdir(join(root, "node_modules", "electron"), { recursive: true });
  await writeFile(join(root, "node_modules", "electron", "path.txt"), "electron\n");
  const result = ensureElectron({
    root,
    repair: false,
    platform: "linux",
    version: "24.22.2",
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing-binary");
});

test("命令行 --check 读取独立根目录", async (t) => {
  const root = await makeRoot(t);
  const electronDir = join(root, "node_modules", "electron");
  await mkdir(join(electronDir, "dist"), { recursive: true });
  await writeFile(join(electronDir, "path.txt"), "electron\n");
  await writeFile(join(electronDir, "dist", "electron"), "fake-electron");
  const ran = spawnSync(
    process.execPath,
    [join(repoRoot, "scripts", "ensure-electron.mjs"), "--check", "--root", root],
    { encoding: "utf8" },
  );
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /Electron 43 二进制就绪/);
});
