// The desk: the imperative half of the EPUB reading area, and the place the
// shell's ViewInstance is implemented (platform/app/reader-contract). Pages
// are sheets on a scrolling desk, exactly as the PDF side lays them (docs/64):
// a vertical column at fit-width, or a paged flip at fit-page; zoom scales the
// sheets; the top bar's page number is the sheet under the viewport's top.
//
// It is not a component because none of it is rendering. The pane owns one
// element and the events landing on it; everything that happens to the book
// happens here. Every event is in the app's own DOM — the sheets are shadow
// roots, not frames — so nothing here works around a frame that hears nothing.
//
// Only the sheets near the viewport carry a document (a spine document is
// cloned into every card that shows one of its pages); the others are empty
// slots of the right size, which is what keeps a 1,000-page book at a handful
// of layouts at a time.

import type {
  Annotation,
  AnnotationPopupParams,
  ReaderSelection,
  ScreenPassage,
  Tool,
  TopPassageOptions,
  ViewInstance,
  ViewState,
  ViewStats,
} from "../../../platform/app/reader-contract";
import { openExternal } from "../../../platform/app/external-link";
import { LAYOUT_SETTINGS, type ReadingLayout } from "../../engine/layout-modes";
import { PAGE_FRAME } from "../../engine/page-frame";
import { attachTouchRouter } from "../../engine/gesture/attach-touch";
import { attachPinchZoom } from "../../engine/gesture/pinch-zoom";
import { attachWheelTurn } from "../../engine/gesture/wheel-turn";
import { attachWheelZoom } from "../../engine/gesture/wheel-zoom";
import type { PagedGestureCtx } from "../../engine/gesture/context";
import { acquireEpub, ensurePagination, releaseEpub } from "../book-cache";
import {
  PAGE_GAP,
  anchorAt,
  clampZoom,
  columnPosition,
  deskMetrics,
  fitZoom,
  flipPosition,
  mountRange,
  openingEpubZoom,
  scrollForAnchor,
  settleFlip,
  visibleColumnRange,
  zoomScale,
  zoomStepDown,
  zoomStepUp,
  type DeskMetrics,
  type DeskView,
  type Zoom,
} from "../page-geometry";
import { BODY_BOX, showsThroughBody, visibleRects } from "../mark-geometry";
import { pickTopPassage, type LineBox } from "../../engine/top-passage";
import { treeBlocks } from "../top-passage-dom";
import { intersectBoxes, readingViewport, selectedOnScreen } from "../../engine/reading-focus";
import { visibleBookExcerpts } from "../reading-focus-dom";
import { createMarkPainter } from "../mark-draw";
import { createMarkLayer, type MarkLayer } from "./mark-layer";
import { createSpineTexts } from "../mark-write";
import { createCardPool } from "./card-pool";
import { createPageCard, type PageCard } from "./page-card";
import { createPageResources, readingFontsReady } from "../page-mount";
import type { Pagination } from "../paginate";
import type { EpubBook } from "../file/parse";
import {
  blockIndexAt,
  bookLinkTarget,
  takeBookLink,
  locateQuote,
  pageScroll,
  restoreTarget,
  spineStartsOf,
  statsOf,
  viewStateOf,
} from "../reader-logic";
import { extractDocumentText, runAt } from "../file/text";
import { hrefFragment, resolveZipPath } from "../../../workshop/bindery/zip";

// Sheets kept mounted beyond the visible ones, each side.
const MOUNT_MARGIN = 1;

// What the desk is painted with in each layout. The column is sheets on a desk.
// The flip is one page per screen, and a sliver of desk above and below it (or
// beside it, on a screen of another shape) reads as letterboxing rather than as
// a desk; so there the desk is painted as the paper itself: the sheet's white
// with the paper tint multiplied in, the same arithmetic the sheet's own wash
// does (engine/page-wash.ts), and the sheets lose their edge (placeCard).
export function deskStyle(layout: ReadingLayout): {
  backgroundColor: string;
  backgroundImage: string;
  backgroundBlendMode: string;
} {
  if (layout !== "paged") {
    return { backgroundColor: PAGE_FRAME.background, backgroundImage: "none", backgroundBlendMode: "normal" };
  }
  const wash = "var(--page-wash, transparent)";
  return {
    backgroundColor: PAGE_FRAME.pageBackground,
    backgroundImage: `linear-gradient(${wash}, ${wash})`,
    backgroundBlendMode: "multiply",
  };
}

