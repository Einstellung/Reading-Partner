// The device preview page (docs/platform/726, "设备预览"): the demo app in one
// frame per form factor, side by side or one at a time. This file is the page's
// arithmetic — which devices, what URL each frame loads, how the frames are
// packed into the window — so it can be tested; devices-page.ts draws it.

export type DeviceKind = "phone" | "tablet" | "desktop";

export interface Device {
  id: string;
  label: string;
  kind: DeviceKind;
  // The viewport the app sees, in CSS pixels.
  width: number;
  height: number;
  // Query parameters the frame needs to come up as this device.
  params: Record<string, string>;
}

const PHONE = { shell: "phone", touch: "1" };
const TABLET = { shell: "desktop", touch: "1" };

export const DEVICES: readonly Device[] = [
  { id: "desktop", label: "Desktop", kind: "desktop", width: 1440, height: 900, params: {} },
  { id: "ipad-landscape", label: "iPad landscape", kind: "tablet", width: 1180, height: 820, params: TABLET },
  { id: "ipad-portrait", label: "iPad portrait", kind: "tablet", width: 820, height: 1180, params: TABLET },
  { id: "phone-portrait", label: "iPhone portrait", kind: "phone", width: 393, height: 852, params: PHONE },
  { id: "phone-landscape", label: "iPhone landscape", kind: "phone", width: 852, height: 393, params: PHONE },
];

// The bezel around the screen. A desktop gets a window title bar instead.
export interface Chrome {
  side: number;
  top: number;
  radius: number;
  screenRadius: number;
}

export function chromeOf(kind: DeviceKind): Chrome {
  if (kind === "phone") return { side: 14, top: 14, radius: 58, screenRadius: 44 };
  if (kind === "tablet") return { side: 24, top: 24, radius: 44, screenRadius: 20 };
  return { side: 1, top: 30, radius: 10, screenRadius: 0 };
}

export interface Size {
  w: number;
  h: number;
}

/** The device with its bezel, unscaled. */
export function outerSize(d: Device): Size {
  const c = chromeOf(d.kind);
  return { w: d.width + 2 * c.side, h: d.height + c.top + c.side };
}

// The page's own parameters; everything else on its URL (scenario, ...) is
// handed to every frame.
export const PAGE_PARAMS = ["layout", "target"] as const;

/**
 * Where the frames load from: `?target=` when it is an http(s) URL (another
 * branch's demo server), otherwise this page's own origin.
 */
export function targetBase(search: string, ownOrigin: string): string {
  const raw = new URLSearchParams(search).get("target");
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin + "/";
    } catch {
      // Not a URL: fall back to this server.
    }
  }
  return ownOrigin + "/";
}

/** The frame's URL: the page's pass-through parameters, then the device's own on top. */
export function frameSrc(d: Device, search: string, ownOrigin: string): string {
  const url = new URL(targetBase(search, ownOrigin));
  for (const [k, v] of new URLSearchParams(search)) {
    if (!(PAGE_PARAMS as readonly string[]).includes(k)) url.searchParams.set(k, v);
  }
  for (const [k, v] of Object.entries(d.params)) url.searchParams.set(k, v);
  return url.toString();
}

/** `all`, or the id of the one device shown large. */
export function readLayout(search: string): string {
  const raw = new URLSearchParams(search).get("layout");
  return raw && DEVICES.some((d) => d.id === raw) ? raw : "all";
}

export interface Packing {
  // Indices into the sizes, row by row.
  rows: number[][];
  scale: number;
}

/**
 * Put the frames into rows, in order, at one common scale (so they keep their
 * real proportions to each other), choosing the split into rows that gives the
 * largest scale. `gap` and `label` are screen pixels that do not scale: the
 * space between frames, and the caption line above each.
 */
export function packRows(sizes: readonly Size[], avail: Size, gap: number, label: number): Packing {
  const n = sizes.length;
  let best: Packing = { rows: [sizes.map((_, i) => i)], scale: 0 };
  // Each bit of `cuts` says whether a new row starts after that frame.
  for (let cuts = 0; cuts < 1 << Math.max(0, n - 1); cuts++) {
    const rows: number[][] = [[]];
    for (let i = 0; i < n; i++) {
      rows[rows.length - 1].push(i);
      if (i < n - 1 && cuts & (1 << i)) rows.push([]);
    }
    let scale = Infinity;
    let tallest = 0;
    for (const row of rows) {
      const w = row.reduce((s, i) => s + sizes[i].w, 0);
      scale = Math.min(scale, (avail.w - gap * (row.length - 1)) / w);
      tallest += Math.max(...row.map((i) => sizes[i].h));
    }
    scale = Math.min(scale, (avail.h - gap * (rows.length - 1) - label * rows.length) / tallest);
    if (scale > best.scale) best = { rows, scale };
  }
  return best;
}

/** The scale for one device shown on its own: as large as fits, never above 1. */
export function fitOne(size: Size, avail: Size, label: number): number {
  return Math.max(0, Math.min(1, avail.w / size.w, (avail.h - label) / size.h));
}
