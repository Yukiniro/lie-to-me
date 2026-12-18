const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
function setup(app) {
  fs.mkdirSync(path.resolve("tests/runtime"), { recursive: true });
  app.setPath("userData", path.resolve("tests/runtime"));
  for (const flag of [
    "use-fake-device-for-media-stream",
    "use-fake-ui-for-media-stream",
    "mute-audio",
  ])
    app.commandLine.appendSwitch(flag);
  app.commandLine.appendSwitch(
    "use-file-for-fake-video-capture",
    path.resolve("tests/input/test.y4m"),
  );
  app.commandLine.appendSwitch(
    "use-file-for-fake-audio-capture",
    path.resolve("tests/input/test.wav"),
  );
  app.commandLine.appendSwitch("force-device-scale-factor", "1");
}
function run(w, app) {
  const wc = w.webContents;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (s) => wc.executeJavaScript(s, true);
  wc.on("console-message", (d) => console.log(d.message));
  const mode = () => js("document.querySelector('main')?.dataset.mode");
  const click = (s) => js("document.querySelector(" + JSON.stringify(s) + ").click()");
  const snap = async (s) =>
    fs.writeFileSync(
      "tests/runtime/" + s + ".png",
      (await wc.capturePage(undefined, { stayHidden: true })).toPNG(),
    );
  async function until(check, n = 120) {
    for (let i = 0; i < n; i++) {
      if (await check()) return;
      await wait(200);
    }
    throw Error(await js("document.body.innerText"));
  }
  wc.once("did-finish-load", async () => {
    try {
      w.setContentSize(1487, 1058);
      await wait(700);
      await snap("home");
      await click(".enter");
      await until(async () => (await mode()) === "preview");
      if (process.env.TEST_CODEX) await click("input");
      await click(".primary");
      await until(async () => (await mode()) === "live", 180);
      await until(() => js("document.querySelector('main').dataset.phase==='answering'"));
      await wait(1480);
      await snap("live");
      await until(() => js("document.querySelector('main').dataset.phase==='thinking'"));
      await click("[aria-label=暂停]");
      await wait(500);
      const stamp = await js("document.querySelector('.timer').innerText");
      await wait(800);
      assert.equal(stamp, await js("document.querySelector('.timer').innerText"));
      await click("[aria-label=继续]");
      await until(
        () => js("document.querySelector('h1').innerText!=='最近哪件小事让你印象很深？'"),
        180,
      );
      w.setContentSize(900, 630);
      await wait(1200);
      await snap("small");
      if (!process.env.TEST_CODEX) {
        await until(() => js("document.querySelector('main').dataset.phase==='answering'"), 180);
        await until(() => js("document.querySelector('h1').innerText==='当时发生了什么？'"));
      }
      await click("[aria-label=结束并保存]");
      await until(async () => (await mode()) === "review");
      await until(() => js("document.querySelector('video').readyState>0"));
      await until(() => js("document.querySelector('video').readyState>=2"));
      await wait(1500);
      console.log(
        await js(
          "[document.querySelector('video').duration,document.querySelector('video').videoWidth]",
        ),
      );
      await click(".speed button");
      assert.equal(await js("document.querySelector('video').playbackRate"), 0.25);
      await click(".peak");
      await wait(1200);
      await snap("review");
      assert.ok(
        await js("document.querySelector('video').getVideoPlaybackQuality().totalVideoFrames>1"),
      );
      assert.ok(await js("document.querySelectorAll('.turn').length>=2"));
      assert.ok(await js("!document.querySelector('.turn span').innerText.includes('未识别')"));
      const latest = fs
        .readdirSync("tests/runtime/recordings")
        .filter((n) => n.endsWith(".json"))
        .sort()
        .at(-1);
      const data = JSON.parse(fs.readFileSync("tests/runtime/recordings/" + latest));
      assert.match(data.turns[0].a, /装睡/);
      if (!process.env.TEST_CODEX) {
        assert.equal(data.turns[1].source, "local");
        assert.equal(data.turns[1].q, "那晚，你为什么要装睡？");
        assert.match(data.turns[1].a, /装睡/);
        assert.equal(data.turns[2].q, "当时发生了什么？");
      }
      const fps =
        (data.turns[0].frames.filter((f) => f.length === 5).length * 1000) / data.turns[1].at;
      console.log("有效人脸采样率", fps);
      assert.ok(fps > 12);
      console.log(await js("document.body.innerText"));
      if (process.env.TEST_CODEX) {
        assert.equal(data.turns[1].source, "Codex");
        await click(".turns .primary");
        await until(() => js("!!document.querySelector('.summary')"), 330);
        const summary = await js("document.querySelector('.summary').innerText");
        assert.ok(!summary.includes("暂时不可用"));
        console.log(summary);
      }
      await click(".speed button:last-child");
      await click(".turn:last-child");
      await wait(600);
      assert.ok(await js("document.querySelector('video').currentTime>1"));
      await click("header button");
      await until(() => js("!!document.querySelector('main[data-mode=home] header button')"));
      await click("header button");
      await click(".archive button");
      await until(async () => (await mode()) === "review");
      await until(() => js("document.querySelector('video').readyState>=2"));
      assert.equal(await js("document.querySelector('.turn span').innerText"), data.turns[0].a);
      if (process.env.TEST_CODEX) {
        assert.equal(
          await js("document.querySelector('.summary').innerText"),
          await js("window.interview.history().then(list => list[0].summary)"),
        );
      }
      console.log("PASS");
      app.exit(0);
    } catch (e) {
      console.error(e);
      await snap("error");
      app.exit(1);
    }
  });
}
module.exports = { setup, run };
