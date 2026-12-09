// One formula of a cover line as KaTeX markup. The same katex the chat's
// rehype-katex runs, with trust off, so TeX can never emit links, images or
// attributes of its own. A formula KaTeX cannot parse is null, and the cover
// shows it as the text it was, not a red error box.

import katex from "katex";

export function inlineTex(tex: string, display = false): string | null {
  try {
    return katex.renderToString(tex, { displayMode: false, throwOnError: true, trust: false, strict: false });
  } catch {
    if (!display) return null;
    try {
      return katex.renderToString(tex, { displayMode: true, throwOnError: true, trust: false, strict: false });
    } catch {
      return null;
    }
  }
}
