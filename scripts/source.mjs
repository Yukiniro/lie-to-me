import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { repoRoot } from "./app-meta.mjs";
import { checkModel } from "./check-model.mjs";
import { collectFiles, writeZip } from "./zip.mjs";

export const SOURCE_ARCHIVE = "release/Lie-to-Me-source.zip";

export const SOURCE_ENTRIES = [
  ".gitattributes",
  ".gitignore",
  ".npmrc",
  ".openai/hosting.json",
  ".oxfmtrc.json",
  ".oxlintrc.json",
  "AGENTS.md",
  "README.md",
  "docs",
  "index.html",
  "package.json",
  "package-lock.json",
  "vite.config.mjs",
  "tsconfig.json",
  "tsconfig.desktop.json",
  "desktop",
  "shared",
  "public",
  "scripts",
  "src",
  "worker",
  "models/LICENSE",
  "models/model.int8.onnx",
  "models/tokens.txt",
  "models/vad.onnx",
  "tests",
  ".github",
];

function skipSourcePath(relative) {
  if (relative === "tests/runtime" || relative.startsWith("tests/runtime/")) return true;
  if (relative.startsWith("desktop/") && relative.endsWith(".cjs")) return true;
  if (relative.endsWith(".log")) return true;
  return false;
}

export async function collectSourceFiles(root = repoRoot) {
  const existing = [];
  for (const entry of SOURCE_ENTRIES) {
    try {
      await stat(path.join(root, entry));
      existing.push(entry);
    } catch (error) {
      if (error && error.code === "ENOENT") {
        if (entry === ".github") continue;
        throw new Error(`源码归档缺少必要路径：${entry}`);
      }
      throw error;
    }
  }
  return collectFiles(root, existing, { skip: skipSourcePath });
}

export async function createSourceArchive({
  root = repoRoot,
  archive = path.join(root, SOURCE_ARCHIVE),
  modelPath = path.join(root, "models", "model.int8.onnx"),
} = {}) {
  await checkModel(modelPath);
  const files = await collectSourceFiles(root);
  await mkdir(path.dirname(archive), { recursive: true });
  await rm(archive, { force: true });
  await writeZip(archive, files);
  return { archive, files: files.map((file) => file.relative) };
}

const invokedDirectly =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  try {
    const result = await createSourceArchive();
    console.log(result.archive);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
