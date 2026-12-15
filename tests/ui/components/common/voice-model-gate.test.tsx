import { afterEach, expect, test } from "bun:test";
import type { TtsEnginesStatus } from "../../../../src/voice/tts-engine";
import { createVoiceReadiness } from "../../../../src/voice/readiness";
import { useDom } from "../../../support/dom";

const { cleanup, fireEvent, render, waitFor } = await useDom();
const { default: VoiceModelGate } = await import(
  "../../../../src/ui/components/common/VoiceModelGate"
);

afterEach(cleanup);

function makeStatus(overrides: Partial<{
  latestReady: boolean;
  running: boolean;
  haveBytes: number;
  totalBytes: number;
  error: string | null;
}> = {}): TtsEnginesStatus {
  return {
    active: "moss-nano",
    selected: "moss-nano",
    latestReady: overrides.latestReady ?? false,
    usingLegacy: false,
    updateAvailable: false,
    updateBytes: 0,
    listenReady: false,
    listenHaveBytes: 0,
    listenTotalBytes: 0,
    engines: [],
    mossNano: {
      packVersion: "v1",
      source: { hfHost: "https://huggingface.co", ttsRepo: "repo", ttsRevision: "main" },
      configured: true,
      root: "/tmp/moss",
      installedRevision: overrides.latestReady ? "main" : null,
      latestRevision: "main",
      updateAvailable: false,
      updateBytes: 0,
      running: overrides.running ?? false,
      current: null,
      error: overrides.error ?? null,
      ready: overrides.latestReady ?? false,
      haveBytes: overrides.haveBytes ?? 0,
      totalBytes: overrides.totalBytes ?? 360_000_000,
      files: [],
    },
    kokoro: {
      repo: "repo",
      revision: "main",
      root: "/tmp/kokoro",
      running: false,
      current: null,
      error: null,
      ready: [],
      requested: [],
      haveBytes: 0,
      totalBytes: 0,
      files: [],
    },
  };
}

function findButton(label: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll("button")].find((btn) =>
    btn.textContent?.includes(label),
  );
}

test("VoiceModelGate renders prompt, starts download, minimizes to pill, and continues on completion", async () => {
  let step = 0;
  const statuses: TtsEnginesStatus[] = [
    makeStatus({ haveBytes: 0, totalBytes: 360_000_000 }),
    makeStatus({ running: true, haveBytes: 180_000_000, totalBytes: 360_000_000 }),
    makeStatus({ latestReady: true, haveBytes: 360_000_000, totalBytes: 360_000_000 }),
  ];
  let scheduled: (() => void) | null = null;
  const controller = createVoiceReadiness({
    hasNativeSpeech: () => true,
    platform: () => "ios",
    clock: {
      setTimeout(fn) {
        scheduled = fn;
        return 1;
      },
      clearTimeout() {
        scheduled = null;
      },
    },
    bridge: {
      async invoke<T>() {
        const s = statuses[Math.min(step, statuses.length - 1)]!;
        step += 1;
        return s as T;
      },
    },
  });

  render(<VoiceModelGate controller={controller} />);

  let resumed = 0;
  await controller.ensureReady({
    source: "audiobook",
    onReady: () => {
      resumed += 1;
    },
  });

  await waitFor(() => {
    expect(document.body.textContent).toContain("Download on-device voice");
  });

  fireEvent.click(findButton("Download")!);
  await waitFor(() => {
    expect(document.body.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(document.body.textContent).toContain("50%");
  });

  fireEvent.click(findButton("Download in background")!);
  await waitFor(() => {
    expect(document.body.textContent).toContain("Voice model 50%");
  });

  // Expanding from pill brings the progress dialog back.
  fireEvent.click(findButton("Voice model 50%")!);
  await waitFor(() => {
    expect(document.body.textContent).toContain("Download in background");
  });

  // Re-minimize then finish background poll -> ready pill with Continue.
  fireEvent.click(findButton("Download in background")!);
  await waitFor(() => {
    expect(document.body.textContent).toContain("Voice model 50%");
  });

  expect(scheduled).not.toBeNull();
  scheduled!();
  await waitFor(() => {
    expect(document.body.textContent).toContain("Voice model ready");
  });
  expect(resumed).toBe(0);

  fireEvent.click(findButton("Continue")!);
  expect(resumed).toBe(1);
  await waitFor(() => {
    expect(document.body.textContent).not.toContain("Voice model ready");
  });
});
