import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readAppVersion, readPackageJson, repoRoot } from "../scripts/app-meta.mjs";
import {
  checkModel,
  inspectModel,
  LFS_POINTER_PREFIX,
  MIN_MODEL_BYTES,
} from "../scripts/check-model.mjs";
import { sherpaPlatformPackage } from "../scripts/package.mjs";
import { collectSourceFiles, createSourceArchive, SOURCE_ENTRIES } from "../scripts/source.mjs";
import { collectFiles, listZipEntries, writeZip } from "../scripts/zip.mjs";

const pointerText = `${LFS_POINTER_PREFIX}\noid sha256:abc\nsize 239233841\n`;

test("Git LFS 占位指针会被拒绝，并提示 git lfs pull", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-lfs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pointer = join(dir, "model.int8.onnx");
  await writeFile(pointer, pointerText);
  const inspected = await inspectModel(pointer);
  assert.equal(inspected.ok, false);
  assert.equal(inspected.reason, "lfs-pointer");
  await assert.rejects(() => checkModel(pointer), /git lfs pull/);
});

test("完整二进制模型通过体积与文件头校验", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-model-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const model = join(dir, "model.int8.onnx");
  await writeFile(model, Buffer.alloc(MIN_MODEL_BYTES + 1, 7));
  const result = await checkModel(model);
  assert.equal(result.ok, true);
  assert.equal(result.size, MIN_MODEL_BYTES + 1);
});

test("过小文件即使不是 LFS 指针也不能当作完整模型", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-small-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const model = join(dir, "model.int8.onnx");
  await writeFile(model, Buffer.from("not-a-real-onnx"));
  await assert.rejects(() => checkModel(model), /git lfs pull/);
});

test("应用版本号只从 package.json 读取", async () => {
  const pkg = await readPackageJson();
  const version = await readAppVersion();
  assert.equal(version, pkg.version);
  const packager = await readFile(join(repoRoot, "scripts/package.mjs"), "utf8");
  assert.match(packager, /readAppMeta/);
  assert.doesNotMatch(packager, /"file-version":\s*"1\.0\.0"/);
  assert.doesNotMatch(packager, /"product-version":\s*"1\.0\.0"/);
});

test("按当前平台选择 sherpa-onnx 原生包", () => {
  assert.equal(sherpaPlatformPackage("win32", "x64"), "sherpa-onnx-win-x64");
  assert.equal(sherpaPlatformPackage("darwin", "arm64"), "sherpa-onnx-darwin-arm64");
  assert.equal(sherpaPlatformPackage("darwin", "x64"), "sherpa-onnx-darwin-x64");
  assert.equal(sherpaPlatformPackage("linux", "x64"), "sherpa-onnx-linux-x64");
  assert.equal(
    sherpaPlatformPackage(),
    `sherpa-onnx-${process.platform === "win32" ? "win" : process.platform}-${process.arch}`,
  );
});

test("跨平台 zip 可在当前系统创建并列出源码条目", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-zip-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "shared"), { recursive: true });
  await mkdir(join(dir, "desktop"), { recursive: true });
  await writeFile(join(dir, "shared", "interview.ts"), "export {}\n");
  await writeFile(join(dir, "desktop", "main.ts"), "export {}\n");
  const files = await collectFiles(dir, ["shared", "desktop"]);
  const archive = join(dir, "sample.zip");
  await writeZip(archive, files);
  const names = listZipEntries(await readFile(archive));
  assert.deepEqual(names.sort(), ["desktop/main.ts", "shared/interview.ts"]);
});

test("源码归档清单包含 shared、desktop TypeScript、src、models 与 tests", async () => {
  assert.ok(SOURCE_ENTRIES.includes("shared"));
  assert.ok(SOURCE_ENTRIES.includes("desktop"));
  assert.ok(SOURCE_ENTRIES.includes("src"));
  assert.ok(SOURCE_ENTRIES.includes("models/model.int8.onnx"));
  assert.ok(SOURCE_ENTRIES.includes("tests"));
  const files = await collectSourceFiles();
  const names = files.map((file) => file.relative);
  for (const required of [
    "shared/interview.ts",
    "desktop/main.ts",
    "desktop/recordings.ts",
    "src/App.tsx",
    "models/tokens.txt",
    "tests/layout.test.js",
    "tests/packaging.test.mjs",
    "scripts/source.mjs",
    "scripts/package.mjs",
  ]) {
    assert.ok(names.includes(required), required);
  }
  assert.equal(
    names.some((name) => name.startsWith("desktop/") && name.endsWith(".cjs")),
    false,
  );
});

test("源码 zip：模型为指针时失败，模型完整时生成归档", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "lie-to-me-source-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const model = join(repoRoot, "models", "model.int8.onnx");
  const inspected = await inspectModel(model);
  if (!inspected.ok) {
    await assert.rejects(
      () => createSourceArchive({ archive: join(dir, "out.zip") }),
      /git lfs pull/,
    );
    return;
  }
  const archive = join(dir, "Lie-to-Me-source.zip");
  const result = await createSourceArchive({ archive });
  const names = listZipEntries(await readFile(result.archive));
  for (const required of [
    "shared/interview.ts",
    "desktop/main.ts",
    "src/main.tsx",
    "models/model.int8.onnx",
    "tests/interview.test.js",
  ]) {
    assert.ok(names.includes(required), required);
  }
});
