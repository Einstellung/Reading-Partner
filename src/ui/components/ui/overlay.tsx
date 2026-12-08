// What every overlay in this app needs, in one place: the paint order it takes,
// the safe area it keeps, and the layer it registers.
//
// Paint order. One z scale, named, with the number for a layer written once
// (OVERLAY_Z). The invariant it exists to hold is that an overlay anchored to a
// trigger paints above the surface holding that trigger — nothing enforces that
// per pair, and a Select opened from a page one layer higher than the list is
// open, hit-testable and invisible (docs/pitfall/103).
//
// Safe area. Radix mounts an overlay under <body>, not inside the shell's
// `p-safe` container, so it gets none of that padding and can land under the
// notch or the home indicator (docs/pitfall/74). The env() itself stays in
// styles.css; what is chosen here is which recipe a given shape of overlay uses.
//
// Layer registration. The app's own dismiss-on-outside-press overlays cannot see
// a portalled subtree as "inside" them, so a layer announces itself instead
// (base/overlay-layer).
//
// A content component in this directory takes all three:
//
//   className={cn(OVERLAY_Z.dialog, OVERLAY_SAFE.centered, "...", className)}
//
// and renders <OverlayLayer /> among its children, so that registration mounts
// and unmounts with the portalled content rather than with the trigger.
//
// An anchored one takes a fourth thing, useOverlaySafePadding(), because half of
// its clamping is Radix's and Radix's half is JS. A dialog takes a fourth thing
// too, useDialogLayer(), because which rung it belongs on depends on the surface
// it was opened from and only that surface knows (OverlaySurface).
//
// One shape is not portalled — the full-screen page, which has to stay inside
// the phone shell's sliding surface (ui/dialog.tsx). It still takes all of the
// above: it is still fixed, so the shell's padding still misses it, and a press
// on it still has to stop belonging to whatever is underneath.

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";

import {
  bottomSheetOpen,
  pushBottomSheet,
  subscribeBottomSheet,
} from "@/ui/components/base/bottom-sheet";
import { overlayLayerOpen, pushOverlayLayer } from "@/ui/components/base/overlay-layer";
import {
  measureSafeAreaInsets,
  NO_SAFE_AREA,
  safeCollisionPadding,
  sameInsets,
  type SafeAreaInsets,
} from "@/ui/components/base/safe-area";

// The app's layers, low to high. A call site takes its layer from here rather
// than writing a number: a number invented next to this scale is how the next
// surface ends up over the overlays opened from it.
export const OVERLAY_Z = {
  // The toast stack, below the dialogs, so a notice never covers what the user
  // opened.
  toast: "z-30",
  // A page that covers the whole app rather than a box floating over it
  // (Settings).
  page: "z-[70]",
  // The app's own hand-placed floaters: the call bubble, the annotation editor,
  // the provider hint, and Lumen's top row (call key, avatar), which is on
  // screen on every page.
  floating: "z-[1000]",
  // A control that has to stay reachable over those.
  floatingTop: "z-[1001]",
  // A modal dialog and its backdrop, from wherever it was opened. Above every
  // surface that is not modal: the floaters are not only things opened over
  // the app — Lumen's call key stands on floatingTop on every page — so a
  // dialog anywhere lower leaves a control painting over its veil, live-looking
  // and dead, since Radix takes pointer events off everything outside the box
  // (docs/pitfall/1020). Under the anchored rung, or a Select opened inside the
  // dialog would open behind it (docs/pitfall/103).
  dialog: "z-[1050]",
  // Anchored to a trigger: Select and DropdownMenu. Above the whole scale,
  // because a trigger can sit on any surface in it.
  anchored: "z-[1100]",
  // The license gate's screens (docs/platform/713): a full-screen page that
  // blocks the whole app, so above everything the app can have open, anchored
  // overlays included.
  lock: "z-[1200]",
  // The confirm raised over that page (Delete account).
  lockDialog: "z-[1250]",
} as const;

