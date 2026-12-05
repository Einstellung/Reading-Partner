// Owned by the frame job (docs/reading/1007 帧与布局): the sandboxed frame's
// document — CSP, bundled libraries, the bootstrap that runs mount() and answers
// the HostToFrame protocol, including "probe" (measure) and "capture".
// Stub until that job lands.

import type { VisualSpec, VisualViewport } from "../contract";

/** The srcdoc for one frame showing `spec` at `viewport`, for `session`. */
export function buildFrameDocument(_spec: VisualSpec, _viewport: VisualViewport, _session: string): string {
  throw new Error("visuals/frame not implemented yet");
}
