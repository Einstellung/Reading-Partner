// The laptop's box and its timing: where it stands against the body and the
// case, and how a progress turns into what is drawn.

import { expect, test } from "bun:test";

import { caseRect } from "../../../../src/ui/components/companion/case-box";
import { BODY_CIRCLE } from "../../../../src/ui/components/companion/case-motion";
import { EYE_TARGET, FACE } from "../../../../src/ui/components/companion/companion-motion";
import {
  LAPTOP_IN_MS,
  LAPTOP_OPAQUE_AT,
  LAPTOP_OUT_MS,
  LAPTOP_RISE,
  LAPTOP_START_SCALE,
  laptopPose,
  laptopRect,
  stepLaptop,
} from "../../../../src/ui/components/companion/laptop-act";

test("the laptop stands at the body's lower right, clear of the case on the left", () => {
  const laptop = laptopRect();
  const kase = caseRect();
  // Right of the body's centre and in front of its lower right.
  expect(laptop.left).toBeGreaterThan(BODY_CIRCLE.x);
  expect(laptop.left).toBeLessThan(BODY_CIRCLE.x + BODY_CIRCLE.r);
  // On the desk: its feet at or a little below the body's, never floating.
  expect(laptop.bottom).toBeLessThan(kase.bottom + 0.02);
  expect(laptop.bottom).toBeGreaterThanOrEqual(0);
  // The two never touch: the whole body is between them.
  expect(laptop.left - (kase.left + kase.width)).toBeGreaterThan(0.25);
  // It hangs off the box's right edge by a hair at most, so no container has to
  // make room for it.
  expect(laptop.left + laptop.width).toBeLessThan(1.04);
});

test("the laptop stays below the face", () => {
  const laptop = laptopRect();
  const eyeBottomFromBoxBottom = 1 - (FACE.centreY + FACE.eyeRy);
  expect(laptop.bottom + laptop.height).toBeLessThan(eyeBottomFromBoxBottom + 0.02);
});

test("the eyes go where the laptop is", () => {
  const laptop = laptopRect();
  const centreX = laptop.left + laptop.width / 2;
  const centreFromTop = 1 - (laptop.bottom + laptop.height / 2);
  // The screen is right of and below the eyes, and the gaze points that way.
  expect(centreX).toBeGreaterThan(FACE.centreX);
  expect(centreFromTop).toBeGreaterThan(FACE.centreY);
  expect(EYE_TARGET.check.x).toBeGreaterThan(0);
  expect(EYE_TARGET.check.y).toBeGreaterThan(0);
});

test("it comes out in LAPTOP_IN_MS and goes away in LAPTOP_OUT_MS", () => {
  let p = 0;
  for (let t = 0; t < LAPTOP_IN_MS - 20; t += 10) p = stepLaptop(p, 1, 10);
  expect(p).toBeLessThan(1);
  p = stepLaptop(p, 1, 30);
  expect(p).toBe(1);
  // Held there for as long as it is wanted.
  expect(stepLaptop(1, 1, 5000)).toBe(1);
  for (let t = 0; t < LAPTOP_OUT_MS - 20; t += 10) p = stepLaptop(p, 0, 10);
  expect(p).toBeGreaterThan(0);
  p = stepLaptop(p, 0, 30);
  expect(p).toBe(0);
});

test("sent back halfway, it turns round from where it is", () => {
  const half = stepLaptop(0, 1, LAPTOP_IN_MS / 2);
  expect(half).toBeCloseTo(0.5, 6);
  const back = stepLaptop(half, 0, 10);
  expect(back).toBeLessThan(half);
  expect(back).toBeGreaterThan(half - 0.1);
  // A frame that is not a number, or a hidden tab coming back, does not move it.
  expect(stepLaptop(half, 1, NaN)).toBe(half);
  expect(stepLaptop(half, 1, -5)).toBe(half);
  expect(stepLaptop(NaN, 1, 0)).toBe(0);
});

test("the pose rises from the desk and settles without overshooting", () => {
  expect(laptopPose(0)).toEqual({ opacity: 0, rise: LAPTOP_RISE, scale: LAPTOP_START_SCALE });
  expect(laptopPose(1)).toEqual({ opacity: 1, rise: 0, scale: 1 });
  // Solid before it lands.
  expect(laptopPose(LAPTOP_OPAQUE_AT).opacity).toBe(1);
  expect(laptopPose(LAPTOP_OPAQUE_AT).rise).toBeGreaterThan(0);
  // Monotonic: never past its place, never above it, never bigger than itself.
  let last = laptopPose(0);
  for (let p = 0.02; p <= 1.0001; p += 0.02) {
    const pose = laptopPose(p);
    expect(pose.rise).toBeLessThanOrEqual(last.rise);
    expect(pose.rise).toBeGreaterThanOrEqual(0);
    expect(pose.scale).toBeGreaterThanOrEqual(last.scale);
    expect(pose.scale).toBeLessThanOrEqual(1);
    expect(pose.opacity).toBeGreaterThanOrEqual(last.opacity);
    last = pose;
  }
  // Ease-out: most of the rise is done in the first half.
  expect(laptopPose(0.5).rise).toBeLessThan(LAPTOP_RISE * 0.2);
});

test("reduced motion fades it and nothing else", () => {
  const pose = laptopPose(0.3, true);
  expect(pose.rise).toBe(0);
  expect(pose.scale).toBe(1);
  expect(pose.opacity).toBeCloseTo(0.3 / LAPTOP_OPAQUE_AT, 6);
});
