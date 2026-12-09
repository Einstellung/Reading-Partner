// Opening a book is its cover becoming the page, and closing it is the page
// going back into its cover (docs/ui/1030-动效架构.md, 开书合书). Both are one
// overlay over the whole app, fixed on <body>, whose layers move by transform
// and fade by opacity only, so the compositor runs them while the main thread
// mounts a reader or a shelf underneath:
//
//   scrim   the reader's frame colour, over the shelf
//   paper   the page's colour, laid out at the page's box
//   cover   a copy of the pressed cover, laid out on the paper at its own aspect
//
// Opening: on the press the cover's box is read with its transforms (the
// hero's tilt) switched off, the shelf's own cover is hidden, and a copy of it
// stands there, flat, while the scrim covers the shelf. Once the scrim is
// opaque the reader is committed under it; once the page's box has held still
// for two frames the paper and the cover fly to it (a move and a scale). When
// the first screen is painted (first-screen.ts, claimed so it shows at once)
// the overlay lifts off it. A page not painted when the cover lands keeps the
// cover there as the loading state, up to HOLD_CAP_MS.
//
// Closing is the same backwards: the page dissolves into its paper under the
// scrim, the shelf is committed under the overlay, the cover's cell is read,
// and the paper shrinks into it while the scrim lifts off the shelf.
//
// No cover on screen (a share, a citation, the companion), or reduced motion:
// a short dip through the frame's colour.
import { flushSync } from "react-dom";
import { claimFirstScreen } from "../first-screen";
import { coverHost, coverOnPaper, onScreen, paperTarget, placeOver, predictPaper, rectsClose, type Rect } from "./geometry";
import {
  CLOSE_MS,
  CONTENT_OUT_SHARE,
  CORRECT_MS,
  COVER_IN_SHARE,
  EASE,
  FIRST_FRAME_MS,
  HOLD_CAP_MS,
  OPEN_MS,
  PAPER_IN_SHARE,
  PLAIN_MS,
  REDUCED_MS,
  REVEAL_MS,
  SCRIM_SHARE,
  SHELF_IN_MS,
  createRevealGate,
  whenStable,
} from "./plan";

// Which book a cover on the shelf is (CoverBand).
export const COVER_PATH_ATTRIBUTE = "data-cover-path";
// The box a book's pane fills (App's reading frame, PhoneReader's screen).
export const BOOK_FRAME_ATTRIBUTE = "data-book-frame";
// On the overlay, and on the cover's copy, whose own animations must not
// replay (styles.css).
export const FLIGHT_ATTRIBUTE = "data-book-flight";
export const STILL_ATTRIBUTE = "data-book-flight-still";
const PAGE_SELECTOR = "[data-page-raster]";
// Just above OVERLAY_Z.lockDialog (1250 in ui/overlay.tsx) so an active flight
// sits over all app chrome without resorting to 2^31-1.
const FLIGHT_Z = "1300";
// How many frames the way back waits for the shelf to draw the cover's cell.
const CELL_WAIT_FRAMES = 10;

// The screen entrances a change can mount with (the phone's push and pop, a
// desktop screen's rise). Under the overlay they would still be sliding when it
// lifts, so they are finished, not removed: a class taken off and put back
// would play the entrance again.
const ENTRANCE_SELECTOR = ".animate-phone-push, .animate-phone-pop, .animate-screen-in, .animate-page-fade";

export function settleEntrances(doc: Document): void {
  for (const el of doc.querySelectorAll<HTMLElement>(ENTRANCE_SELECTOR)) {
    for (const a of el.getAnimations?.() ?? []) a.finish();
  }
}

