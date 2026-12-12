// Settings › Experiments (docs/reading/688 「Experiments」): the features that
// are not finished, each behind a switch that is off until this device turns it
// on. The shipped app shows reading and nothing else by default.
//
// Off hides a feature from the screen and nothing more: no entry, no screen, no
// place the companion can take the reader to. Nothing is deleted, so turning it
// back on finds everything where it was.
//
// Intel (removed 2026-11) and Meals (moved out to a separate app, 2026-12) had
// switches here; migrateExperiments drops their keys from a stored map.

import type { MessageKey } from "../../i18n/translate";

export type ExperimentId = "companion" | "audiobook";

export interface Experiment {
  id: ExperimentId;
  // Catalog keys (i18n/messages/settings). The name takes {name}, the
  // companion's current name, which only the companion's entry uses.
  name: MessageKey;
  summary: MessageKey;
  // currentPlatform() values the entry is offered on, or "all".
  hosts: "all" | readonly string[];
}

export const EXPERIMENTS: readonly Experiment[] = [
  {
    id: "companion",
    name: "settings.experiments.companion.name",
    summary: "settings.experiments.companion.summary",
    hosts: "all",
  },
  {
    id: "audiobook",
    name: "settings.experiments.audiobook.name",
    summary: "settings.experiments.audiobook.summary",
    hosts: "all",
  },
];

/** The entries offered on this platform, in registry order. */
export function experimentsFor(platform: string): Experiment[] {
  return EXPERIMENTS.filter((e) => e.hosts === "all" || e.hosts.includes(platform));
}

/** Whether a stored map has this id's own switch on. Absent, or anything but true, is off. */
export function isOn(stored: Record<string, boolean> | undefined, id: ExperimentId): boolean {
  return stored?.[id] === true;
}

/**
 * Strip retired experiment keys (`intel`, `meals`) from a stored map. Returns
 * null when neither retired key is present.
 */
export function migrateExperiments(
  stored: Record<string, boolean> | undefined,
): Record<string, boolean> | null {
  if (
    !stored ||
    (!Object.prototype.hasOwnProperty.call(stored, "intel") &&
      !Object.prototype.hasOwnProperty.call(stored, "meals"))
  ) {
    return null;
  }
  const { intel: _intel, meals: _meals, ...rest } = stored;
  return rest;
}

/** The stored map with one id set; every other key, known or not, rides through. */
export function withExperiment(
  stored: Record<string, boolean> | undefined,
  id: ExperimentId,
  on: boolean,
): Record<string, boolean> {
  return { ...stored, [id]: on };
}