function applyDeskStyle(el: HTMLElement, layout: ReadingLayout): void {
  const s = deskStyle(layout);
  el.style.backgroundColor = s.backgroundColor;
  el.style.backgroundImage = s.backgroundImage;
  el.style.backgroundBlendMode = s.backgroundBlendMode;
}

export interface EpubReaderCallbacks {
  onChangeViewState(state: ViewState): void;
  onChangeViewStats(stats: ViewStats): void;
  onQuoteHighlightChange(active: boolean): void;
  /** A mark the reader just drew, for the shell to persist (and to open on). */
  onSaveAnnotations(annotations: Annotation[]): void;
  /** Marks absorbed into a merged highlight, for the shell to drop. */
  onDeleteAnnotations?(ids: string[]): void;
  onSelectAnnotations(ids: string[]): void;
  onAnnotationPopup(params?: AnnotationPopupParams): void;
  /** The finger's selection appeared, moved on screen, or went (null). */
  onSelection(selection: ReaderSelection | null): void;
}

export interface EpubReaderController extends ViewInstance {
  /** Follow the book's own link under this viewport point, if there is one. */
  followLinkAt(clientX: number, clientY: number): boolean;
  /** Turn one page (paged) or one screen (vertical). */
  turn(direction: "prev" | "next"): void;
  currentLayout(): ReadingLayout;
  /** The sheet under a viewport point. */
  cardAt(clientX: number, clientY: number): PageCard | null;
  /**
   * The marks' half of the pointer. The pane forwards every pointer here
   * first: a down the pens take is a down the page turn never sees, and a tap
   * that lands on a mark opens it instead of turning.
   */
  markPointerDown(e: PointerEvent): boolean;
  markPointerMove(e: PointerEvent): void;
  /** False hands the up back to the pane as a click. */
  markPointerUp(e: PointerEvent): boolean;
  markPointerCancel(): void;
  markTapAt(clientX: number, clientY: number): boolean;
  /** Whether a stroke is being drawn, so the pane can claim the touch. */
  isDrawing(): boolean;
  destroy(): void;
}

export interface EpubReaderOptions {
  host: HTMLElement;
  bookId: string;
  buffer: ArrayBuffer;
  viewState: ViewState | null;
  annotations: Annotation[];
  /** Who a mark drawn here is by, the same string the PDF side is handed. */
  authorName: string;
  callbacks: EpubReaderCallbacks;
}

interface Slot {
  el: HTMLElement;
  card: PageCard | null;
  /** Resolves once the card shows its page: mounted, pictures settled, column in place. */
  shown: Promise<void> | null;
  ready: boolean;
}

/**
 * Open a book into `host` and hand back the handle the shell drives. Resolves
 * once the first sheets are on the desk; a failure to get that far rejects.
 */
