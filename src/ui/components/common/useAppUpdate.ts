// The self-update state for the shell to draw (docs/76): "none" until a check
// finds a newer desktop version, then that version and how far its update got.
// The schedule and the host calls are in platform/app; this only subscribes.

import { useSyncExternalStore } from "react";
import { appUpdate } from "../../../platform/app/updater";
import type { UpdateState } from "../../../platform/app/update-policy";

export function useAppUpdate(): UpdateState {
  return useSyncExternalStore(appUpdate.subscribe, appUpdate.snapshot, appUpdate.snapshot);
}

export function startAppUpdate(): void {
  void appUpdate.updateNow();
}
