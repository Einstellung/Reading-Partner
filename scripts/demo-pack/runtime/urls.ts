// Addresses inside the pack: which frame URL runs which side on which device,
// and which packed file a URL the app asks for stands for.

export type Device = "tablet" | "phone";

export const DEVICES: Record<Device, { name: string; w: number; h: number; shell: string; statusBar: number }> = {
  tablet: { name: "iPad", w: 1194, h: 834, shell: "desktop", statusBar: 0 },
  // The app gets the screen below a drawn status bar: a browser gives it no
  // safe-area inset, so it would otherwise start under the island.
  phone: { name: "iPhone", w: 390, h: 844, shell: "phone", statusBar: 50 },
};

/** The page itself, opened as one side of the pack on one device. */
export function frameUrl(page: string, side: number, device: Device, scenario: string, touch = true): string {
  const q = new URLSearchParams({
    "pack-frame": "1",
    "pack-side": String(side),
    "pack-device": device,
    scenario,
    shell: DEVICES[device].shell,
    touch: touch ? "1" : "0",
    // Both devices are iOS whatever drives them: with the mouse (touch=0) the
    // app would otherwise take the host for macOS and drop iOS-only parts.
    os: "ios",
  });
  return `${page.split(/[?#]/)[0]}?${q}`;
}

/**
 * The packed path `url` names, or null. Only URLs on the page's own scheme and
 * host count, so the app's absolute "/pdfium/pdfium.wasm" (resolved against a
 * file:// page it becomes file:///pdfium/pdfium.wasm, or file:///C:/pdfium/...
 * on Windows) maps and nothing else does.
 */
export function packedPath(url: string, base: string, has: (path: string) => boolean): string | null {
  let u: URL;
  let b: URL;
  try {
    u = new URL(url, base);
    b = new URL(base);
  } catch {
    return null;
  }
  if (u.protocol !== b.protocol || u.host !== b.host) return null;
  let path: string;
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  if (u.protocol === "file:") path = path.replace(/^\/[A-Za-z]:(?=\/)/, "");
  return has(path) ? path : null;
}

/** Point every root-relative url(...) in `css` that `map` knows at what it returns. */
export function rewriteCssUrls(css: string, map: (path: string) => string | null): string {
  return css.replace(/url\(\s*(['"]?)(\/[^'")\s]+)\1\s*\)/g, (whole, quote: string, path: string) => {
    const to = map(path);
    return to ? `url(${quote}${to}${quote})` : whole;
  });
}
