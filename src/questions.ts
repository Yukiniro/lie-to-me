import type { Turn } from "./types";

const questions = [
  "最近哪件小事让你印象很深？",
  "当时发生了什么？",
  "你最先注意到的是什么？",
  "当时你心里是怎么想的？",
  "哪个细节让你记到了现在？",
  "后来事情有什么变化？",
  "如果再来一次，你会怎么做？",
  "还有什么是刚才没说的？",
  "换个话题，最近一次善意的谎言是什么？",
];
const followUps: [RegExp, string][] = [
  [/装睡/, "那晚，你为什么要装睡？"],
  [/消息|微信/, "看到那条消息时，你在想什么？"],
  [/电影/, "电影里哪个画面让你记得最清楚？"],
  [/朋友|同事/, "对方当时有什么反应？"],
  [/礼物/, "收到礼物时，你说了什么？"],
  [/撒谎|说谎|骗/, "你当时希望对方相信什么？"],
  [/忘记|忘了/, "你还记得当时在哪里吗？"],
  [/学校|上班|公司/, "那天和平时有什么不同？"],
  [/吃饭|餐厅|晚饭/, "那顿饭让你想到了什么？"],
];
export function nextQuestion(turns: Pick<Turn, "q" | "a">[]) {
  const used = new Set(turns.map((t) => t.q));
  return (
    followUps.find(([re, q]) => re.test(turns.at(-1)!.a) && !used.has(q))?.[1] ||
    questions.find((q) => !used.has(q))
  );
}
export const openingQuestion = questions[0];
