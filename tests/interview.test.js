import assert from "node:assert/strict";
import { test } from "node:test";
import { nextQuestion, openingQuestion } from "../src/questions.ts";
import { brief } from "../src/turn.ts";

const turn = {
  q: openingQuestion,
  a: "朋友送了我一份礼物。",
  at: 0,
  heard: 100,
  onset: 200,
  end: 400,
  frames: [
    [0, 0.2, 0, 0.3, 0],
    [50],
    [100, 0.4, 0.5, 0, 0],
    [200, 0.4, 0, 0.8, 0.1],
    [300, 0, 0, 0.4, 0.2],
    [400, 1, 1, 1, 1],
  ],
};

test("阶段从边界帧开始，排除结束帧和无人脸帧，同值峰取最早时间", () => {
  const result = brief(turn);
  assert.deepEqual(result.阶段动作系数均值, {
    听题: { 眨眼: 0.2, 抬眉: 0, 嘴角上扬: 0.3, 皱眉: 0 },
    开口前: { 眨眼: 0.4, 抬眉: 0.5, 嘴角上扬: 0, 皱眉: 0 },
    回答: { 眨眼: 0.2, 抬眉: 0, 嘴角上扬: 0.6, 皱眉: 0.15 },
  });
  assert.deepEqual(
    result.峰值.map(({ ms }) => ms),
    [100, 100, 200, 300],
  );
});

test("未开口时只统计听题和等待，缺失面部数据时保留问答", () => {
  const silent = { ...turn, a: "", onset: null };
  const stats = brief(silent).阶段动作系数均值;
  assert.equal(stats.开口前.眨眼, 0.267);
  assert.equal(stats.回答, undefined);
  assert.deepEqual(brief({ ...turn, frames: [[0], [100]] }), {
    q: turn.q,
    a: turn.a,
    阶段动作系数均值: {},
    峰值: [],
  });
});

test("本机按最近的回答追问，跳过已问题目，题库用尽后结束", () => {
  const turns = [turn];
  assert.equal(nextQuestion(turns), "对方当时有什么反应？");
  turns.push({ q: nextQuestion(turns), a: "我和朋友看了电影。" });
  assert.equal(nextQuestion(turns), "电影里哪个画面让你记得最清楚？");
  turns.push({ q: nextQuestion(turns), a: "朋友" });
  assert.equal(nextQuestion(turns), "当时发生了什么？");
  for (let i = 0; i < 8; i++) {
    const q = nextQuestion(turns);
    assert.ok(q && !turns.some((previous) => previous.q === q));
    turns.push({ q, a: "记不清了。" });
  }
  assert.equal(nextQuestion(turns), undefined);
});
