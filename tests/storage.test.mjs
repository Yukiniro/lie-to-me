import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  abort,
  begin,
  finish,
  history,
  isRecording,
  isRecordingId,
  load,
  remove,
  write,
} from "../src/storage.ts";

const turn = {
  q: "最近哪件小事让你印象很深？",
  a: "昨晚我装睡了。",
  at: 0,
  heard: 100,
  onset: 200,
  end: 400,
  frames: [[0], [100, 0.2, 0.1, 0.3, 0]],
  source: "local",
};

test("录像编号必须是 13 位时间戳", () => {
  assert.equal(isRecordingId("1234567890123"), true);
  assert.equal(isRecordingId("../1234567890123"), false);
  assert.equal(isRecordingId("abc"), false);
});

test("分块保存后可列出、读取和删除访谈记录", async () => {
  const id = await begin();
  assert.equal(isRecording(), true);
  await assert.rejects(begin(), /正在录制/);
  await assert.rejects(remove(id), /无效记录/);
  await write(Uint8Array.from([1, 2, 3, 4]).buffer);
  await write(new Blob([Uint8Array.from([5, 6])], { type: "video/webm" }));
  assert.deepEqual(await history(), []);
  const data = { id, turns: [turn], duration: turn.end, ai: false };
  await finish(data);
  assert.equal(isRecording(), false);
  await assert.rejects(write(new ArrayBuffer(1)), /无有效录像/);
  const listed = await history();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, id);
  assert.equal(listed[0].turns[0].a, turn.a);
  const row = await load(id);
  assert.equal(row.video.size, 6);
  await remove(id);
  assert.deepEqual(await history(), []);
});

test("中止录制后不会留下半成品记录", async () => {
  await begin();
  await write(Uint8Array.from([9, 9]).buffer);
  await abort();
  assert.equal(isRecording(), false);
  assert.deepEqual(await history(), []);
});
