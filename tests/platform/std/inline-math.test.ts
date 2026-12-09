import { expect, test } from "bun:test";
import { mathSpans, spanAround, splitMath } from "../../../src/platform/std/inline-math";

const texs = (text: string) => mathSpans(text).map((s) => [s.tex, s.display]);

test("dollar, double dollar, paren and bracket spans", () => {
  expect(texs("矩阵 $A$ 乘 $v$，满足 $Av = \\lambda v$。")).toEqual([["A", false], ["v", false], ["Av = \\lambda v", false]]);
  expect(texs("so $$x^2 + 1$$ holds")).toEqual([["x^2 + 1", true]]);
  expect(texs("with \\(\\lambda\\) and \\[a^2 + b^2 = c^2\\] here")).toEqual([
    ["\\lambda", false],
    ["a^2 + b^2 = c^2", true],
  ]);
  const [span] = mathSpans("a $x$ b");
  expect([span.start, span.end]).toEqual([2, 5]);
});

test("an unclosed span is no span", () => {
  // A cover cut inside a formula before the cut learned to avoid it.
  expect(texs("只是按一个标量 $\\lambda$ 缩放，即满足 $Av = \\lambd…")).toEqual([["\\lambda", false]]);
  expect(texs("open $$x + 1")).toEqual([]);
  expect(texs("open \\(x + 1")).toEqual([]);
  expect(texs("open \\[x + 1")).toEqual([]);
});

test("dollar signs that are money are not math", () => {
  expect(texs("costs $5 and $10")).toEqual([]);
  expect(texs("from $5 to $x$")).toEqual([["x", false]]);
  expect(texs("a $ b $ c")).toEqual([]);
  expect(texs("$x$5")).toEqual([]);
  expect(texs("price \\$5 and \\$x\\$")).toEqual([]);
  expect(texs("empty $$ $$ here")).toEqual([]);
});

test("an escaped dollar inside a span does not close it", () => {
  expect(texs("$a \\$ b$")).toEqual([["a \\$ b", false]]);
});

test("splitMath gives the text back", () => {
  const text = "按 $\\lambda$ 缩放，$$x$$ 和 \\(y\\)，余下 $Av = \\lambd…";
  const pieces = splitMath(text);
  expect(pieces.map((p) => (p.kind === "text" ? p.text : p.raw)).join("")).toBe(text);
  expect(pieces.filter((p) => p.kind === "math").map((p) => p.kind === "math" && p.tex)).toEqual(["\\lambda", "x", "y"]);
  expect(splitMath("no math")).toEqual([{ kind: "text", text: "no math" }]);
  expect(splitMath("")).toEqual([]);
});

test("spanAround is strict at the edges", () => {
  const spans = mathSpans("a $xy$ b");
  expect(spanAround(spans, 2)).toBeUndefined();
  expect(spanAround(spans, 3)?.tex).toBe("xy");
  expect(spanAround(spans, 5)?.tex).toBe("xy");
  expect(spanAround(spans, 6)).toBeUndefined();
});