export async function createEpubReader(opts: EpubReaderOptions): Promise<EpubReaderController> {
  const { host, bookId, buffer, viewState, callbacks } = opts;
  const owner = host.ownerDocument;

  const book: EpubBook = acquireEpub(bookId, buffer);
  const pagination: Pagination = await ensurePagination(bookId, book, host);
  const pagesCount = pagination.blocks.length;
  // A card finds its page's column once, when it is shown; shown against the
  // fallback face it keeps a column one early (docs/pitfall/425). A stored
  // table means the ruler never ran, so nothing has loaded the faces yet.
  await readingFontsReady();
  const resources = createPageResources(book.zip);

  // --- the desk ------------------------------------------------------------
  const scroller = owner.createElement("div");
  scroller.className = "rp-desk";
  scroller.setAttribute("data-reader-surface", "");
  scroller.style.cssText = [
    "position:relative",
    "width:100%",
    "height:100%",
    "overflow:auto",
    `background:${PAGE_FRAME.background}`,
    "overscroll-behavior:contain",
  ].join(";");
  const strip = owner.createElement("div");
  strip.className = "rp-strip";
  strip.style.position = "relative";
  scroller.append(strip);
  host.replaceChildren(scroller);

  const slots: Slot[] = [];
  for (let i = 0; i < pagesCount; i++) {
    const el = owner.createElement("div");
    el.className = "rp-slot";
    el.style.position = "absolute";
    el.dataset.page = String(i);
    strip.append(el);
    slots.push({ el, card: null, shown: null, ready: false });
  }

  // --- state --------------------------------------------------------------
  let layout: ReadingLayout = viewState?.layout ?? "vertical";
  let zoom: Zoom = openingEpubZoom(layout, viewState?.scale);
  let scale = 1;
  let pageIndex = 0;
  let pageY = 0;
  let destroyed = false;
  // Which sheet carries the cited quote, and whether painting it pulled that
  // sheet off its own column onto the one the words are in.
  let quote: { pageIndex: number; shifted: boolean } | null = null;
  const painter = createMarkPainter(owner);
  let mountedFrom = 0;
  let mountedTo = -1;
  let scrollTimer: number | null = null;

  // The touch router's live context (reading/engine/gesture). The same object
  // the PDF side fills in from its plugins: the desk answers the five methods
  // itself, and has no interaction manager or selection plugin to hand over.
  // A held finger's words are the mark layer's (textSelect, below).
  const gestures: PagedGestureCtx = {
    paged: layout === "paged",
    tool: "pointer",
    zoomedIn: false,
    scroll: { getCurrentPage: () => pageIndex + 1, getTotalPages: () => pagesCount },
    interaction: null,
    selection: null,
    textSelect: null,
    setTouchLock: null,
    viewport: null,
    indicator: null,
    resetGestures: null,
    turnToPage: null,
  };

  const viewport = () => ({ clientWidth: scroller.clientWidth, clientHeight: scroller.clientHeight });

  // Slot geometry for the layout in force. Vertical: sheets stacked with a
  // gap, centred when narrower than the desk. Paged: one viewport-sized slot
  // per page, side by side, the sheet centred in it.
  function slotSize(): { w: number; h: number; pitchX: number; pitchY: number } {
    const m = deskMetrics(layout, scale, viewport());
    return { w: m.slotWidth, h: m.slotHeight, pitchX: m.pitchX, pitchY: m.pitchY };
  }

  // Where a sheet sits on the strip. The sheet is a child of the strip rather
  // than of its slot, because it has to be able to stop showing one page and
  // start showing another without ever leaving the document.
  function placeCard(card: PageCard, i: number, m: DeskMetrics): void {
    card.setScale(scale);
    // The flip is one sheet the size of the screen (deskStyle): no edge.
    card.el.style.boxShadow = layout === "paged" ? "none" : PAGE_FRAME.pageEdge;
    card.el.style.left = `${i * m.pitchX + m.cardLeft}px`;
    card.el.style.top = `${(layout === "vertical" ? i * m.pitchY + PAGE_GAP / 2 : 0) + m.cardTop}px`;
  }

  function applyGeometry(): void {
    applyDeskStyle(scroller, layout);
    scale = zoomScale(zoom, layout, viewport());
    const m = deskMetrics(layout, scale, viewport());
    if (layout === "vertical") {
      strip.style.width = `${m.slotWidth}px`;
      strip.style.height = `${pagesCount * m.pitchY + PAGE_GAP}px`;
    } else {
      strip.style.width = `${pagesCount * m.pitchX}px`;
      strip.style.height = `${m.slotHeight}px`;
    }
    for (let i = 0; i < slots.length; i++) {
      const el = slots[i].el;
      el.style.width = `${m.slotWidth}px`;
      el.style.height = `${m.slotHeight}px`;
      el.style.left = `${i * m.pitchX}px`;
      el.style.top = `${layout === "vertical" ? i * m.pitchY + PAGE_GAP / 2 : 0}px`;
      const card = slots[i].card;
      if (card) placeCard(card, i, m);
    }
    gestures.paged = layout === "paged";
    // What "zoomed in" means to the paged gesture machine: bigger than one
    // whole page on this screen, so a swipe pans the sheet instead of turning.
    gestures.zoomedIn = scale > fitZoom("fit-page", viewport()) + 1e-3;
  }

  // --- mounting ---------------------------------------------------------------
  // Released sheets keep their document mounted (card-pool.ts). A scroll step
  // gives one sheet back and takes another for a page of the same spine
  // document, so the step costs a transform rather than a fresh clone and a
  // fresh column layout of the whole document.
  const cardPool = createCardPool<PageCard>(undefined, (card) => card.el.remove());

  function mountSlot(i: number): PageCard {
    const slot = slots[i];
    if (slot.card) return slot.card;
    const block = pagination.blocks[i];
    const card = cardPool.take(block.spine) ?? createPageCard(owner, resources);
    // The sheet may come back carrying the last page's marks and quote band.
    // Both layers are rebuilt on demand by whoever paints them.
    card.overlay?.replaceChildren();
    slot.card = card;
    if (card.el.parentNode !== strip) strip.append(card.el);
    card.el.style.visibility = "";
    placeCard(card, i, deskMetrics(layout, scale, viewport()));
    const doc = book.docs[block.spine];
    const ordinal = i - firstPageOfSpine(block.spine);
    const shown = card.show(doc, block.cfi, ordinal).then(() => {
      // The sheet is only now showing this page's column, which is the only
      // state the marks' rects can be measured against.
      if (!destroyed && slot.shown === shown) {
        slot.ready = true;
        marks.paint(card, i);
      }
    });
    slot.shown = shown;
    return card;
  }

  function unmountSlot(i: number): void {
    const slot = slots[i];
    if (!slot.card) return;
    // Hidden, not removed. A shadow host taken out of the document loses the
    // render tree of everything under it, and putting it back lays the whole
    // spine document out again — the single most expensive thing the reader
    // does, and on a scroll step it was being done every page (docs/pitfall/304).
    slot.card.el.style.visibility = "hidden";
    cardPool.give(slot.card);
    slot.card = null;
    slot.shown = null;
    slot.ready = false;
  }

  const spineStarts = spineStartsOf(pagination);
  function firstPageOfSpine(spine: number): number {
    return spineStarts.get(spine) ?? 0;
  }

  // --- the marks ----------------------------------------------------------
  // One index of a spine item's text per book, built when a mark on it is first
  // written or repaired. It is the ingestion tree's, never a card's clone's
  // (docs/pitfall/267).
  const spineOf = createSpineTexts(book);

  const marks: MarkLayer = createMarkLayer({
    owner,
    authorName: opts.authorName,
    cardAt: (x, y) => cardAt(x, y),
    pageOfCard: (card) => {
      for (let i = 0; i < slots.length; i++) if (slots[i].card === card) return i;
      return null;
    },
    cardOfPage: (i) => slots[i]?.card ?? null,
    pagination,
    spineOf,
    onSave: (annotations) => callbacks.onSaveAnnotations(annotations),
    onDelete: (ids) => callbacks.onDeleteAnnotations?.(ids),
    onSelect: (ids) => callbacks.onSelectAnnotations(ids),
    onPopup: (params) => callbacks.onAnnotationPopup(params),
    onSelection: (selection) => callbacks.onSelection(selection),
  });
  marks.reset(opts.annotations);
  gestures.textSelect = marks.textSelect;

  function visibleRange(): { first: number; last: number } {
    if (layout === "vertical") {
      return visibleColumnRange(scroller.scrollTop, scroller.clientHeight, scale, pagesCount);
    }
    const s = slotSize();
    const first = Math.max(0, Math.floor(scroller.scrollLeft / s.pitchX));
    const last = Math.min(pagesCount - 1, Math.floor((scroller.scrollLeft + scroller.clientWidth - 1) / s.pitchX));
    return { first, last: Math.max(first, last) };
  }

  function syncMounted(): void {
    const { first, last } = visibleRange();
    const { from, to } = mountRange(first, last, pagesCount, MOUNT_MARGIN);
    for (let i = mountedFrom; i <= mountedTo; i++) if (i < from || i > to) unmountSlot(i);
    for (let i = from; i <= to; i++) mountSlot(i);
    mountedFrom = from;
    mountedTo = to;
  }

  // --- position -----------------------------------------------------------------
  function readPosition(): void {
    if (layout === "vertical") {
      const at = columnPosition(scroller.scrollTop, scale, pagesCount);
      pageIndex = at.pageIndex;
      pageY = at.pageY;
    } else {
      pageIndex = flipPosition(scroller.scrollLeft, slotSize().pitchX, pagesCount);
      pageY = 0;
    }
  }

  function emit(): void {
    if (destroyed) return;
    callbacks.onChangeViewStats(statsOf({ pageIndex, pagination, layout, zoom, scale }));
    callbacks.onChangeViewState(
      viewStateOf({
        pageIndex,
        cfi: pagination.blocks[pageIndex]?.cfi ?? null,
        scale,
        layout,
        pageX: 0,
        pageY: layout === "vertical" ? Math.round(pageY) : 0,
      }),
    );
  }

  function placePage(index: number, y = 0): void {
    const i = Math.min(Math.max(0, index), pagesCount - 1);
    const to = pageScroll(layout, i, y, scale, slotSize().pitchX);
    if (to.scrollLeft !== null) scroller.scrollLeft = to.scrollLeft;
    if (to.scrollTop !== null) scroller.scrollTop = to.scrollTop;
    readPosition();
    syncMounted();
    marks.textSelect.moved();
    emit();
  }

  // Fingers on the glass. The paged strip settles onto one whole page when the
  // scrolling stops, and it must not do that under a finger that is still
  // dragging it.
  let contacts = 0;

  function onScroll(): void {
    if (destroyed) return;
    readPosition();
    syncMounted();
    if (scrollTimer !== null) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrollTimer = null;
      settle();
      emit();
    }, 120) as unknown as number;
  }
  scroller.addEventListener("scroll", onScroll, { passive: true });

  // The flip carries no CSS scroll snapping: a mandatory snap re-snaps every
  // scrollLeft the gesture machine writes, so a follow-finger drag would never
  // leave the page it started on. The strip is put back on a whole page here
  // instead, once nothing is driving it.
  function settle(): void {
    if (layout !== "paged" || contacts > 0) return;
    const to = settleFlip(scroller.scrollLeft, slotSize().pitchX, pagesCount);
    if (to === null) return;
    scroller.scrollLeft = to;
    readPosition();
  }

  // A fit follows the viewport: the sheet is re-scaled and the reader stays on
  // the page they were on.
  const observer = new ResizeObserver(() => {
    if (destroyed) return;
    const keep = { pageIndex, pageY };
    applyGeometry();
    placePage(keep.pageIndex, keep.pageY);
  });
  observer.observe(scroller);

  // --- the quote ------------------------------------------------------------------
  // The overlay carries two sublayers: the marks' and the quote's. Each clears
  // only its own, or a cited quote would wipe the page's marks off the sheet.
  function quoteLayer(card: PageCard): HTMLElement | null {
    return card.overlay ? painter.sublayer(card.overlay, "rp-quote") : null;
  }

  // A sheet a quote pulled off its own column goes back to it, so the page
  // under the number in the top bar is the page the table says it is once the
  // citation is gone.
  function restoreColumn(i: number): void {
    const card = slots[i]?.card;
    const block = pagination.blocks[i];
    const doc = card ? book.docs[block.spine] : undefined;
    if (!card || !doc) return;
    void card.show(doc, block.cfi, i - firstPageOfSpine(block.spine)).then(() => {
      if (!destroyed && slots[i].card === card) marks.paint(card, i);
    });
  }

  function clearQuote(): void {
    if (!quote) return;
    const { pageIndex: at, shifted } = quote;
    const card = slots[at]?.card;
    quote = null;
    if (card) quoteLayer(card)?.replaceChildren();
    if (shifted) restoreColumn(at);
    callbacks.onQuoteHighlightChange(false);
  }

  async function cardReady(i: number): Promise<PageCard | null> {
    const card = mountSlot(i);
    await slots[i].shown;
    return destroyed ? null : card;
  }

  async function paintQuote(i: number, searchText: string): Promise<boolean> {
    const span = locateQuote(pagination, (spine) => book.docs[spine]?.text.text, i, searchText);
    if (!span) return false;
    const target = span.pageIndex;
    if (target !== i) placePage(target);
    const card = await cardReady(target);
    if (!card?.mounted || !card.overlay) return false;
    const text = extractDocumentText(card.mounted.root);
    const start = runAt(text.runs, span.start);
    const end = runAt(text.runs, span.end);
    if (!start || !end) return false;
    const range = owner.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    // The table put the quote on this page; this device's layout may have put
    // it in a neighbouring column — a wide table sliced by the multicol lays
    // the words after it to the left of the words before it, so a page's own
    // text can run backwards. The sheet follows the words: the page number
    // stays what the table says, and the column shown is the one they are in.
    let rects = card.rectsOf(range);
    let shifted = false;
    if (rects.length > 0 && !showsThroughBody(rects) && card.showColumnOf(range)) {
      rects = card.rectsOf(range);
      shifted = true;
      // The marks were measured against the column the sheet showed before.
      marks.paint(card, target);
    }
    const bands = visibleRects(rects);
    if (bands.length === 0) return false;
    const layer = quoteLayer(card);
    if (!layer) return false;
    layer.replaceChildren();
    painter.drawQuote(layer, bands);
    quote = { pageIndex: target, shifted };
    callbacks.onQuoteHighlightChange(true);
    return true;
  }

  // --- the passage at the top ---------------------------------------------------------
  // ViewInstance.topPassage. Each sheet on screen holds its whole spine
  // document and shows one column of it, so the blocks are read off the
  // sheets' own trees and a line counts only where it shows through the
  // sheet's text block. Two sheets of one document (the foot of one page and
  // the head of the next) hold the same blocks: a block keeps its place from
  // the first sheet, and each of its lines is taken from whichever sheet shows it.
  async function topPassage(opts?: TopPassageOptions): Promise<ScreenPassage | null> {
    const { first, last } = visibleRange();
    for (let i = first; i <= last; i++) await slots[i]?.shown;
    if (destroyed) return null;
    const box = scroller.getBoundingClientRect();
    const view = { left: box.left, top: Math.max(box.top, opts?.topInset ?? 0), right: box.right, bottom: box.bottom };
    interface Gathered {
      text: string;
      lines: LineBox[];
      pages: number[];
    }
    const order: Gathered[] = [];
    const byKey = new Map<string, Gathered>();
    for (let i = first; i <= last; i++) {
      const card = slots[i]?.card;
      if (!card?.mounted) continue;
      const a = card.toViewport({ x: BODY_BOX.left, y: BODY_BOX.top });
      const b = card.toViewport({ x: BODY_BOX.right, y: BODY_BOX.bottom });
      treeBlocks(card.mounted.root, { left: a.x, top: a.y, right: b.x, bottom: b.y }).forEach((block, k) => {
        const key = `${card.spine}:${k}`;
        const had = byKey.get(key);
        if (!had) {
          const g = { text: block.text, lines: [...block.lines], pages: block.lines.map((l) => (l.onSheet ? i : -1)) };
          byKey.set(key, g);
          order.push(g);
          return;
        }
        block.lines.forEach((line, j) => {
          if (line.onSheet && had.lines[j] && !had.lines[j].onSheet) {
            had.lines[j] = line;
            had.pages[j] = i;
          }
        });
      });
    }
    const picked = pickTopPassage(order, view);
    if (!picked) return null;
    const r = picked.rect;
    const page = picked.block.pages[picked.firstShown];
    return {
      text: picked.block.text,
      pageIndex: page >= 0 ? page : pageIndex,
      rect: { left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top },
    };
  }

  // --- links --------------------------------------------------------------------------
  function cardAt(clientX: number, clientY: number): PageCard | null {
    const hit = owner.elementFromPoint(clientX, clientY);
    if (!hit) return null;
    for (const slot of slots) {
      if (slot.card && (slot.card.el === hit || slot.card.el.contains(hit))) return slot.card;
    }
    return null;
  }

  function pageOfHref(fromEntry: string, href: string): number | null {
    const entry = resolveZipPath(fromEntry, href);
    const fragment = hrefFragment(href);
    const doc = book.docs.find((d) => d.entry === entry) ?? (href.startsWith("#") ? book.docs.find((d) => d.entry === fromEntry) : undefined);
    if (!doc) return null;
    let offset = 0;
    if (fragment) {
      const el = doc.text.ids.get(fragment);
      if (el) offset = doc.text.offsets.get(el) ?? 0;
    }
    return blockIndexAt(pagination, doc.index, offset);
  }

  // --- zoom ---------------------------------------------------------------------------
  function deskView(): DeskView {
    return {
      layout,
      scale,
      clientWidth: scroller.clientWidth,
      clientHeight: scroller.clientHeight,
      scrollLeft: scroller.scrollLeft,
      scrollTop: scroller.scrollTop,
      pagesCount,
    };
  }

  /**
   * Zoom to a scale, keeping the paper under a point in the viewport where it
   * is. What a pinch and a ctrl+wheel both ask for; the buttons keep the page
   * they were on instead.
   */
  function zoomTo(next: number, centre: { vx: number; vy: number }): void {
    const wanted = clampZoom(next);
    if (Math.abs(wanted - scale) < 1e-4) return;
    const anchor = anchorAt(deskView(), centre.vx, centre.vy);
    zoom = { kind: "scale", scale: wanted };
    applyGeometry();
    const to = scrollForAnchor(deskView(), anchor, centre.vx, centre.vy);
    scroller.scrollLeft = to.scrollLeft;
    scroller.scrollTop = to.scrollTop;
    readPosition();
    syncMounted();
    emit();
  }

  // --- the gestures -------------------------------------------------------------------
  // The same router the PDF pages run under (reading/engine/gesture): the
  // finger follows and coasts in the column, drags and flips in the paged
  // strip, and a stylus is left alone for the marks. The pinch and the
  // ctrl+wheel are separate listeners on the same element, as they are there.
  gestures.turnToPage = (pageNumber: number) => {
    if (pageNumber - 1 !== pageIndex) clearQuote();
    zoom = { kind: "lock", lock: LAYOUT_SETTINGS[layout].zoom };
    applyGeometry();
    placePage(pageNumber - 1, 0);
  };
  const countDown = () => {
    contacts++;
  };
  const countUp = () => {
    contacts = Math.max(0, contacts - 1);
  };
  scroller.addEventListener("pointerdown", countDown, { capture: true });
  scroller.addEventListener("pointerup", countUp, { capture: true });
  scroller.addEventListener("pointercancel", countUp, { capture: true });
  const detachTouch = attachTouchRouter(scroller as HTMLDivElement, {
    documentId: bookId,
    ctx: { current: gestures },
  });
  const detachWheel = attachWheelZoom(scroller, {
    currentZoom: () => scale,
    requestZoom: (level, centre) => zoomTo(level, centre),
  });
  const detachWheelTurn = attachWheelTurn(scroller, {
    isPaged: () => layout === "paged",
    isZoomedIn: () => gestures.zoomedIn,
    turn: (direction) => controller.turn(direction),
  });
  const detachPinch = attachPinchZoom(scroller, {
    currentScale: () => scale,
    requestScale: (next, centre) => zoomTo(next, centre),
  });

  // --- first paint --------------------------------------------------------------------
  applyGeometry();
  const target = restoreTarget(pagination, viewState);
  placePage(target.pageIndex, target.pageY);

  const controller: EpubReaderController = {
    zoomIn: () => {
      const keep = { pageIndex, pageY };
      zoom = { kind: "scale", scale: zoomStepUp(scale) };
      applyGeometry();
      placePage(keep.pageIndex, keep.pageY);
    },
    zoomOut: () => {
      const keep = { pageIndex, pageY };
      zoom = { kind: "scale", scale: zoomStepDown(scale) };
      applyGeometry();
      placePage(keep.pageIndex, keep.pageY);
    },
    zoomReset: () => {
      const keep = { pageIndex, pageY };
      zoom = { kind: "lock", lock: LAYOUT_SETTINGS[layout].zoom };
      applyGeometry();
      placePage(keep.pageIndex, keep.pageY);
    },

    setLayout: (mode) => {
      if (mode === layout) return;
      const keep = pageIndex;
      marks.clearSelection();
      layout = mode;
      zoom = { kind: "lock", lock: LAYOUT_SETTINGS[layout].zoom };
      // Nothing the old layout had in flight — a drag, a fling, a rubber band,
      // a captured pointer — may survive into the new geometry.
      gestures.resetGestures?.();
      applyGeometry();
      gestures.setTouchLock?.(LAYOUT_SETTINGS[layout].touchLock);
      placePage(keep, 0);
    },

    navigate: (target) => {
      clearQuote();
      if (target.annotationID) {
        const page = marks.pageOf(target.annotationID);
        if (page === null) return;
        placePage(page, 0);
        const id = target.annotationID;
        // The sheet has to be mounted and its pictures settled before the mark
        // has rects to be brought onto it.
        void cardReady(page).then((card) => {
          if (card) marks.reveal(page, id);
        });
        return;
      }
      if (typeof target.pageIndex === "number") placePage(target.pageIndex, 0);
    },

    highlightQuote: async (page, req) => {
      clearQuote();
      placePage(page, 0);
      return paintQuote(Math.min(Math.max(0, page), pagesCount - 1), req.searchText);
    },

    clearQuoteHighlight: clearQuote,

    // The marks are the layer's (mark-layer.ts); the desk only says which sheet
    // is which page and hands the pointers on.
    // The tool goes to both halves: the marks decide whether to start a stroke,
    // the touch router whether the pointer was ever theirs.
    setTool: (tool?: Tool) => {
      gestures.tool = tool?.type ?? "pointer";
      marks.setTool(tool);
    },
    setAnnotations: (anns: Annotation[]) => marks.setAnnotations(anns),
    unsetAnnotations: (ids: string[]) => marks.unsetAnnotations(ids),
    selectAnnotations: (ids: string[]) => marks.selectAnnotations(ids),
    moveSelectionEnd: (end, clientX, clientY) => marks.moveSelectionEnd(end, clientX, clientY),
    saveSelection: (spec) => marks.saveSelection(spec),
    clearSelection: () => marks.clearSelection(),
    topPassage,
    readingFocus() {
      if (destroyed) return null;
      const view = readingViewport(scroller);
      if (!view) return null;
      const { first, last } = visibleRange();
      const excerpts: string[] = [];
      let shownPage: number | null = null;
      for (let i = first; i <= last; i++) {
        const slot = slots[i];
        const card = slot?.card;
        if (!slot?.ready || !card?.mounted || !intersectBoxes(card.el.getBoundingClientRect(), view)) continue;
        if (shownPage === null || i === pageIndex) shownPage = i;
        const a = card.toViewport({ x: BODY_BOX.left, y: BODY_BOX.top });
        const b = card.toViewport({ x: BODY_BOX.right, y: BODY_BOX.bottom });
        const sheet = intersectBoxes(view, { left: a.x, top: a.y, right: b.x, bottom: b.y });
        if (sheet) excerpts.push(...visibleBookExcerpts(card.mounted.root, sheet));
      }
      if (shownPage === null) return null;
      return { pageIndex: shownPage, selected: selectedOnScreen(marks.selection(), view), excerpts };
    },

    // A pointer the pens take is captured to the desk, not to the pane above
    // it: the touch router listens on the desk in the capture phase, and a
    // capture higher up would take every later event out of its reach and
    // leave the lifted contact in its books for good.
    markPointerDown: (e) => {
      if (!marks.pointerDown(e)) return false;
      try {
        scroller.setPointerCapture(e.pointerId);
      } catch {
        // The pointer may already be gone; the stroke still ends on its up.
      }
      return true;
    },
    markPointerMove: (e) => marks.pointerMove(e),
    markPointerUp: (e) => marks.pointerUp(e),
    markPointerCancel: () => marks.pointerCancel(),
    markTapAt: (x, y) => marks.tapAt(x, y),
    isDrawing: () => marks.isDrawing(),

    followLinkAt: (clientX, clientY) => {
      const card = cardAt(clientX, clientY);
      if (!card || card.spine === null) return false;
      const inner = card.shadow.elementFromPoint(clientX, clientY);
      const anchor = inner?.closest?.("a[href]");
      if (!anchor) return false;
      if (takeBookLink(anchor)) return true;
      const link = bookLinkTarget(anchor.getAttribute("href"));
      if (!link) return false;
      if (link.kind === "external") {
        openExternal(link.url);
        return true;
      }
      const page = pageOfHref(book.docs[card.spine].entry, link.href);
      if (page === null) return false;
      clearQuote();
      placePage(page, 0);
      return true;
    },

    turn: (direction) => {
      clearQuote();
      if (layout === "paged") {
        placePage(pageIndex + (direction === "next" ? 1 : -1), 0);
        return;
      }
      const step = scroller.clientHeight * 0.9;
      scroller.scrollTop += direction === "next" ? step : -step;
    },
    currentLayout: () => layout,
    cardAt,
    destroy: () => {
      destroyed = true;
      marks.pointerCancel();
      marks.clearSelection();
      detachPinch();
      detachWheelTurn();
      detachWheel();
      detachTouch();
      observer.disconnect();
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("pointerdown", countDown, { capture: true });
      scroller.removeEventListener("pointerup", countUp, { capture: true });
      scroller.removeEventListener("pointercancel", countUp, { capture: true });
      if (scrollTimer !== null) clearTimeout(scrollTimer);
      for (let i = 0; i < slots.length; i++) unmountSlot(i);
      cardPool.drain();
      resources.revoke();
      scroller.remove();
      releaseEpub(bookId);
    },
  };

  emit();
  return controller;
}
