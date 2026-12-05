import type { VisualLibrary, VisualSpec, VisualViewport } from "../contract";

export interface FrameAssets {
  runtime: string;
  libraries: Partial<Record<VisualLibrary, { js: string; css?: string }>>;
}

const bundled = typeof import.meta.env?.BASE_URL === "string"
  ? import.meta.glob<FrameAssets>("./built-assets.ts", { eager: true, import: "default" })["./built-assets.ts"]
  : undefined;

const stylesheet = `
  * { box-sizing: border-box; }
  html, body, #viz-root { margin: 0; width: 100%; height: 100%; }
  html { overflow: hidden; background: var(--viz-bg); color: var(--viz-fg); font: 14px/1.4 system-ui, sans-serif; }
  button, input, select, textarea { font: inherit; accent-color: var(--viz-accent); }
  button, input[type=range], select { min-height: 44px; }
  :focus-visible { outline: 2px solid var(--viz-accent); outline-offset: 2px; }
  html[data-paused] *, html[data-paused] *::before, html[data-paused] *::after { animation-play-state: paused !important; }
  html[data-reduced-motion] *, html[data-reduced-motion] *::before, html[data-reduced-motion] *::after {
    animation-duration: 0s !important; transition-duration: 0s !important; scroll-behavior: auto !important;
  }
`;

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function scriptText(code: string): string {
  // Leave newlines untouched so the runtime can report source line numbers.
  return code.replace(/<\/script/gi, (end) => end.replace("/", "\\/"));
}

export function assembleFrameDocument(
  spec: VisualSpec,
  viewport: VisualViewport,
  session: string,
  assets: FrameAssets,
  nonce?: string,
): string {
  const token = nonce && /^[a-zA-Z0-9+/_=-]+$/.test(nonce) ? nonce : undefined;
  const nonceAttribute = token ? ` nonce="${token}"` : "";
  const inline = token ? `'nonce-${token}'` : "'unsafe-inline'";
  const policy = `default-src 'none'; script-src ${inline}; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`;
  const requested = [...new Set(spec.libraries)].map((name) => {
    const library = assets.libraries[name];
    if (!library) throw new Error(`Visual library unavailable: ${name}`);
    return library;
  });
  const styles = [stylesheet, ...requested.flatMap(({ css }) => css ? [css] : [])].join("\n");
  const scripts = requested.map(({ js }) => `<script${nonceAttribute}>${scriptText(js)}</script>\n`).join("");
  const prefix = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n<style>${styles}</style>\n</head><body><div id="viz-root"></div>\n${scripts}`;
  const runtime = scriptText(assets.runtime);
  // Keep model lines distinct from the bootstrap even when both scripts report about:srcdoc.
  const modelOffset = (prefix + runtime).split(/\r\n|[\n\r\u2028\u2029]/).length + 4;
  const attrs = `data-session="${escapeAttribute(session)}" data-viewport="${escapeAttribute(JSON.stringify(viewport))}" data-webgl="${spec.libraries.includes("three")}" data-model-offset="${modelOffset}"`;
  return `${prefix}<script${nonceAttribute} ${attrs}>${runtime}</script>\n</body></html>`;
}

/** The self-contained srcdoc for one visual, with no app origin. */
export function buildFrameDocument(spec: VisualSpec, viewport: VisualViewport, session: string): string {
  if (!bundled) throw new Error("The visual frame assets must be loaded through Vite");
  const marker = document.querySelector<HTMLScriptElement>("#visual-frame-nonce");
  return assembleFrameDocument(spec, viewport, session, bundled, marker?.nonce);
}
