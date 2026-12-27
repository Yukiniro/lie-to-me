import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = path.join(root, "tests", "runtime");
const port = 4173;
const origin = `http://127.0.0.1:${port}`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* retry */
    }
    await wait(200);
  }
  throw new Error("预览服务未能在时限内启动");
}

async function main() {
  await mkdir(runtime, { recursive: true });
  const preview = spawn(
    process.execPath,
    [
      path.join(root, "node_modules", "vite", "bin", "vite.js"),
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { cwd: root, stdio: "pipe" },
  );
  let previewLog = "";
  preview.stdout.on("data", (chunk) => {
    previewLog += chunk;
  });
  preview.stderr.on("data", (chunk) => {
    previewLog += chunk;
  });

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-video-capture=${path.join(root, "tests", "input", "test.y4m")}`,
      `--use-file-for-fake-audio-capture=${path.join(root, "tests", "input", "test.wav")}`,
    ],
  });

  try {
    await waitForServer(origin);
    const context = await browser.newContext({
      viewport: { width: 1487, height: 1058 },
      permissions: ["camera", "microphone"],
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await page.goto(origin, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(runtime, "home.png") });
    await page.locator(".enter").click();
    await page.waitForSelector('main[data-mode="preview"]');
    await page.locator(".primary").click();
    await page.waitForSelector('main[data-mode="live"]');
    await page.waitForSelector("[aria-label=文字回答]");
    await wait(1200);
    await page.screenshot({ path: path.join(runtime, "live.png") });
    await page.locator("[aria-label=文字回答]").fill("昨晚我装睡了，因为还不想说话。");
    await page.getByRole("button", { name: "下一题" }).click();
    await page.waitForFunction(
      () => document.querySelector("h1")?.textContent !== "最近哪件小事让你印象很深？",
    );
    await page.waitForSelector("[aria-label=文字回答]");
    await page.locator("[aria-label=暂停]").click();
    const pausedAt = await page.locator(".timer").innerText();
    await wait(800);
    assert.equal(await page.locator(".timer").innerText(), pausedAt);
    await page.locator("[aria-label=继续]").click();
    await page.waitForSelector("[aria-label=文字回答]");
    await page.setViewportSize({ width: 900, height: 630 });
    await page.screenshot({ path: path.join(runtime, "small.png") });
    await page.locator("[aria-label=文字回答]").fill("后来我还是把事情说清楚了。");
    await page.getByRole("button", { name: "下一题" }).click();
    await page.waitForFunction(
      () => document.querySelector("h1")?.textContent === "当时发生了什么？",
    );
    await wait(1200);
    await page.locator("[aria-label=结束并保存]").click();
    await page.waitForSelector('main[data-mode="review"]');
    await page.waitForSelector("video");
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    assert.ok(await page.locator("video").evaluate((video) => video.duration > 0.5));
    await page.locator(".speed button").first().click();
    assert.equal(await page.locator("video").evaluate((video) => video.playbackRate), 0.25);
    const peak = page.locator(".peak").first();
    if (await peak.count()) await peak.click();
    await page.screenshot({ path: path.join(runtime, "review.png") });
    assert.ok((await page.locator(".turn").count()) >= 2);
    assert.match(await page.locator(".turn span").first().innerText(), /装睡/);
    await page.locator(".speed button").last().click();
    await page.locator(".turn").last().click();
    await page.locator("header button").click();
    await page.waitForSelector("main[data-mode=home] header button");
    await page.locator("header button").click();
    await page.locator(".archive button").click();
    await page.waitForSelector('main[data-mode="review"]');
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    console.log("PASS");
    await context.close();
  } catch (error) {
    const pages = browser.contexts()[0]?.pages() ?? [];
    if (pages[0]) {
      await pages[0].screenshot({ path: path.join(runtime, "error.png") }).catch(() => {});
      const state = await pages[0]
        .evaluate(() => ({
          mode: document.querySelector("main")?.dataset.mode,
          phase: document.querySelector("main")?.dataset.phase,
          text: document.body.innerText,
        }))
        .catch(() => ({}));
      await writeFile(
        path.join(runtime, "error.txt"),
        String(error) + "\n" + JSON.stringify(state) + "\n" + previewLog,
      );
    }
    throw error;
  } finally {
    await browser.close();
    preview.kill();
  }
}

await main();