// Which rung the surface a dialog is opened from stands on.
//
// A modal dialog cannot work this out for itself: it is portalled to <body>, so
// its DOM position says nothing about what opened it. Every surface the app
// can show sits under the dialog rung (docs/pitfall/211, 1020) except the
// license gate, which blocks the whole app, anchored overlays included; a
// confirm raised from that page has to clear it. So that page says which rung
// it is on, and every dialog inside it reads that off the context.
export type OverlaySurfaceLayer = "base" | "lock";

const DIALOG_LAYER: Record<OverlaySurfaceLayer, string> = {
  base: OVERLAY_Z.dialog,
  lock: OVERLAY_Z.lockDialog,
};

const OverlaySurfaceContext = createContext<OverlaySurfaceLayer>("base");

// Wraps a surface's whole subtree, triggers included. Renders no DOM of its
// own, and crosses portals: context follows the React tree, which is
// where the trigger and the portalled content are still parent and child.
export function OverlaySurface({
  layer,
  children,
}: {
  layer: OverlaySurfaceLayer;
  children: ReactNode;
}) {
  return (
    <OverlaySurfaceContext.Provider value={layer}>{children}</OverlaySurfaceContext.Provider>
  );
}

export function useDialogLayer(): string {
  return DIALOG_LAYER[useContext(OverlaySurfaceContext)];
}

export const OVERLAY_SAFE = {
  // Centred in the viewport: AlertDialog and Dialog.
  centered: "overlay-safe",
  // Pinned to the bottom edge: the toast viewport. An edge-pinned overlay only
  // needs the axis it is pinned to; its own max width keeps it off the sides.
  bottom: "bottom-safe-6",
  // Sitting on the bottom edge and as wide as the screen: the phone's sheets
  // (ui/dialog.tsx). `bottom` is a margin — it lifts a box that floats above
  // the edge off the home indicator, and that box keeps itself off the sides.
  // This one is a height, and only a height: a sheet touches all three edges on
  // purpose, its background has to reach them the way the full-screen page's
  // does, and what stays clear of the insets is the content inside it. The one
  // edge it must not reach is the top: the clamp is 85% of the viewport, so a
  // strip of what is under it always shows and a press there closes it, and
  // never more than the viewport less whatever the notch takes. The sheet
  // scrolls inside that.
  sheet: "overlay-sheet",
  // Covering the whole app: Settings, the only page shaped this way. Nothing
  // is clamped, because the overlay is the viewport — what needs the
  // insets is the column of content inside it, so this goes on that column and
  // not on the page box. Keeping the box itself full-bleed is what lets its
  // background reach the edges of the screen behind the notch while the text
  // stays clear of it. max() rather than sum, for the reason in styles.css: the
  // page's own margin has to survive a device that reports no inset, and where
  // there is one it has already cleared the notch.
  fullscreen: "pt-safe-10 pr-safe-6 pb-safe-10 pl-safe-6",
  // Anchored to a trigger: DropdownMenu and Select. This is only the size half
  // of the recipe — the position half is collisionPadding,
  // see useOverlaySafePadding. An anchored box moves rather than shrinks, so
  // the clamp that matters is Radix's, and it publishes what it worked out as
  // --radix-popper-available-*: the room left on the chosen side once the
  // collision padding is taken off. Capping the box at that turns the one case
  // shifting cannot fix — a box larger than the space it has — into a scroll
  // inside the box. The popper-level custom properties rather than the
  // per-component aliases, so the same string serves every popper overlay.
  anchored:
    "max-w-(--radix-popper-available-width) max-h-(--radix-popper-available-height)",
} as const;

// How each shape of overlay comes and goes. Entrances settle on a spring
// (styles.css, overlay-enter-spring / sheet-enter-spring); exits leave on the
// quick exit curve, so closing never waits on a settle. Every entry stops under
// reduced motion.
export const OVERLAY_MOTION = {
  // The dim behind a dialog or a sheet: a plain fade, done before the box it
  // backs has settled.
  backdrop:
    "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:overlay-enter data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:overlay-exit motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
  // A box in the middle of the screen (Dialog, AlertDialog) grows from 96% of
  // itself.
  centered:
    "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-96 data-[state=open]:overlay-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-96 data-[state=closed]:overlay-exit motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
  // A box hung on a trigger (Popover, DropdownMenu, Select) does the same from
  // the point Radix names as its transform origin — the caller's origin-(...)
  // utility — and drifts 8px off the trigger as it comes.
  anchored:
    "data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-96 data-[state=open]:overlay-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-96 data-[state=closed]:overlay-exit motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
  // A box on the bottom edge slides up from it, opaque the whole way so the
  // page never shows through it, and goes back down it.
  sheet:
    "data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=open]:sheet-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom data-[state=closed]:sheet-exit motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
  // The full-screen page fades and nothing else: it is not portalled and holds
  // fixed overlays of its own, which a scale would make resolve against it for
  // as long as the animation ran (docs/pitfall/89).
  page: "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:overlay-enter motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
} as const;

