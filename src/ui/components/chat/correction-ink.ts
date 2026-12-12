/// <reference lib="es2022.intl" />

const DURATION_MS = 350;
const FEATHER_WIDTH = 3.5;
const FAINT_OPACITY = 0.28;

interface Glyph {
  text: string;
  start: number;
  end: number;
}

function glyphs(text: string): Glyph[] {
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), ({ segment, index }) => ({
      text: segment,
      start: index,
      end: index + segment.length,
    }));
  }
  let offset = 0;
  return Array.from(text, (character) => {
    const start = offset;
    offset += character.length;
    return { text: character, start, end: offset };
  });
}

/** New glyphs from each edit, preserving the unchanged text between edits. */
export function correctedGlyphs(before: string, after: string): Glyph[] {
  const old = glyphs(before);
  const next = glyphs(after);
  let start = 0;
  let oldEnd = old.length;
  let nextEnd = next.length;
  while (start < oldEnd && start < nextEnd && old[start].text === next[start].text) start++;
  while (oldEnd > start && nextEnd > start && old[oldEnd - 1].text === next[nextEnd - 1].text) {
    oldEnd--;
    nextEnd--;
  }
  if (start === oldEnd) return next.slice(start, nextEnd);
  if (start === nextEnd) return [];

  // A bounded longest-common-subsequence pass over the changed interior.
  const columns = nextEnd - start + 1;
  const cells = (oldEnd - start + 1) * columns;
  if (cells > 1_000_000) return [];
  const common = new Uint16Array(cells);
  const at = (i: number, j: number) => (i - start) * columns + (j - start);
  for (let i = oldEnd - 1; i >= start; i--) {
    for (let j = nextEnd - 1; j >= start; j--) {
      common[at(i, j)] = old[i].text === next[j].text
        ? 1 + common[at(i + 1, j + 1)]
        : Math.max(common[at(i + 1, j)], common[at(i, j + 1)]);
    }
  }

  const changed: Glyph[] = [];
  let i = start;
  let j = start;
  while (i < oldEnd && j < nextEnd) {
    if (old[i].text === next[j].text) {
      i++;
      j++;
    } else if (common[at(i + 1, j)] >= common[at(i, j + 1)]) {
      i++;
    } else {
      changed.push(next[j++]);
    }
  }
  return changed.concat(next.slice(j, nextEnd));
}

let nextInk = 0;

// Highlight ranges paint on the original text node, preserving shaping,
// line breaks, selection and the text exposed to assistive technology.
export function animateCorrectionInk(node: HTMLSpanElement, before: string, after: string): (() => void) | undefined {
  const doc = node.ownerDocument;
  const win = doc.defaultView;
  const bubble = node.parentElement;
  const text = node.firstChild;
  if (!win || !bubble || text?.nodeType !== Node.TEXT_NODE || before === after) return;
  const motion = win.matchMedia?.("(prefers-reduced-motion: reduce)");
  if (motion?.matches) return;

  const registry = globalThis.CSS?.highlights;
  const changed = registry && typeof Highlight === "function" ? correctedGlyphs(before, after) : [];
  const style = changed.length > 0 ? doc.createElement("style") : undefined;
  const names: string[] = [];
  const highlights: Highlight[] = [];
  if (style) {
    const id = ++nextInk;
    for (let i = 0; i <= Math.ceil(FEATHER_WIDTH); i++) {
      const name = `voice-correction-${id}-${i}`;
      const highlight = new Highlight();
      names.push(name);
      highlights.push(highlight);
      registry!.set(name, highlight);
    }
    style.textContent = names.map((name) => `::highlight(${name}) {}`).join("\n");
    doc.head.append(style);
  }
  const rules = style?.sheet?.cssRules;
  const color = win.getComputedStyle(node).color;
  const inkColor = (opacity: number) => `color-mix(in srgb, ${color} ${opacity * 100}%, transparent)`;
  const add = (slot: number, start: number, end: number) => {
    const range = doc.createRange();
    range.setStart(text, start);
    range.setEnd(text, end);
    highlights[slot].add(range);
  };

  function paint(frontier: number) {
    if (!rules) return;
    for (const highlight of highlights) highlight.clear();
    const next = Math.min(changed.length, Math.ceil(frontier));
    let i = Math.max(0, Math.floor(frontier - FEATHER_WIDTH) + 1);
    let slot = 1;
    for (; i < next; i++, slot++) {
      const t = (frontier - i) / FEATHER_WIDTH;
      const opacity = FAINT_OPACITY + (1 - FAINT_OPACITY) * (1 - (1 - t) * (1 - t));
      (rules[slot] as CSSStyleRule).style.color = inkColor(opacity);
      add(slot, changed[i].start, changed[i].end);
    }
    (rules[0] as CSSStyleRule).style.color = inkColor(FAINT_OPACITY);
    for (let i = next; i < changed.length; i++) {
      const start = changed[i].start;
      while (i + 1 < changed.length && changed[i].end === changed[i + 1].start) i++;
      add(0, start, changed[i].end);
    }
  }

  bubble.dataset.voiceCorrection = "";
  bubble.style.setProperty("--voice-correction-duration", `${DURATION_MS}ms`);
  paint(0);
  const began = win.performance.now();
  let frame = win.requestAnimationFrame(step);
  motion?.addEventListener("change", stop);

  function step(now: number) {
    const progress = Math.max(0, (now - began) / DURATION_MS);
    if (progress >= 1) {
      stop();
      return;
    }
    paint(progress * (changed.length + FEATHER_WIDTH));
    frame = win!.requestAnimationFrame(step);
  }

  function stop() {
    win!.cancelAnimationFrame(frame);
    motion?.removeEventListener("change", stop);
    delete bubble!.dataset.voiceCorrection;
    bubble!.style.removeProperty("--voice-correction-duration");
    for (const name of names) registry?.delete(name);
    style?.remove();
  }

  return stop;
}
