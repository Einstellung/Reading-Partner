// Per-device reading layout preference ("vertical" vs "paged"), stored in
// localStorage (like the sidebar preferences in sidebar-column.ts and
// shell-sidebar.ts).
//
// `reading-state.json` syncs reading position across every device. Carrying
// `layout` inside that synced file meant turning on Paged flip on an iPad
// switched the same book on a Mac/PC into a horizontal strip where vertical
// trackpad scrolling does nothing. Keeping the layout choice per device lets
// iPad flip horizontally while Mac/PC stays in continuous vertical scroll.

import type { ReadingLayout } from "../engine/layout-modes";

export const READER_LAYOUT_KEY = "reader-layout";

export interface LayoutStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isReadingLayout(value: unknown): value is ReadingLayout {
  return value === "vertical" || value === "paged";
}

function readMap(store: LayoutStore | null): Record<string, ReadingLayout> {
  let raw: string | null = null;
  try {
    raw = store?.getItem(READER_LAYOUT_KEY) ?? null;
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, ReadingLayout> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (isReadingLayout(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function readBookLayout(store: LayoutStore | null, bookId: string): ReadingLayout | null {
  return readMap(store)[bookId] ?? null;
}

export function writeBookLayout(store: LayoutStore | null, bookId: string, layout: ReadingLayout): void {
  if (!store) return;
  const map = readMap(store);
  if (map[bookId] === layout) return;
  map[bookId] = layout;
  try {
    store.setItem(READER_LAYOUT_KEY, JSON.stringify(map));
  } catch {
    // Full or disabled storage: the choice still holds for this session.
  }
}

export function browserLayoutStore(): LayoutStore | null {
  try {
    return typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}
