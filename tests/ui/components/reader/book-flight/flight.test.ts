import { afterEach, expect, test } from "bun:test";
import { useDom } from "../../../../support/dom";

const { cleanup } = await useDom();
const {
  COVER_PATH_ATTRIBUTE,
  FLIGHT_ATTRIBUTE,
  beginBookOpen,
  syncThemeCache,
} = await import("../../../../../src/ui/components/reader/book-flight/flight");

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-tint");
  document.body.innerHTML = "";
});

test("syncThemeCache invalidates cached state when data-tint changes", () => {
  document.documentElement.removeAttribute("data-tint");
  syncThemeCache(document);
  expect(syncThemeCache(document)).toBe(false);

  document.documentElement.setAttribute("data-tint", "dark");
  expect(syncThemeCache(document)).toBe(true);
  expect(syncThemeCache(document)).toBe(false);

  document.documentElement.setAttribute("data-tint", "paper");
  expect(syncThemeCache(document)).toBe(true);
});

test("beginBookOpen clears its overlay and restores cover visibility if commit never runs", async () => {
  const cover = document.createElement("button");
  cover.setAttribute(COVER_PATH_ATTRIBUTE, "/books/test.pdf");
  cover.getBoundingClientRect = () =>
    ({ left: 40, top: 40, width: 120, height: 180, right: 160, bottom: 220, x: 40, y: 40, toJSON() {} }) as DOMRect;
  cover.getClientRects = () => [cover.getBoundingClientRect()] as unknown as DOMRectList;
  document.body.appendChild(cover);

  Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });

  const originalSetTimeout = window.setTimeout;
  const scheduled: Array<() => void> = [];
  window.setTimeout = ((fn: TimerHandler) => {
    if (typeof fn === "function") scheduled.push(fn as () => void);
    return scheduled.length;
  }) as unknown as typeof window.setTimeout;
  const animateMock = () => {
    let resolve = () => {};
    const finished = new Promise<void>((r) => {
      resolve = r;
    });
    const anim = {
      currentTime: 0,
      finished,
      cancel() {
        resolve();
      },
      finish() {
        resolve();
      },
    } as unknown as Animation;
    queueMicrotask(resolve);
    return anim;
  };
  const proto = HTMLElement.prototype as { animate?: typeof HTMLElement.prototype.animate };
  const originalAnimate = proto.animate;
  proto.animate = animateMock as unknown as typeof HTMLElement.prototype.animate;

  try {
    const opening = beginBookOpen("/books/test.pdf", { doc: document });
    const overlay = document.body.querySelector<HTMLElement>(`[${FLIGHT_ATTRIBUTE}]`);
    expect(overlay).not.toBeNull();
    expect(overlay?.style.zIndex).toBe("1300");
    expect(cover.style.visibility).toBe("hidden");

    await opening.presented;
    // Both the landing timer and the commit safety timeout are scheduled; firing
    // them cleans up the overlay even though commit() was never called.
    for (const fn of [...scheduled]) fn();

    expect(document.body.querySelector(`[${FLIGHT_ATTRIBUTE}]`)).toBeNull();
    expect(cover.style.visibility).toBe("");
  } finally {
    window.setTimeout = originalSetTimeout;
    proto.animate = originalAnimate;
  }
});
