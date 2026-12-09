// The shell sidebar's two shapes and the choice between them (docs/51). The
// rendering is AppSidebar.tsx; the widths, the rules for what each shape shows,
// and where the choice is kept are here, where a test can read them.
//
// Two inputs. `atLg` is the width — below 1024px the column is always the icon
// rail, because 224px of labels costs the shelf a card on a portrait iPad — and
// `collapsed` is the reader's own choice, which only has a say from `lg` up.
// CSS carries the first input (the `lg:` variants in the class strings below)
// and React carries the second, so a rotation moves the sidebar with no
// JavaScript and no frame of the wrong width.

import { t } from "../../../i18n";
import type { PrefStore } from "./pref-store";

export const RAIL_WIDTH_PX = 52;
export const LABELLED_WIDTH_PX = 224;

// The width rule, stated once. The class strings below encode the same thing in
// Tailwind's terms; the test holds the two together.
export function sidebarWidthPx(atLg: boolean, collapsed: boolean): number {
  return atLg && !collapsed ? LABELLED_WIDTH_PX : RAIL_WIDTH_PX;
}

// Labels ride with the width: a rail has no room for them, and the name a rail
// cannot show stays available as the button's title and aria-label.
export function showsLabels(atLg: boolean, collapsed: boolean): boolean {
  return sidebarWidthPx(atLg, collapsed) === LABELLED_WIDTH_PX;
}

// Below `lg` there is nothing to choose: the sidebar is the rail either way, so
// a toggle there would be a button that changes nothing.
export function showsCollapseToggle(atLg: boolean): boolean {
  return atLg;
}

// What the toggle does next, not what it is looking at.
export function collapseToggleTitle(collapsed: boolean): string {
  return t(collapsed ? "shell.sidebar.expand" : "shell.sidebar.collapse");
}

// localStorage, like the reader panel's open state and the paper tint: a
// per-device layout choice — one account's wide desk and narrow laptop want
// different answers — read synchronously, so the first frame is already the
// sidebar the reader left and nothing flashes wide and then narrows.
export const SIDEBAR_COLLAPSED_KEY = "shell.sidebarCollapsed";

// Expanded unless the slot holds exactly the marker: the labelled column is the
// shape every screen of the shell was drawn against, and an unreadable or
// hand-edited value must not quietly move the app off it.
export function readSidebarCollapsed(store: PrefStore | null): boolean {
  try {
    return store?.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    // A storage that throws on read is a storage that is not there.
    return false;
  }
}

export function writeSidebarCollapsed(store: PrefStore | null, collapsed: boolean): void {
  try {
    store?.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // Full or disabled storage: the choice still holds for this session.
  }
}

// The class strings. Each is the rail's, plus what `lg:` adds back when the
// reader has not collapsed it — so `collapsed` drops every `lg:` variant that
// would widen the column or bring text back, and the rail becomes the shape at
// every width.
//
// Geometry is one left edge for both shapes: every row is the column's full
// inner width with 12px before its 20px icon, so a row's icon sits at the same
// x whether the column is 52 or 224 wide and does not slide while it changes;
// on the rail the 44px row is a circle round its icon. The width changes in one
// step and is never transitioned: a width transition lays out the column, the
// sheet beside it and everything centred on it again every frame. The motion
// is the sheet carried by a transform (shell-motion.ts) while the labels fade
// over the same 250ms. Under reduced motion there is no motion at all. The
// toggle is not here: it stands on the sheet (shell-sheet.ts, AppSidebar's
// ShellSidebarToggle).

// Plain padding, not the `-safe-*` utilities: the shell already wears `p-safe`
// (App.tsx), and a rail whose gutters grow with the inset stops holding its
// 44px button. 52px is that button plus the two 4px gutters.
// No fill and no rule of its own: it stands on the shell's ground, beside the
// sheet the pages are on (shell-sheet.ts).
const NAV_RAIL =
  "flex w-[3.25rem] flex-none flex-col items-stretch gap-0.5 overflow-x-hidden overflow-y-auto px-1 pt-3 pb-4";

export function sidebarNavClass(collapsed: boolean): string {
  return collapsed ? NAV_RAIL : `${NAV_RAIL} lg:w-56`;
}

// Text that leaves with the width: the row labels and the app's name. In the
// layout at every width (so the fade has something to fade), clipped by its row
// on the rail, and invisible there.
const FADE = "opacity-0 transition-opacity duration-base ease-standard motion-reduce:transition-none";

export function sidebarFadeClass(collapsed: boolean): string {
  return collapsed ? FADE : `${FADE} lg:opacity-100`;
}

// One row, in both widths. h-11 is the 44px touch target either way; the width
// is the column's, so the row grows and shrinks with it and nothing inside it
// moves. A pill, with a hover lighter than the lit pill and a spring press
// (press-spring follows the touch press ui/button.tsx marks).
const ROW = [
  "relative h-11 w-full min-w-11 flex-none justify-start gap-2.5 overflow-hidden rounded-full px-3 text-muted-foreground",
  "outline-none can-hover:hover:bg-foreground/4 can-hover:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
  "press-spring transition-[scale,background-color,color,box-shadow] duration-base ease-spring motion-reduce:transition-none",
].join(" ");

// The selected pill uses the sheet surface, including when paper tint is on.
export const SIDEBAR_ROW_ACTIVE = "bg-sheet text-foreground shadow-float can-hover:hover:bg-sheet";

// `collapsed` changes nothing about the row itself — that sameness is what keeps
// the icons still — and is taken so the call reads like its neighbours'.
export function sidebarRowClass(_collapsed: boolean): string {
  return ROW;
}

export function sidebarLabelClass(collapsed: boolean): string {
  return `min-w-0 overflow-hidden whitespace-nowrap text-[14px] font-medium ${sidebarFadeClass(collapsed)}`;
}

// The app's icon and name: the same 44px-high row in both shapes, the icon
// centred over the column of icons under it. The name fades with the width, so
// nothing in the row moves and the destinations start where they do in the
// wide shape.
export function sidebarWordmarkClass(_collapsed: boolean): string {
  return "mb-3 flex h-11 flex-none items-center gap-2.5 overflow-hidden pl-2";
}

export function sidebarNameClass(collapsed: boolean): string {
  return (
    "min-w-0 overflow-hidden whitespace-nowrap text-[15px] font-semibold tracking-[-0.015em] text-foreground " +
    sidebarFadeClass(collapsed)
  );
}

// The sync alert on Settings, ringed in the ground the column stands on.
export const SIDEBAR_ALERT_DOT_CLASS =
  "absolute left-6 top-2 h-2 w-2 rounded-full bg-status-warning ring-2 ring-shell-ground";
