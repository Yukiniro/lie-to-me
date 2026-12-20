import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";

const archive = "release/Lie-to-Me-source.zip";
await mkdir("release", { recursive: true });
execFileSync(
  "tar.exe",
  [
    "-a",
    "-cf",
    archive,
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
    "desktop",
    "public",
    "scripts",
    "src",
    "worker",
    "models/LICENSE",
    "models/model.int8.onnx",
    "models/tokens.txt",
    "models/vad.onnx",
    "tests/input",
    "tests/environment.cjs",
    "tests/interview.test.js",
    "tests/desktop.test.mjs",
    "tsconfig.json",
    "tsconfig.desktop.json",
    "shared",
    "tests/sites-worker.test.mjs",
  ],
  { stdio: "inherit" },
);
console.log(archive);
