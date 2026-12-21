import { expect, test } from "bun:test";
import {
  VISUAL_CODE_MAX_BYTES,
  VISUAL_DATA_MAX_BYTES,
  VISUAL_LIBRARIES,
} from "../../../src/visuals/contract";
import { VISUAL_EXAMPLES, VISUAL_GUIDE } from "../../../src/visuals/guide";

test("the model guide stays compact and names the overlap convention", () => {
  expect(VISUAL_GUIDE.length).toBeLessThan(6500);
  expect(VISUAL_GUIDE).toContain('data-viz-overlap="allow"');
});

test("the model guide documents shared state hooks and guided steps", () => {
  expect(VISUAL_GUIDE).toContain("mount({ root, data, libs, viewport, initialState, reportState })");
  expect(VISUAL_GUIDE).toContain("{ resize(viewport), seek(t), setState(state), getState(), dispose() }");
  expect(VISUAL_GUIDE).toContain("reportState");
  expect(VISUAL_GUIDE).toContain("persists state across offscreen unmount/remount");
  expect(VISUAL_GUIDE).toContain("`steps` (`id`, `title?`, `narration`, `seek?`, `highlight?`, `takeaway`, `state?`)");
});

test("the model guide encodes the four modality boundaries and semantic self-check", () => {
  // 1. Static diagram/table for simultaneous comparison.
  expect(VISUAL_GUIDE).toContain("Static diagram or table for simultaneous comparison");
  expect(VISUAL_GUIDE).toContain("X/Σ/U/Λ/Z");
  expect(VISUAL_GUIDE).toContain("Do not animate what needs side-by-side persistence");
  // 2. Interactive visual active-verification fill-in-the-blank gate.
  expect(VISUAL_GUIDE).toContain("Interactive visual only for active verification");
  expect(VISUAL_GUIDE).toContain('"Reader changes ___, verifies ___, while ___ stays invariant"');
  // 3. Animation spatiotemporal boundary + 3-keyframe test.
  expect(VISUAL_GUIDE).toContain("Animation only when the spatiotemporal transition itself is the concept");
  expect(VISUAL_GUIDE).toContain("3-keyframe test");
  expect(VISUAL_GUIDE).toContain("if 3 static keyframes teach equally well");
  // 4. Semantic correctness guardrail + analogy boundary.
  expect(VISUAL_GUIDE).toContain("Semantic correctness self-check");
  expect(VISUAL_GUIDE).toContain("never label single-direction projected variance as total variance");
  expect(VISUAL_GUIDE).toContain("label it as such in the frame");
  expect(VISUAL_GUIDE).toContain("does not call for a caveat paragraph in the reply");
  expect(VISUAL_GUIDE).not.toContain("state its boundary");
});

test("the gallery contains the two teaching visuals and a WebGL example", () => {
  expect(VISUAL_EXAMPLES.map(example => example.name)).toEqual(["Linear shear", "小猫追球", "Unit cube shear"]);
});

for (const { name, spec } of VISUAL_EXAMPLES) {
  test(name + " is a runnable visual spec within the size limits", () => {
    const encoder = new TextEncoder();
    expect(encoder.encode(spec.code).length).toBeLessThanOrEqual(VISUAL_CODE_MAX_BYTES);
    expect(encoder.encode(JSON.stringify(spec.data)).length).toBeLessThanOrEqual(VISUAL_DATA_MAX_BYTES);
    expect(spec.libraries.every(library => VISUAL_LIBRARIES.includes(library))).toBe(true);
    expect(typeof new Function(spec.code + "\nreturn mount;")()).toBe("function");
    expect(spec.caption).toMatch(/\p{Script=Han}/u);
    expect(spec.summary).toMatch(/\p{Script=Han}/u);
  });
}