function reducedMotion(doc: Document): boolean {
  return !!doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function viewportOf(doc: Document): Rect {
  const w = doc.defaultView;
  return { left: 0, top: 0, width: w?.innerWidth ?? 0, height: w?.innerHeight ?? 0 };
}

function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function opaque(color: string | undefined): boolean {
  return !!color && color !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(color);
}

function setStyle(el: HTMLElement, style: Record<string, string>): void {
  for (const [k, v] of Object.entries(style)) el.style.setProperty(k, v);
}

// What was learnt about a book on the way in, for the way out: the copy of its
// cover that flew (the way back has it before the shelf that draws it is there
// again) and its aspect. And the reader's colours, for the next scrim.
const covers = new Map<string, { art: HTMLElement; aspect: number }>();
const colours = { paper: "", frame: "" };
let cachedTheme: string | null = null;

// Drop cached theme colours and cloned covers whenever `<html data-tint>` changes
// so a subsequent flight never flashes the previous theme's scrim or cover tint.
export function syncThemeCache(doc: Document): boolean {
  const theme = doc.documentElement?.getAttribute("data-tint") ?? "default";
  if (cachedTheme === theme) return false;
  const changed = cachedTheme !== null;
  cachedTheme = theme;
  if (changed) {
    colours.paper = "";
    colours.frame = "";
    covers.clear();
  }
  return changed;
}
// The page's box the last time a book landed, and the window it was in: where
// the next flight aims from the press (geometry.ts predictPaper). Kept across
// launches, so the first book of a session aims right too.
type Landed = { viewport: { width: number; height: number }; paper: Rect };
const LAST_PAPER_KEY = "book-flight.last-paper";
let lastPaper: Landed | null | undefined;

function readLastPaper(win: Window): Landed | null {
  if (lastPaper !== undefined) return lastPaper;
  try {
    const raw = win.localStorage.getItem(LAST_PAPER_KEY);
    lastPaper = raw ? (JSON.parse(raw) as Landed) : null;
  } catch {
    lastPaper = null;
  }
  return lastPaper;
}

function writeLastPaper(win: Window, landed: Landed): void {
  lastPaper = landed;
  try {
    win.localStorage.setItem(LAST_PAPER_KEY, JSON.stringify(landed));
  } catch {
    // Storage off or full: the guess is only for this session.
  }
}

// ---- The cover ----------------------------------------------------------

function coverCell(doc: Document, path: string): HTMLElement | null {
  for (const el of doc.querySelectorAll<HTMLElement>(`[${COVER_PATH_ATTRIBUTE}]`)) {
    if (el.getAttribute(COVER_PATH_ATTRIBUTE) === path && el.getClientRects().length > 0) return el;
  }
  return null;
}

const TRANSFORM_PROPS = ["transform", "translate", "rotate", "scale"] as const;
const FLAT_PROPS = [...TRANSFORM_PROPS, "transition"];

// The cover's box as laid out, without the transforms it and its ancestors
// are drawn with: they are switched off for one synchronous layout, then put
// back while transitions are still off, so nothing starts animating. The
// flight starts from this flat box; the drawn cover is hidden under it.
function measureCover(doc: Document, cell: HTMLElement): { host: HTMLElement; box: Rect } {
  const win = doc.defaultView!;
  const control = cell.closest<HTMLElement>("button, a, [role=button]");
  const flattened: { el: HTMLElement; saved: (readonly [string, string, string])[] }[] = [];
  for (let el: HTMLElement | null = cell; el && el !== doc.documentElement; el = el.parentElement) {
    const cs = win.getComputedStyle(el);
    if (!TRANSFORM_PROPS.some((p) => !["", "none"].includes(cs.getPropertyValue(p)))) continue;
    const node = el;
    flattened.push({ el, saved: FLAT_PROPS.map((p) => [p, node.style.getPropertyValue(p), node.style.getPropertyPriority(p)] as const) });
    for (const p of FLAT_PROPS) el.style.setProperty(p, "none", "important");
  }
  const cellBox = rectOf(cell);
  const controlBox = control ? rectOf(control) : null;
  for (const pass of ["transforms", "transition"]) {
    for (const { el, saved } of flattened) {
      for (const [p, v, prio] of saved) {
        if ((p === "transition") !== (pass === "transition")) continue;
        if (v) el.style.setProperty(p, v, prio);
        else el.style.removeProperty(p);
      }
      if (pass === "transforms") void win.getComputedStyle(el).transform;
    }
  }
  return control && controlBox && coverHost(cellBox, controlBox) === "control"
    ? { host: control, box: controlBox }
    : { host: cell, box: cellBox };
}

// A copy of what flies, with its own transforms off, laid out at the size it
// has on the shelf and scaled to its layer (fitArt), so a typeset title sized
// in container units reads the same in flight as on the shelf.
function copyArt(host: HTMLElement, box: Rect): HTMLElement {
  const copy = host.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  for (const p of FLAT_PROPS) copy.style.setProperty(p, "none", "important");
  copy.style.setProperty("animation", "none", "important");
  setStyle(copy, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    margin: "0",
    visibility: "visible",
  });
  const art = host.ownerDocument.createElement("div");
  art.setAttribute(STILL_ATTRIBUTE, "");
  setStyle(art, {
    position: "absolute",
    left: "0",
    top: "0",
    width: `${box.width}px`,
    height: `${box.height}px`,
    "transform-origin": "0 0",
    "pointer-events": "none",
  });
  art.appendChild(copy);
  return art;
}

