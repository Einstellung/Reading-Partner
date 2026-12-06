// The box-intel garbage marker (docs/80): Intel's items, out of the box on
// every device. A pass marks each box file the matcher calls Intel's, and the
// housekeeper purges it from the remote before removing it here, the way it
// takes any synced file. Nothing else in the box is marked, so a device that
// has nothing of Intel's left marks nothing; one that pulls an item an old
// build wrote marks it again on its next pass.

import type { GarbageMarker, Mark } from "../housekeeper";
import { isIntelLeftover } from "./retired";
import { BOX_DIR } from "./store";

export const BOX_INTEL_MARKER = "box-intel";

const ITEM_FILE = /^b-[0-9a-f]{32}\.json$/;

export const boxIntelMarker: GarbageMarker = {
  name: BOX_INTEL_MARKER,
  async mark({ io }) {
    const marks: Mark[] = [];
    for (const entry of await io.list(BOX_DIR)) {
      if (!entry.isFile || !ITEM_FILE.test(entry.name)) continue;
      const path = `${BOX_DIR}/${entry.name}`;
      const text = await io.readText(path);
      if (text === null) continue;
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        continue;
      }
      if (isIntelLeftover(value)) marks.push({ path, action: "delete", reason: "left by Intel, removed 2026-11" });
    }
    return marks;
  },
};
