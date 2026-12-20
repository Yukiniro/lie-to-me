import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const compileRoot = path.join(root, "dist", "desktop-compile");
const compileDir = path.join(compileRoot, "desktop");
const desktopDir = path.join(root, "desktop");
const expected = [
  "main",
  "bridge",
  "speech",
  "codex",
  "recordings",
  "protocol",
  "interview-contract",
];

function assertSandboxedPreload(code) {
  if (/require\((['"])\.\//.test(code)) {
    throw new Error("sandboxed preload bridge.cjs cannot require local files");
  }
}

function rewriteRequires(code) {
  return code
    .replace(
      /\brequire\((['"])\.\.\/shared\/interview(?:\.cjs|\.js)?\1\)/g,
      'require("./interview-contract.cjs")',
    )
    .replace(/\brequire\((['"])(\.[^'"]+)\1\)/g, (full, quote, spec) => {
      if (spec.endsWith(".cjs") || spec.endsWith(".json") || spec.endsWith(".node")) return full;
      if (spec.endsWith(".js")) return `require(${quote}${spec.slice(0, -3)}.cjs${quote})`;
      return `require(${quote}${spec}.cjs${quote})`;
    });
}

await rm(compileRoot, { recursive: true, force: true });
execFileSync(
  process.execPath,
  [path.join(root, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.desktop.json"],
  {
    cwd: root,
    stdio: "inherit",
  },
);

await mkdir(desktopDir, { recursive: true });
const emitted = (await readdir(compileDir)).filter((name) => name.endsWith(".js"));
for (const name of emitted) {
  const code = rewriteRequires(await readFile(path.join(compileDir, name), "utf8"));
  if (name === "bridge.js") assertSandboxedPreload(code);
  await writeFile(path.join(desktopDir, name.replace(/\.js$/, ".cjs")), code);
}

const shared = rewriteRequires(
  await readFile(path.join(compileRoot, "shared", "interview.js"), "utf8"),
);
await writeFile(path.join(desktopDir, "interview-contract.cjs"), shared);

for (const name of expected) {
  await readFile(path.join(desktopDir, `${name}.cjs`));
}

console.log(
  "desktop TypeScript compiled to",
  expected.map((name) => `desktop/${name}.cjs`).join(", "),
);
