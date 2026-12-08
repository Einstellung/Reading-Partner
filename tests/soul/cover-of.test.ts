import { expect, test } from "bun:test";
import { COVER_MAX, coverOf } from "../../src/soul/bell";

test("the first sentence, cut to fit", () => {
  expect(coverOf("One sentence. Another.")).toBe("One sentence.");
  const long = coverOf("word ".repeat(60));
  expect(long.length).toBeLessThanOrEqual(COVER_MAX);
  expect(long.endsWith("…")).toBe(true);
});

test("a full stop inside a formula does not end the sentence", () => {
  expect(coverOf("Take $p = 0.6$ here. Next.")).toBe("Take $p = 0.6$ here.");
  expect(coverOf("Since $a. b$ holds, done. Next.")).toBe("Since $a. b$ holds, done.");
  expect(coverOf("Since \\(a. b\\) holds, done. Next.")).toBe("Since \\(a. b\\) holds, done.");
});

test("a cut that would land in a formula goes before it", () => {
  // The real reply that left `$Av = \lambd…` on a card.
  const reply =
    "矩阵 $A$ 作用在大多数向量上时，会同时改变它们的长度和方向；但对极少数特殊方向上的非零向量 $v$，乘上 $A$ 之后输出依然落在 $v$ 所在的同一条直线上，只是按一个标量 $\\lambda$ 缩放，即满足 $Av = \\lambda v$。";
  const cover = coverOf(reply);
  expect(cover).toBe(
    "矩阵 $A$ 作用在大多数向量上时，会同时改变它们的长度和方向；但对极少数特殊方向上的非零向量 $v$，乘上 $A$ 之后输出依然落在 $v$ 所在的同一条直线上，只是按一个标量 $\\lambda$ 缩放，即满足…",
  );
  expect(cover.length).toBeLessThanOrEqual(COVER_MAX);
});

test("a cut outside any formula is where it always was", () => {
  const reply = `$x$ ${"a".repeat(200)}`;
  expect(coverOf(reply)).toBe(`$x$ ${"a".repeat(COVER_MAX - 5)}…`);
});
