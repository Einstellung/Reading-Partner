import { expect, test } from "bun:test";
import {
  VISUAL_CODE_MAX_BYTES,
  VISUAL_DATA_MAX_BYTES,
  VISUAL_LIBRARIES,
} from "../../../src/visuals/contract";
import { VISUAL_EXAMPLES, VISUAL_GUIDE } from "../../../src/visuals/guide";

test("the model guide stays compact and names the overlap convention", () => {
  expect(VISUAL_GUIDE.length).toBeLessThan(4200);
  expect(VISUAL_GUIDE).toContain('data-viz-overlap="allow"');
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
