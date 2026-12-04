// Linked operation, the frame's half: report the user's clicks and scrolls to
// the comparison page, and replay the ones it relays from the other frames.

import { INTERACTIVE, labelOf, pickCandidate, scrollRatio, type ClickSig } from "./mirror";

const visible = (el: Element) => el.getClientRects().length > 0;

function describe(el: Element): { tag: string; label: string } {
  return {
    tag: el.tagName.toLowerCase(),
    label: labelOf({ aria: el.getAttribute("aria-label"), title: el.getAttribute("title"), text: el.textContent }),
  };
}

function controls(doc: Document): Element[] {
  return Array.from(doc.querySelectorAll(INTERACTIVE)).filter(visible);
}

function press(win: typeof window, el: Element) {
  const r = el.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, composed: true, view: win, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  const pointer = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
  el.dispatchEvent(new win.PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  el.dispatchEvent(new win.MouseEvent("mousedown", { ...at, buttons: 1 }));
  el.dispatchEvent(new win.PointerEvent("pointerup", pointer));
  el.dispatchEvent(new win.MouseEvent("mouseup", at));
  (el as HTMLElement).focus?.({ preventScroll: true });
  el.dispatchEvent(new win.MouseEvent("click", at));
}

/** The biggest visible element that scrolls: the page's main column on every shell. */
function mainScroller(doc: Document): Element | null {
  let best: Element | null = null;
  let area = 0;
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    if (el.scrollHeight <= el.clientHeight + 4) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== "auto" && oy !== "scroll") continue;
    const a = el.clientWidth * el.clientHeight;
    if (a > area) {
      area = a;
      best = el;
    }
  }
  return best;
}

export function installMirror(win: typeof window): void {
  const doc = win.document;
  let lastInput = 0;
  let applying = 0;
  const mark = () => (lastInput = Date.now());
  for (const type of ["wheel", "touchmove", "pointerdown", "keydown"]) win.addEventListener(type, mark, { capture: true, passive: true });

  doc.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted) return;
      const el = (e.target as Element | null)?.closest?.(INTERACTIVE);
      if (!el) return;
      const { tag, label } = describe(el);
      if (!label) return;
      const same = controls(doc).filter((c) => {
        const d = describe(c);
        return d.tag === tag && d.label === label;
      });
      const sig: ClickSig = { tag, label, index: Math.max(0, same.indexOf(el)) };
      win.parent.postMessage({ type: "pack:click", sig }, "*");
    },
    true,
  );

  // Finding the main scroller walks the whole DOM: once per gesture, not per event.
  let cached: { el: Element | null; at: number } = { el: null, at: 0 };
  const main = () => {
    if (Date.now() - cached.at > 1000) cached = { el: mainScroller(doc), at: Date.now() };
    return cached.el;
  };
  let queued: Element | null = null;
  doc.addEventListener(
    "scroll",
    (e) => {
      if (Date.now() - applying < 400 || Date.now() - lastInput > 1200 || queued) return;
      const target = e.target === doc ? doc.scrollingElement : (e.target as Element);
      if (!target) return;
      queued = target;
      win.requestAnimationFrame(() => {
        queued = null;
        if (target !== main()) return;
        win.parent.postMessage({ type: "pack:scroll", ratio: scrollRatio(target.scrollTop, target.scrollHeight, target.clientHeight) }, "*");
      });
    },
    { capture: true, passive: true },
  );

  win.addEventListener("message", (e) => {
    if (e.source !== win.parent) return;
    const m = e.data as { type?: string; sig?: ClickSig; ratio?: number } | null;
    if (!m || typeof m !== "object") return;
    if (m.type === "pack:apply-click" && m.sig) {
      const list = controls(doc);
      const i = pickCandidate(m.sig, list.map(describe));
      if (i >= 0) press(win, list[i]);
    } else if (m.type === "pack:apply-scroll" && typeof m.ratio === "number") {
      const el = mainScroller(doc);
      if (!el) return;
      applying = Date.now();
      el.scrollTop = m.ratio * (el.scrollHeight - el.clientHeight);
    }
  });
}
