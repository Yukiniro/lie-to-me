const path = require("node:path");
const { promisify } = require("node:util");
const run = promisify(require("node:child_process").execFile);
const { Vad, OfflineRecognizer } = require("sherpa-onnx-node");
const model = (file) => path.join(__dirname, "..", "models", file);
async function say(text) {
  const data = Buffer.from(text.slice(0, 120)).toString("base64");
  const ps = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Speech",
    "$v=New-Object System.Speech.Synthesis.SpeechSynthesizer",
    "$lang=$v.GetInstalledVoices() | Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'zh-CN'} | Select-Object -First 1",
    "if (!$lang) {throw 'Chinese voice unavailable'}",
    "$v.SelectVoice($lang.VoiceInfo.Name)",
    "$m=New-Object IO.MemoryStream",
    "$v.SetOutputToWaveStream($m)",
    "$v.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + data + "')))",
    "$v.Dispose()",
    "[Console]::Write([Convert]::ToBase64String($m.ToArray()))",
  ].join(";");
  const { stdout } = await run(
    path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(ps, "utf16le").toString("base64"),
    ],
    { timeout: 12000, windowsHide: true, maxBuffer: 5000000 },
  );
  return Buffer.from(stdout, "base64");
}
async function voice() {
  const vad = new Vad(
    {
      sileroVad: {
        model: model("vad.onnx"),
        threshold: 0.48,
        minSilenceDuration: 1.65,
        minSpeechDuration: 0.22,
        windowSize: 512,
        maxSpeechDuration: 23,
      },
      sampleRate: 16000,
      numThreads: 1,
      provider: "cpu",
    },
    60,
  );
  const decoder = await OfflineRecognizer.createAsync({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: {
        model: model("model.int8.onnx"),
        language: "zh",
        useInverseTextNormalization: 1,
      },
      tokens: model("tokens.txt"),
      numThreads: 3,
      provider: "cpu",
    },
  });
  let pending = [],
    speaking = false;
  function decode() {
    const samples = vad.front(false).samples;
    vad.pop();
    const stream = decoder.createStream();
    stream.acceptWaveform({ samples, sampleRate: 16000 });
    pending.push(
      decoder.decodeAsync(stream).then(
        (r) => r.text.replace(/<\|.*?\|>/g, "").trim(),
        () => "",
      ),
    );
    return samples.length;
  }
  async function finish() {
    vad.flush();
    while (!vad.isEmpty()) decode();
    const parts = pending;
    pending = [];
    speaking = false;
    vad.reset();
    return (await Promise.all(parts)).join("");
  }
  return {
    finish,
    async input(samples) {
      vad.acceptWaveform(samples);
      const onset = vad.isDetected() && !speaking;
      if (onset) speaking = true;
      if (vad.isEmpty()) return { onset };
      const length = decode();
      if (length >= 22.9 * 16000) return { onset };
      return { onset, answer: await finish() };
    },
  };
}
module.exports = { voice, say };
