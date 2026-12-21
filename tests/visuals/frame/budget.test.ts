import { describe, expect, test } from "bun:test";
import { createVisualBudget, visualHeight, visualPixelRatio, VisualSlotUnavailable } from "../../../src/visuals/frame/budget";

function harness() {
  const events: string[] = [];
  const timeouts = new Set<() => void>();
  const stops = new Map<string, () => void>();
  const budget = createVisualBudget((callback) => {
    timeouts.add(callback);
    return () => { timeouts.delete(callback); };
  });
  return {
    events,
    last: () => events[events.length - 1],
    budget,
    tick() {
      const next = [...timeouts];
      timeouts.clear();
      next.forEach((callback) => callback());
    },
    add(name: string, webgl = false) {
      const slot = budget.add({
        webgl,
        mount: () => { events.push(`mount ${name}`); },
        pause: (paused) => { events.push(`${paused ? "pause" : "resume"} ${name}`); },
        unmount: () => {
          events.push(`dispose ${name}`);
          return new Promise<void>((resolve) => { stops.set(name, resolve); });
        },
      });
      slot.visible(true);
      return slot;
    },
    async disposed(name: string) {
      const complete = stops.get(name);
      if (!complete) throw new Error(`No pending disposal for ${name}`);
      stops.delete(name);
      complete();
      await Promise.resolve();
    },
  };
}

describe("visual frame budget", () => {
  test("one WebGL and two total, with manual activation ahead of automatic mounts", async () => {
    const { add, disposed, last, events } = harness();
    add("first WebGL", true);
    add("first SVG");
    const secondWebGL = add("second WebGL", true);
    const secondSVG = add("second SVG");
    expect(events).toEqual(["mount first WebGL", "mount first SVG"]);
    secondWebGL.activate();
    expect(last()).toBe("dispose first WebGL");
    await disposed("first WebGL");
    expect(last()).toBe("mount second WebGL");
    secondSVG.activate();
    expect(last()).toBe("dispose first SVG");
    await disposed("first SVG");
    expect(last()).toBe("mount second SVG");
  });

  test("offscreen pauses immediately, resumes during grace, then unloads and remounts", async () => {
    const { add, disposed, last, tick } = harness();
    const card = add("visual");
    card.visible(false);
    expect(last()).toBe("pause visual");
    card.visible(true);
    tick();
    expect(last()).toBe("resume visual");
    card.visible(false);
    tick();
    expect(last()).toBe("dispose visual");
    await disposed("visual");
    card.visible(true);
    expect(last()).toBe("mount visual");
  });

  test("surrender and background dispose immediately, including offscreen frames in grace", async () => {
    const { add, budget, disposed, last } = harness();
    const first = add("failed");
    const second = add("background");
    first.surrender();
    expect(last()).toBe("dispose failed");
    second.visible(false);
    budget.setForeground(false);
    expect(last()).toBe("dispose background");
    await disposed("failed");
    await disposed("background");
    budget.setForeground(true);
    first.activate();
    expect(last()).toBe("mount failed");
  });

  test("precheck waits for the retiring WebGL frame and reopens the visual after release", async () => {
    const { add, budget, disposed, last, events } = harness();
    add("WebGL", true);
    add("SVG");
    let reserved = false;
    const lease = budget.reserve({ webgl: true }).then((release) => {
      reserved = true;
      return release;
    });
    expect(last()).toBe("dispose WebGL");
    await Promise.resolve();
    expect(reserved).toBe(false);
    await disposed("WebGL");
    const release = await lease;
    expect(events).toEqual(["mount WebGL", "mount SVG", "dispose WebGL"]);
    release();
    expect(last()).toBe("mount WebGL");
  });

  test("a 2D precheck leaves the manually activated WebGL card live", async () => {
    const { add, budget, disposed, events, last } = harness();
    add("SVG");
    add("WebGL", true).activate();
    const lease = budget.reserve({ webgl: false });
    expect(events).toEqual(["mount SVG", "mount WebGL", "resume WebGL", "dispose SVG"]);
    await disposed("SVG");
    const release = await lease;
    release();
    expect(last()).toBe("mount SVG");
  });

  test("a cancelled precheck leaves its waiting slot available to the live frame", async () => {
    const { add, budget, disposed, last } = harness();
    add("WebGL", true);
    const controller = new AbortController();
    const lease = budget.reserve({ webgl: true, signal: controller.signal });
    const reason = new Error("cancelled");
    controller.abort(reason);
    await expect(lease).rejects.toBe(reason);
    await disposed("WebGL");
    expect(last()).toBe("mount WebGL");
  });

  test("going to the background rejects a waiting precheck with a typed error", async () => {
    const { add, budget } = harness();
    add("WebGL", true);
    const lease = budget.reserve({ webgl: true, signal: new AbortController().signal });
    budget.setForeground(false);
    await expect(lease).rejects.toBeInstanceOf(VisualSlotUnavailable);
  });

  test("unregistering retains the slot until teardown has finished", async () => {
    const { add, disposed, last } = harness();
    const first = add("first");
    add("second");
    add("third");
    first.dispose();
    expect(last()).toBe("dispose first");
    await disposed("first");
    expect(last()).toBe("mount third");
  });

  test("uses the CSS height limits and caps high density frames", () => {
    expect([320, 680, 900].map(visualHeight)).toEqual([240, 425, 480]);
    expect([0, 1.5, 3, Infinity].map(visualPixelRatio)).toEqual([1, 1.5, 2, 1]);
  });
});