function fitArt(art: HTMLElement, layout: Rect): void {
  const w = Number.parseFloat(art.style.width) || layout.width;
  art.style.setProperty("transform", `scale(${layout.width / w})`);
}

function aspectOf(r: Rect): number {
  return r.height > 0 ? r.width / r.height : 1;
}

// ---- The page -------------------------------------------------------------

function visibleFrame(doc: Document): HTMLElement | null {
  for (const el of doc.querySelectorAll<HTMLElement>(`[${BOOK_FRAME_ATTRIBUTE}]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

// The book's pages in the frame: PDF page rasters, or the EPUB page cards
// (shadow hosts).
function pagesIn(frame: HTMLElement): HTMLElement[] {
  const rasters = [...frame.querySelectorAll<HTMLElement>(PAGE_SELECTOR)];
  if (rasters.length) return rasters;
  return [...frame.querySelectorAll<HTMLElement>("*")].filter((el) => el.shadowRoot);
}

interface PageShot {
  paper: Rect;
  paperColour: string;
  frameColour: string;
}

function measurePage(doc: Document): PageShot | null {
  const frame = visibleFrame(doc);
  if (!frame) return null;
  const win = doc.defaultView!;
  const pages = pagesIn(frame);
  const frameColour = win.getComputedStyle(frame).backgroundColor;
  const first = pages.find((p) => p.getBoundingClientRect().height > 0);
  const own = first ? win.getComputedStyle(first).backgroundColor : undefined;
  return {
    paper: paperTarget(rectOf(frame), pages.map(rectOf)),
    paperColour: opaque(own) ? own! : frameColour,
    frameColour,
  };
}

function rememberColours(page: PageShot): void {
  colours.paper = page.paperColour;
  colours.frame = page.frameColour;
}

function pageColour(doc: Document): string {
  if (colours.paper) return colours.paper;
  const probe = doc.createElement("div");
  probe.style.setProperty("background-color", "var(--page)");
  doc.body.appendChild(probe);
  const win = doc.defaultView!;
  const c = win.getComputedStyle(probe).backgroundColor;
  probe.remove();
  if (opaque(c)) return c;
  const body = win.getComputedStyle(doc.body).backgroundColor;
  return opaque(body) ? body : "Canvas";
}

// ---- The overlay --------------------------------------------------------

function overlay(doc: Document): HTMLElement {
  const el = doc.createElement("div");
  el.setAttribute(FLIGHT_ATTRIBUTE, "");
  el.setAttribute("aria-hidden", "true");
  setStyle(el, {
    position: "fixed",
    inset: "0",
    "z-index": FLIGHT_Z,
    overflow: "hidden",
    contain: "strict",
    "user-select": "none",
    "-webkit-user-select": "none",
    "touch-action": "none",
  });
  doc.body.appendChild(el);
  return el;
}

function layer(doc: Document, parent: HTMLElement, rect: Rect, colour?: string): HTMLElement {
  const el = doc.createElement("div");
  placeLayer(el, rect);
  setStyle(el, {
    position: "absolute",
    "transform-origin": "0 0",
    "will-change": "transform, opacity",
    "backface-visibility": "hidden",
    "pointer-events": "none",
  });
  if (colour) el.style.setProperty("background-color", colour);
  parent.appendChild(el);
  return el;
}

function placeLayer(el: HTMLElement, r: Rect): void {
  setStyle(el, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
}

function scrimLayer(doc: Document, parent: HTMLElement, colour: string): HTMLElement {
  const el = doc.createElement("div");
  setStyle(el, {
    position: "absolute",
    inset: "0",
    "background-color": colour,
    opacity: "0",
    "will-change": "opacity",
    "pointer-events": "none",
  });
  parent.appendChild(el);
  return el;
}

// Lay a layer out at `layout` and move it between there and the box `at`:
// in, from `at` onto its layout; out, from its layout onto `at`.
function fly(el: HTMLElement, layout: Rect, at: Rect, way: "in" | "out", ms: number): Animation {
  placeLayer(el, layout);
  const there = { transform: placeOver(layout, at) };
  const here = { transform: "none" };
  return el.animate(way === "in" ? [there, here] : [here, there], { duration: ms, easing: EASE, fill: "both" });
}

function fade(el: HTMLElement, from: number, to: number, ms: number, delay = 0, easing = "linear"): Animation {
  return el.animate([{ opacity: from }, { opacity: to }], { duration: ms, delay, easing, fill: "both" });
}

// Opacity that reaches `to` at `share` of `ms` and holds there.
function fadeEarly(el: HTMLElement, from: number, to: number, ms: number, share: number): Animation {
  return el.animate(
    [
      { opacity: from, offset: 0 },
      { opacity: to, offset: share },
      { opacity: to, offset: 1 },
    ],
    { duration: ms, easing: "linear", fill: "both" },
  );
}

// ---- One flight at a time -------------------------------------------------

// A flight a new one finishes where it stands: the overlay goes, the shelf's
// cover comes back, and a change still waiting under it is made.
let active: { finish(): void } | null = null;

function finishActive(): void {
  const prev = active;
  active = null;
  prev?.finish();
}

// A dip through a scrim of `colour`: up, the change under it, down. Returns
// the change, to be made early.
function dip(doc: Document, colour: string, change: () => void, ms: number): () => void {
  finishActive();
  const top = overlay(doc);
  const scrim = scrimLayer(doc, top, colour);
  let changed = false;
  const run = () => {
    if (changed) return;
    changed = true;
    change();
  };
  const done = () => {
    run();
    if (pendingOpen === run) pendingOpen = null;
    top.remove();
    if (active === flight) active = null;
  };
  const flight = { finish: done };
  active = flight;
  void fade(scrim, 0, 1, ms / 2).finished.then(() => {
    if (active !== flight) return;
    run();
    settleEntrances(doc);
    void fade(scrim, 1, 0, ms / 2).finished.then(done, done);
  }, done);
  return run;
}

// ---- Opening ----------------------------------------------------------------

export interface BookOpening {
  // Once the scrim hides the shelf: what the press sets off on the main
  // thread waits for it (docs/pitfall/1024).
  readonly presented: Promise<void>;
  // Put the reader up under the overlay, once the scrim hides the shelf.
  commit(show: () => void): void;
  // The book could not be opened: the cover is put back.
  abandon(): void;
}

// A reader waiting under a flight to be put up (BookOpening.commit).
let pendingOpen: (() => void) | null = null;

// Whatever the session does next to the reader has to land after it is put
// up, so it calls this first: a reader still waiting is put up now.
export function flushBookOpen(): void {
  const open = pendingOpen;
  pendingOpen = null;
  open?.();
}

function plainOpening(doc: Document | undefined, ms: number): BookOpening {
  return {
    presented: Promise.resolve(),
    commit(show) {
      if (!doc?.defaultView || visibleFrame(doc)) {
        show();
        return;
      }
      syncThemeCache(doc);
      pendingOpen = dip(doc, colours.frame || pageColour(doc), show, ms);
    },
    abandon() {},
  };
}

export function beginBookOpen(path: string | null, { doc = globalThis.document }: { doc?: Document } = {}): BookOpening {
  if (!doc?.defaultView || !path) return plainOpening(doc, PLAIN_MS);
  syncThemeCache(doc);
  if (reducedMotion(doc)) return plainOpening(doc, REDUCED_MS);
  const cell = coverCell(doc, path);
  if (!cell || !onScreen(rectOf(cell), viewportOf(doc))) return plainOpening(doc, PLAIN_MS);
  finishActive();
  const win = doc.defaultView;
  const { host, box } = measureCover(doc, cell);
  const art = copyArt(host, box);
  const aspect = aspectOf(box);
  covers.set(path, { art, aspect });
  const paperColour = pageColour(doc);

  const hidden = host.style.getPropertyValue("visibility");
  host.style.setProperty("visibility", "hidden");
  const top = overlay(doc);
  const scrim = scrimLayer(doc, top, colours.frame || paperColour);
  const paper = layer(doc, top, box, paperColour);
  paper.style.setProperty("opacity", "0");
  const cover = layer(doc, top, box);
  fitArt(art, box);
  cover.appendChild(art);
  for (const el of [paper, scrim]) el.style.setProperty("transition", "background-color 120ms linear");
  const scrimIn = fade(scrim, 0, 1, OPEN_MS * SCRIM_SHARE, 0, EASE);
  scrimIn.currentTime = FIRST_FRAME_MS;

  let over = false;
  let committed = false;
  let scrimUp = false;
  let pendingShow: (() => void) | null = null;
  let openHook: (() => void) | null = null;
  let stopWatch: (() => void) | null = null;
  let landing: number | undefined;
  let commitCap: number | undefined;
  let presentedNow = () => {};
  const presented = new Promise<void>((r) => (presentedNow = r));
  const claim = claimFirstScreen();

  const cleanup = () => {
    if (over) return;
    over = true;
    stopWatch?.();
    win.clearTimeout(landing);
    win.clearTimeout(commitCap);
    gate.cancel();
    claim.release();
    if (openHook && pendingOpen === openHook) pendingOpen = null;
    art.remove();
    top.remove();
    if (host.isConnected) {
      if (hidden) host.style.setProperty("visibility", hidden);
      else host.style.removeProperty("visibility");
    }
    presentedNow();
    pendingShow?.();
    if (active === flight) active = null;
  };
  const flight = { finish: cleanup };
  active = flight;

  const gate = createRevealGate((why) => {
    if (over) return;
    if (why === "cap") claim.release();
    top.style.setProperty("pointer-events", "none");
    void fade(top, 1, 0, REVEAL_MS, 0, EASE).finished.then(cleanup, cleanup);
  });
  void claim.painted.then(() => {
    if (!over) gate.painted();
  });

  // From the press, toward where the page is predicted to be. The flight lands
  // when both the move is over and the page's real box is known (settle); if
  // that box is elsewhere, the cover glides onto it first.
  const aimed = predictPaper(viewportOf(doc), aspect, readLastPaper(win));
  const aimedCover = coverOnPaper(aimed, aspect);
  fitArt(art, aimedCover);
  const moves = [
    fly(paper, aimed, box, "in", OPEN_MS),
    fly(cover, aimedCover, box, "in", OPEN_MS),
    fadeEarly(paper, 0, 1, OPEN_MS, PAPER_IN_SHARE),
  ];
  for (const a of moves) a.currentTime = FIRST_FRAME_MS;
  let landsAt = win.performance.now() + OPEN_MS - FIRST_FRAME_MS;
  let moved = false;
  let settled: Rect | null | undefined;
  const arrive = () => {
    moved = true;
    land();
  };
  const land = () => {
    if (over || !moved || settled === undefined) return;
    gate.landed();
  };
  // The page is elsewhere: from wherever the layers are drawn now (their
  // on-screen boxes; the flight is translate and scale only), onto it, over
  // what is left of the flight or CORRECT_MS, whichever is longer.
  const bend = (target: Rect) => {
    const onPaper = coverOnPaper(target, aspect);
    const ms = Math.max(CORRECT_MS, landsAt - win.performance.now());
    const paperNow = rectOf(paper);
    const coverNow = rectOf(cover);
    moves[0].cancel();
    moves[1].cancel();
    fitArt(art, onPaper);
    fly(paper, target, paperNow, "in", ms);
    fly(cover, onPaper, coverNow, "in", ms);
    win.clearTimeout(landing);
    moved = false;
    landsAt = win.performance.now() + ms;
    landing = win.setTimeout(arrive, ms);
  };
  landing = win.setTimeout(arrive, OPEN_MS - FIRST_FRAME_MS);

  // The page's box, once it holds still under the scrim.
  const settle = () => {
    if (over) return;
    const page = measurePage(doc);
    if (page) {
      rememberColours(page);
      paper.style.setProperty("background-color", page.paperColour);
      scrim.style.setProperty("background-color", page.frameColour);
      writeLastPaper(win, { viewport: viewportOf(doc), paper: page.paper });
    }
    settled = page?.paper ?? null;
    // A few pixels off is not worth a second move.
    if (settled && !rectsClose(settled, aimed, 4)) bend(settled);
    else land();
  };

  const show = (put: () => void) => {
    win.clearTimeout(commitCap);
    if (openHook && pendingOpen === openHook) pendingOpen = null;
    pendingShow = null;
    put();
    committed = true;
    win.requestAnimationFrame(() => {
      settleEntrances(doc);
      if (!over) stopWatch = whenStable(() => measurePage(doc)?.paper ?? null, settle, { timeoutMs: 250 });
    });
  };

  // The rest of the press waits for the scrim to be opaque: nothing changes
  // under it before, and the long renders it sets off do not hold up the
  // overlay's first frames (docs/pitfall/1024).
  const scrimDone = () => {
    scrimUp = true;
    presentedNow();
    if (pendingShow) {
      pendingShow();
    } else if (!over && !committed) {
      commitCap = win.setTimeout(() => {
        if (!over && !committed) cleanup();
      }, HOLD_CAP_MS);
    }
  };
  void scrimIn.finished.then(scrimDone, scrimDone);

  return {
    presented,
    commit(put) {
      if (over) {
        put();
        return;
      }
      pendingShow = () => show(put);
      openHook = () => pendingShow?.();
      pendingOpen = openHook;
      if (scrimUp) pendingShow();
    },
    abandon() {
      if (over || committed) return;
      // The cover has not left the shelf: the overlay lifts off it.
      pendingShow = null;
      top.style.setProperty("pointer-events", "none");
      void fade(top, 1, 0, REVEAL_MS, 0, EASE).finished.then(cleanup, cleanup);
    },
  };
}

// ---- Closing ------------------------------------------------------------------

function plainClose(doc: Document, close: () => void, ms: number): void {
  const frame = visibleFrame(doc);
  if (!frame) {
    close();
    return;
  }
  dip(doc, doc.defaultView!.getComputedStyle(frame).backgroundColor, () => flushSync(close), ms);
}

export function closeBookToCover(
  path: string | null,
  close: () => void,
  doc: Document | undefined = globalThis.document,
): void {
  if (!doc?.defaultView) {
    close();
    return;
  }
  syncThemeCache(doc);
  const memory = path ? covers.get(path) : undefined;
  if (reducedMotion(doc)) return plainClose(doc, close, REDUCED_MS);
  if (!path || !memory) return plainClose(doc, close, PLAIN_MS);
  const page = measurePage(doc);
  finishActive();
  if (!page) {
    close();
    return;
  }
  const win = doc.defaultView;
  rememberColours(page);
  const top = overlay(doc);
  const scrim = scrimLayer(doc, top, page.frameColour);
  const paper = layer(doc, top, page.paper, page.paperColour);
  const onPaper = coverOnPaper(page.paper, memory.aspect);
  const cover = layer(doc, top, onPaper);
  fitArt(memory.art, onPaper);
  cover.appendChild(memory.art);
  // The page dissolves into its paper, and the cover comes up on it.
  const outMs = CLOSE_MS * CONTENT_OUT_SHARE;
  const scrimIn = fade(scrim, 0, 1, outMs);
  fade(paper, 0, 1, outMs);
  fade(cover, 0, 1, CLOSE_MS * COVER_IN_SHARE);

  let over = false;
  let closed = false;
  let host: HTMLElement | null = null;
  // The shelf, under the overlay. Synchronous, so its cover can be hidden
  // before a frame of it is drawn.
  const commit = () => {
    if (closed) return;
    closed = true;
    flushSync(close);
    settleEntrances(doc);
  };
  const finish = () => {
    if (over) return;
    over = true;
    commit();
    memory.art.remove();
    top.remove();
    if (host?.isConnected) host.style.removeProperty("visibility");
    if (active === flight) active = null;
  };
  const flight = { finish };
  active = flight;

  // The cover's cell once the shelf is drawn: hidden, and the paper and the
  // cover shrink into it while the shelf comes through the scrim.
  const land = (cell: HTMLElement | null) => {
    if (over) return;
    if (!cell) {
      void fade(top, 1, 0, SHELF_IN_MS, 0, EASE).finished.then(finish, finish);
      return;
    }
    if (!onScreen(rectOf(cell), viewportOf(doc))) cell.scrollIntoView({ block: "center", inline: "nearest" });
    const shot = measureCover(doc, cell);
    host = shot.host;
    host.style.setProperty("visibility", "hidden");
    const ms = CLOSE_MS - outMs;
    const moves = [
      fly(paper, page.paper, shot.box, "out", ms),
      fly(cover, onPaper, shot.box, "out", ms),
      fade(scrim, 1, 0, ms, 0, EASE),
    ];
    void Promise.all(moves.map((a) => a.finished)).then(finish, finish);
  };

  void scrimIn.finished.then(() => {
    if (over) return;
    commit();
    // A frame for what mounts with the shelf in its effects (Lumen into his
    // slots), and more for a shelf that draws its covers late.
    let tries = 0;
    const look = () => {
      if (over) return;
      const cell = coverCell(doc, path);
      if (cell || ++tries > CELL_WAIT_FRAMES) land(cell);
      else win.requestAnimationFrame(look);
    };
    win.requestAnimationFrame(look);
  }, finish);
}
