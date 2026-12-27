import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clipPrompt,
  pickChineseVoice,
  recognitionAvailable,
  SPEAK_CHAR_LIMIT,
} from "../src/speech.ts";

test("朗读文本会截断到上限", () => {
  assert.equal(clipPrompt("短句"), "短句");
  assert.equal(clipPrompt("啊".repeat(SPEAK_CHAR_LIMIT + 8)).length, SPEAK_CHAR_LIMIT);
});

test("优先选择 zh-CN 语音", () => {
  const voices = [
    { name: "English", lang: "en-US" },
    { name: "Tingting", lang: "zh-CN" },
    { name: "Meijia", lang: "zh-TW" },
  ];
  assert.equal(pickChineseVoice(voices)?.name, "Tingting");
  assert.equal(pickChineseVoice([{ name: "Sinji", lang: "zh-HK" }])?.lang, "zh-HK");
  assert.equal(pickChineseVoice([{ name: "English", lang: "en-US" }]), null);
});

test("在无 SpeechRecognition 的环境中报告不可用", () => {
  assert.equal(recognitionAvailable(), false);
});
