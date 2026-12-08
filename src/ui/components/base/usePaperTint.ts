// The app theme as one value the settings switch can render and change. The
// state that matters lives on <html> and in localStorage (paper-tint.ts); this
// module only mirrors it so the settings control stays in sync.

import { useSyncExternalStore } from "react";
import {
  applyAppTheme,
  browserTintStore,
  readAppTheme,
  writeAppTheme,
  type AppTheme,
} from "./paper-tint";

let current: AppTheme = "default";
let hydrated = false;
const listeners = new Set<() => void>();

function browserWindow(): Window | null {
  return typeof window === "undefined" ? null : window;
}

export function currentAppTheme(): AppTheme {
  if (!hydrated) {
    hydrated = true;
    const win = browserWindow();
    current = win ? readAppTheme(browserTintStore(win)) : "default";
  }
  return current;
}

export function subscribeAppTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAppTheme(): AppTheme {
  return useSyncExternalStore(subscribeAppTheme, currentAppTheme, currentAppTheme);
}

export function setAppTheme(theme: AppTheme): void {
  hydrated = true;
  const win = browserWindow();
  if (win) {
    writeAppTheme(browserTintStore(win), theme);
    applyAppTheme(win.document?.documentElement ?? null, theme);
  }
  if (theme === current) return;
  current = theme;
  for (const listener of listeners) listener();
}

export function currentPaperTint(): boolean {
  return currentAppTheme() === "paper";
}

export function subscribePaperTint(listener: () => void): () => void {
  return subscribeAppTheme(listener);
}

export function usePaperTint(): boolean {
  return useAppTheme() === "paper";
}

// Written and applied together: the attribute is what repaints the app and the
// storage is what survives a relaunch.
export function setPaperTint(on: boolean): void {
  setAppTheme(on ? "paper" : "default");
}
