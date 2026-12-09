import { expect, test } from "bun:test";

import {
  FLOW_DISPLAY_DEFAULT,
  FLOW_DISPLAY_KEY,
  readFlowDisplay,
} from "../../../../../src/reading/epub/flow/flow-display";
import {
  followThemeUntilChosen,
  hasStoredDisplay,
  paperForTheme,
} from "../../../../../src/ui/components/phone/reader/initial-display";

function store(slots: Record<string, string> = {}) {
  return {
    getItem: (k: string) => slots[k] ?? null,
    setItem: (k: string, v: string) => {
      slots[k] = v;
    },
  };
}

function opened(s: ReturnType<typeof store> | null, theme: "default" | "paper" | "dark") {
  return followThemeUntilChosen(readFlowDisplay(s), hasStoredDisplay(s, FLOW_DISPLAY_KEY), theme);
}

test("with no choice on this device, the paper follows the app theme", () => {
  expect(opened(store(), "dark").paper).toBe("dark");
  expect(opened(store(), "paper").paper).toBe("paper");
  expect(opened(store(), "default").paper).toBe("white");
  expect(opened(null, "dark").paper).toBe("dark");
  // Everything else is the default display.
  expect(opened(store(), "dark").mode).toBe(FLOW_DISPLAY_DEFAULT.mode);
});

test("a choice the reader made wins over the theme", () => {
  const chosen = store({ [FLOW_DISPLAY_KEY]: JSON.stringify({ paper: "green" }) });
  expect(opened(chosen, "dark").paper).toBe("green");
});

test("a storage that throws reads as no choice", () => {
  const throwing = {
    getItem(): string | null {
      throw new Error("no storage");
    },
    setItem() {},
  };
  expect(hasStoredDisplay(throwing, FLOW_DISPLAY_KEY)).toBe(false);
  expect(paperForTheme("dark")).toBe("dark");
});
