import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function readPackageJson(root = repoRoot) {
  return JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
}

export async function readAppVersion(root = repoRoot) {
  const pkg = await readPackageJson(root);
  if (typeof pkg.version !== "string" || !pkg.version.trim()) {
    throw new Error("package.json 缺少有效的 version 字段");
  }
  return pkg.version.trim();
}

export async function readAppMeta(root = repoRoot) {
  const pkg = await readPackageJson(root);
  const version = await readAppVersion(root);
  const productName =
    typeof pkg.productName === "string" && pkg.productName.trim()
      ? pkg.productName.trim()
      : "Lie to Me";
  return { pkg, version, productName };
}
