import { appData, onPathChanged } from "../../platform/app/appdata";
import { registerPullRoute } from "../../platform/sync/pull-routes";
import { bytesToBase64 } from "../../platform/std/base64";
import {
  VISUAL_RUNTIME_VERSION, type VisualBody, type VisualLibrary,
} from "../contract";

const LIBRARY_VERSIONS: Record<VisualLibrary, readonly string[]> = {
  d3: ["7.9.2"],
  three: ["r187", "0.187.0"],
  katex: ["0.17.0"],
};

export function visualSupported(body: VisualBody): boolean {
  return body.runtime === VISUAL_RUNTIME_VERSION && body.spec.libraries.every((name) => {
    const versions = LIBRARY_VERSIONS[name];
    const stored = body.libVersions[name];
    return !!versions && (stored === undefined || versions.includes(stored));
  });
}

const PNG_HEADER = [137, 80, 78, 71, 13, 10, 26, 10];

/** Tell a card when its first frame arrives from disk or on a later sync pull. */
export function watchVisualSnapshot(hash: string, update: (src: string | null) => void): () => void {
  if (!/^(?:[a-f0-9]{32}|[a-f0-9]{64})$/.test(hash)) return () => {};
  const path = `visuals/${hash}.png`;
  let generation = 0;
  let closed = false;
  async function read() {
    const request = ++generation;
    let src = null;
    try {
      const bytes = await appData.readBytes(path);
      if (PNG_HEADER.every((value, i) => bytes[i] === value)) src = `data:image/png;base64,${bytesToBase64(bytes)}`;
    } catch {
      // A receipt can sync before the snapshot bytes.
    }
    if (!closed && request === generation) update(src);
  }
  const refresh = (changed: string) => { if (changed === path || changed === "visuals") void read(); };
  const unpath = onPathChanged(refresh);
  const unpull = registerPullRoute({
    id: "chat-visual-snapshot",
    matches: (changed) => changed === path,
    onPulled: () => void read(),
  });
  void read();
  return () => {
    closed = true;
    unpath();
    unpull();
  };
}