// useLayoutEffect where there is a document, useEffect where there is not.
// Rendering to a string is how several tests read a portalled overlay's markup,
// and React warns on every layout effect it meets there; the effect cannot run
// on a server anyway, so the passive one is the same nothing without the noise.
const useBeforePaint = typeof document === "undefined" ? useEffect : useLayoutEffect;

// The viewport margin an anchored overlay keeps, as the number Radix's
// collisionPadding wants.
//
// Measured before paint, not after. The state starts at NO_SAFE_AREA because the
// insets cannot be read before there is a document, and the hand-placed floaters
// position themselves in layout effects of their own (AnnotationPopup,
// CallBubble). A passive effect would hand the first painted frame
// the bare 8px gutter and move the box on the frame after — a hop on exactly the
// devices that report an inset. Measuring in the layout phase puts the update in
// the same commit: React flushes it before the browser paints, the placement
// effect re-runs with the real insets, and only the settled position is ever
// painted. On a device with no inset sameInsets returns the same object, no
// state changes, and nothing re-renders at all.
//
// Remeasured on resize (a rotation changes which edge carries the inset); the
// identity check keeps a resize from re-rendering an open overlay for nothing.
export function useOverlaySafePadding(): SafeAreaInsets {
  const [insets, setInsets] = useState<SafeAreaInsets>(NO_SAFE_AREA);

  useBeforePaint(() => {
    // Measured here, not in the updater, which React may replay on renders to
    // come (docs/pitfall/457).
    const read = () => {
      const next = measureSafeAreaInsets();
      setInsets((current) => (sameInsets(current, next) ? current : next));
    };
    read();
    window.addEventListener("resize", read);
    window.addEventListener("orientationchange", read);
    return () => {
      window.removeEventListener("resize", read);
      window.removeEventListener("orientationchange", read);
    };
  }, []);

  return useMemo(() => safeCollisionPadding(insets), [insets]);
}

export function OverlayLayer() {
  useEffect(pushOverlayLayer, []);
  return null;
}

// A press outside a hand-placed floater closes it (CallBubble, AnnotationPopup).
// pointerdown, not mousedown, and capture:
// docs/pitfall/webview/67-webkit-tap-does-not-focus-a-button.md — on touch the
// mouse events are compatibility events and taps on the top bar and the sidebar
// never reached a mousedown listener.
//
// While an overlay layer is up, every press belongs to it. A floater's own
// dialogs are such layers, portalled under <body>, so containment would read the
// press on their buttons as a press outside and close the floater out from
// under them (base/overlay-layer).
export function useCloseOnOutsidePress(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  keepOpen?: (target: Element) => boolean,
): void {
  useEffect(() => {
    function onDown(e: PointerEvent) {
      if (overlayLayerOpen()) return;
      if (e.target instanceof Element && keepOpen?.(e.target)) return;
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [ref, onClose, keepOpen]);
}

// The same registration for a sheet pinned across the bottom edge, which is one
// more thing than a layer: it is standing where the shell's corner companion
// stands (base/bottom-sheet.ts). Rendered beside <OverlayLayer /> and for the
// same reason — the component holding it stays on the React tree, and only the
// content mounts and unmounts with the sheet (docs/pitfall/80).
export function BottomSheetLayer() {
  useEffect(pushBottomSheet, []);
  return null;
}

/** Whether any such sheet is up, as a render. */
export function useBottomSheetOpen(): boolean {
  return useSyncExternalStore(subscribeBottomSheet, bottomSheetOpen, NO_SHEET);
}

const NO_SHEET = () => false;
