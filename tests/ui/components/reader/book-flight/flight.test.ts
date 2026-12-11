import { afterEach, expect, test } from "bun:test";
import { useDom } from "../../../../support/dom";

const { cleanup } = await useDom();
const {
  COVER_PATH_ATTRIBUTE,
  FLIGHT_ATTRIBUTE,
  STILL_ATTRIBUTE,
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

test("beginBookOpen uncrops a loaded cover image to its natural aspect and prefers single-book cells", async () => {
  Object.defineProperty(window, "innerWidth", { value: 820, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 1180, configurable: true });

  const makeRect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;

  // Multi-book mosaic tile (e.g., TopicCard 2x2) appears earlier in DOM order.
  const mosaicBand = document.createElement("span");
  mosaicBand.setAttribute("data-cover-count", "4");
  const mosaicCell = document.createElement("span");
  mosaicCell.setAttribute(COVER_PATH_ATTRIBUTE, "/books/tall.epub");
  mosaicCell.getBoundingClientRect = () => makeRect(40, 500, 90, 120);
  mosaicCell.getClientRects = () => [mosaicCell.getBoundingClientRect()] as unknown as DOMRectList;
  mosaicBand.appendChild(mosaicCell);
  document.body.appendChild(mosaicBand);

  // Single-book shelf cell (3:4) with a tall 600x1000 (aspect 0.6) loaded image.
  const singleBand = document.createElement("span");
  singleBand.setAttribute("data-cover-count", "1");
  const singleCell = document.createElement("span");
  singleCell.setAttribute(COVER_PATH_ATTRIBUTE, "/books/tall.epub");
  singleCell.getBoundingClientRect = () => makeRect(100, 140, 120, 160);
  singleCell.getClientRects = () => [singleCell.getBoundingClientRect()] as unknown as DOMRectList;
  const img = document.createElement("img");
  Object.defineProperty(img, "complete", { value: true, configurable: true });
  Object.defineProperty(img, "naturalWidth", { value: 600, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: 1000, configurable: true });
  singleCell.appendChild(img);
  singleBand.appendChild(singleCell);
  document.body.appendChild(singleBand);

  const originalSetTimeout = window.setTimeout;
  const scheduled: Array<() => void> = [];
  window.setTimeout = ((fn: TimerHandler) => {
    if (typeof fn === "function") scheduled.push(fn as () => void);
    return scheduled.length;
  }) as unknown as typeof window.setTimeout;
  const proto = HTMLElement.prototype as { animate?: typeof HTMLElement.prototype.animate };
  const originalAnimate = proto.animate;
  proto.animate = (() => {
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
  }) as unknown as typeof HTMLElement.prototype.animate;

  try {
    const opening = beginBookOpen("/books/tall.epub", { doc: document });
    // Single-book cell is chosen over the earlier multi-book mosaic tile.
    expect(singleCell.style.visibility).toBe("hidden");
    expect(mosaicCell.style.visibility).toBe("");

    const overlay = document.body.querySelector<HTMLElement>(`[${FLIGHT_ATTRIBUTE}]`)!;
    const coverLayer = overlay.children[2] as HTMLElement;
    const still = coverLayer.querySelector<HTMLElement>(`[${STILL_ATTRIBUTE}]`)!;

    const coverW = Number.parseFloat(coverLayer.style.width);
    const coverH = Number.parseFloat(coverLayer.style.height);
    expect(coverW / coverH).toBeCloseTo(0.6, 3);

    const artW = Number.parseFloat(still.style.width);
    const artH = Number.parseFloat(still.style.height);
    expect(artW / artH).toBeCloseTo(0.6, 3);

    await opening.presented;
    for (const fn of [...scheduled]) fn();
  } finally {
    window.setTimeout = originalSetTimeout;
    proto.animate = originalAnimate;
  }
});
