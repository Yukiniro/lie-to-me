import { open, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { repoRoot } from "./app-meta.mjs";

export const LFS_POINTER_PREFIX = "version https://git-lfs.github.com/spec/v1";
export const MIN_MODEL_BYTES = 1024 * 1024;
export const DEFAULT_MODEL_PATH = path.join(repoRoot, "models", "model.int8.onnx");

function lfsHelp(detail) {
  return [
    detail,
    "请先安装 Git LFS，然后在项目根目录执行：",
    "  git lfs pull",
    "确认 models/model.int8.onnx 为完整二进制模型后再重新打包。",
  ].join("\n");
}

export async function inspectModel(filePath = DEFAULT_MODEL_PATH) {
  let info;
  try {
    info = await stat(filePath);
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return {
        ok: false,
        reason: "missing",
        path: filePath,
        size: 0,
        message: lfsHelp(`找不到语音模型文件：${filePath}`),
      };
    }
    throw error;
  }

  if (!info.isFile()) {
    return {
      ok: false,
      reason: "missing",
      path: filePath,
      size: info.size,
      message: lfsHelp(`语音模型路径不是文件：${filePath}`),
    };
  }

  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(Math.min(info.size, 128));
    if (header.length) await handle.read(header, 0, header.length, 0);
    const prefix = header.toString("utf8");
    if (prefix.startsWith(LFS_POINTER_PREFIX)) {
      return {
        ok: false,
        reason: "lfs-pointer",
        path: filePath,
        size: info.size,
        message: lfsHelp(
          `语音模型 ${filePath} 仍是 Git LFS 占位指针（${info.size} 字节），不能打包损坏模型。`,
        ),
      };
    }
  } finally {
    await handle.close();
  }

  if (info.size <= MIN_MODEL_BYTES) {
    return {
      ok: false,
      reason: "too-small",
      path: filePath,
      size: info.size,
      message: lfsHelp(
        `语音模型 ${filePath} 体积过小（${info.size} 字节，需要大于 ${MIN_MODEL_BYTES} 字节）。`,
      ),
    };
  }

  return { ok: true, reason: "ok", path: filePath, size: info.size, message: "" };
}

export async function checkModel(filePath = DEFAULT_MODEL_PATH) {
  const result = await inspectModel(filePath);
  if (!result.ok) {
    const error = new Error(result.message);
    error.code = result.reason;
    throw error;
  }
  return result;
}

const invokedDirectly =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  const target = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_MODEL_PATH;
  try {
    const result = await checkModel(target);
    console.log(`语音模型校验通过：${result.path}（${result.size} 字节）`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
