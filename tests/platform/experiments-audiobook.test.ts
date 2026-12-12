import { expect, test } from "bun:test";
import { AREAS } from "../../src/i18n/areas";
import { LOCALES } from "../../src/i18n/locale";
import { EXPERIMENTS, experimentsFor, isOn, withExperiment } from "../../src/platform/experiments/registry";

test("audiobook is registered for all hosts with its settings keys", () => {
  expect(EXPERIMENTS).toContainEqual(
    expect.objectContaining({
      id: "audiobook",
      name: "settings.experiments.audiobook.name",
      summary: "settings.experiments.audiobook.summary",
      hosts: "all",
    }),
  );
});

test("audiobook is off unless explicitly enabled", () => {
  expect(isOn(undefined, "audiobook")).toBe(false);
  expect(isOn({}, "audiobook")).toBe(false);
  expect(isOn({ companion: true }, "audiobook")).toBe(false);
  expect(isOn({ audiobook: false }, "audiobook")).toBe(false);
});

test("toggling audiobook preserves the companion and unknown switches", () => {
  const stored = { companion: true, "read-aloud": false };
  const enabled = withExperiment(stored, "audiobook", true);
  const disabled = withExperiment(enabled, "audiobook", false);

  expect(stored).toEqual({ companion: true, "read-aloud": false });
  expect(enabled).toEqual({ companion: true, "read-aloud": false, audiobook: true });
  expect(isOn(enabled, "audiobook")).toBe(true);
  expect(disabled).toEqual({ companion: true, "read-aloud": false, audiobook: false });
  expect(isOn(disabled, "audiobook")).toBe(false);
});

test("audiobook is offered on every supported platform", () => {
  for (const platform of ["ios", "android", "macos", "desktop", "windows", "linux"]) {
    const offered = experimentsFor(platform).some((experiment) => experiment.id === "audiobook");
    expect({ platform, offered }).toEqual({ platform, offered: true });
  }
});

const PLACEHOLDER = /\{(\w+)\}/g;

function catalogIssues(
  area: "settings" | "reader",
  expected: Readonly<Record<string, readonly string[]>>,
): string[] {
  const issues: string[] = [];
  for (const locale of LOCALES) {
    const catalog: Readonly<Record<string, unknown>> = AREAS[area][locale];
    for (const [key, placeholders] of Object.entries(expected)) {
      const message = catalog[key];
      if (typeof message !== "string" || !message.trim()) {
        issues.push(`${locale} ${area}.${key}: expected a non-empty string`);
        continue;
      }
      const actual = [...new Set(Array.from(message.matchAll(PLACEHOLDER), (match) => match[1]))].sort();
      const wanted = [...placeholders].sort();
      if (actual.join(",") !== wanted.join(",")) {
        issues.push(`${locale} ${area}.${key}: found {${actual}}, expected {${wanted}}`);
      }
    }
  }
  return issues;
}

test("every locale has audiobook settings copy without placeholders", () => {
  const issues = catalogIssues("settings", {
    "experiments.audiobook.name": [],
    "experiments.audiobook.summary": [],
  });
  expect(issues).toEqual([]);
});

test("every locale has audiobook reader copy with the expected placeholders", () => {
  const issues = catalogIssues("reader", {
    "audiobook.open": [],
    "audiobook.lessonChip": [],
    "audiobook.resumeChip": ["act", "total"],
    "audiobook.stageTitle": [],
    "audiobook.minimize": [],
    "audiobook.preparingAct": [],
    "audiobook.card.thesis": [],
    "audiobook.card.chain": [],
    "audiobook.card.evidence": [],
    "audiobook.jumpPage": ["page"],
    "audiobook.play": [],
    "audiobook.pause": [],
    "audiobook.prevAct": [],
    "audiobook.nextAct": [],
    "audiobook.interruptAsk": [],
    "audiobook.askPlaceholder": [],
    "audiobook.resumeLecture": [],
    "audiobook.pinnedPrefix": [],
    "audiobook.generating": [],
  });
  expect(issues).toEqual([]);
});
