import { describe, expect, test } from "bun:test";
import {
  createUpdateRunner,
  downloadPercent,
  megabytes,
  UPDATE_CHECK_INTERVAL_MS,
  type DownloadEvent,
  type FoundUpdate,
  type UpdateHost,
  type UpdateState,
} from "../../../src/platform/app/update-policy";

interface FakeUpdate extends FoundUpdate {
  downloads: number;
  installs: number;
  closed: boolean;
}

function fakeUpdate(
  version: string,
  opts: { failDownload?: boolean; failInstall?: boolean; events?: DownloadEvent[] } = {},
): FakeUpdate {
  const u: FakeUpdate = {
    version,
    downloads: 0,
    installs: 0,
    closed: false,
    async download(onEvent) {
      u.downloads++;
      for (const e of opts.events ?? []) onEvent(e);
      if (opts.failDownload) throw new Error("network");
    },
    async install() {
      u.installs++;
      if (opts.failInstall) throw new Error("password refused");
    },
    async close() {
      u.closed = true;
    },
  };
  return u;
}

function setup(results: Array<FoundUpdate | null | Error>) {
  const queue = [...results];
  let checks = 0;
  let relaunches = 0;
  const logged: string[] = [];
  const host: UpdateHost = {
    async check() {
      checks++;
      const next = queue.shift() ?? null;
      if (next instanceof Error) throw next;
      return next;
    },
    async relaunch() {
      relaunches++;
    },
  };
  let tick: (() => void) | null = null;
  let interval = 0;
  let cancelled = false;
  const runner = createUpdateRunner(
    host,
    {
      every(fn, ms) {
        tick = fn;
        interval = ms;
        return () => {
          cancelled = true;
        };
      },
    },
    (m) => logged.push(m),
  );
  const seen: UpdateState[] = [];
  runner.subscribe(() => seen.push(runner.snapshot()));
  return {
    runner,
    logged,
    seen,
    checks: () => checks,
    relaunches: () => relaunches,
    tick: () => tick?.(),
    interval: () => interval,
    cancelled: () => cancelled,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("update runner", () => {
  test("checks at start and every hour", async () => {
    const t = setup([null, null]);
    t.runner.start();
    await flush();
    expect(t.checks()).toBe(1);
    expect(t.interval()).toBe(UPDATE_CHECK_INTERVAL_MS);
    expect(UPDATE_CHECK_INTERVAL_MS).toBe(60 * 60 * 1000);
    t.tick();
    await flush();
    expect(t.checks()).toBe(2);
    t.runner.stop();
    expect(t.cancelled()).toBe(true);
  });

  test("a found version is announced and not downloaded", async () => {
    const u = fakeUpdate("0.21.0");
    const t = setup([u]);
    await t.runner.checkNow();
    expect(u.downloads).toBe(0);
    expect(t.runner.snapshot()).toEqual({ kind: "available", version: "0.21.0" });
    expect(t.seen.length).toBe(1);
  });

  test("nothing new leaves the state alone", async () => {
    const t = setup([null]);
    await t.runner.checkNow();
    expect(t.runner.snapshot()).toEqual({ kind: "none" });
  });

  test("the same version found again keeps the first handle", async () => {
    const first = fakeUpdate("0.21.0");
    const again = fakeUpdate("0.21.0");
    const t = setup([first, again]);
    await t.runner.checkNow();
    await t.runner.checkNow();
    expect(again.closed).toBe(true);
    expect(first.closed).toBe(false);
    expect(t.seen.length).toBe(1);
  });

  test("a newer version replaces the one announced", async () => {
    const older = fakeUpdate("0.21.0");
    const newer = fakeUpdate("0.21.1");
    const t = setup([older, newer]);
    await t.runner.checkNow();
    await t.runner.checkNow();
    expect(t.runner.snapshot()).toEqual({ kind: "available", version: "0.21.1" });
    expect(older.closed).toBe(true);
  });

  test("a failed check is logged and waits for the next one", async () => {
    const t = setup([new Error("offline")]);
    await t.runner.checkNow();
    expect(t.logged).toEqual(["update check failed"]);
    expect(t.runner.snapshot()).toEqual({ kind: "none" });
  });

  test("overlapping checks collapse into the one in flight", async () => {
    const t = setup([null, null]);
    await Promise.all([t.runner.checkNow(), t.runner.checkNow()]);
    expect(t.checks()).toBe(1);
  });

  test("update downloads with progress, then installs and relaunches on its own", async () => {
    const MB = 1024 * 1024;
    const u = fakeUpdate("0.21.0", {
      events: [
        { kind: "started", total: 10 * MB },
        // Twenty half-megabyte chunks: each one is a new five percent.
        ...Array.from({ length: 20 }, () => ({ kind: "progress" as const, bytes: MB / 2 })),
        { kind: "finished" },
      ],
    });
    const t = setup([u]);
    await t.runner.checkNow();
    await t.runner.updateNow();
    expect(u.downloads).toBe(1);
    expect(u.installs).toBe(1);
    expect(t.relaunches()).toBe(1);
    const kinds = t.seen.map((s) => s.kind);
    expect(kinds[0]).toBe("available");
    expect(kinds[kinds.length - 1]).toBe("installing");
    const downloading = t.seen.filter((s) => s.kind === "downloading");
    expect(downloading[0]).toEqual({ kind: "downloading", version: "0.21.0", received: 0, total: null });
    expect(downloading[1]).toEqual({ kind: "downloading", version: "0.21.0", received: 0, total: 10 * MB });
    expect(downloading[downloading.length - 1]).toEqual({ kind: "downloading", version: "0.21.0", received: 10 * MB, total: 10 * MB });
  });

  test("small chunks only notify on a new whole percent", async () => {
    const u = fakeUpdate("0.21.0", {
      events: [
        { kind: "started", total: 100_000 },
        ...Array.from({ length: 1000 }, () => ({ kind: "progress" as const, bytes: 100 })),
      ],
    });
    const t = setup([u]);
    await t.runner.checkNow();
    await t.runner.updateNow();
    // Two before the chunks (picked, started), then 1..100 percent.
    expect(t.seen.filter((s) => s.kind === "downloading").length).toBe(102);
  });

  test("a failed download goes back to available with the error, and a retry checks again", async () => {
    const broken = fakeUpdate("0.21.0", { failDownload: true });
    const fresh = fakeUpdate("0.21.0");
    const t = setup([broken, fresh]);
    await t.runner.checkNow();
    await t.runner.updateNow();
    expect(t.logged).toEqual(["update download failed"]);
    expect(t.runner.snapshot()).toEqual({ kind: "available", version: "0.21.0", error: "download" });
    expect(broken.closed).toBe(true);
    expect(t.relaunches()).toBe(0);

    await t.runner.updateNow();
    expect(t.checks()).toBe(2);
    expect(fresh.installs).toBe(1);
    expect(t.relaunches()).toBe(1);
  });

  test("a refused install goes back to available with the error", async () => {
    const u = fakeUpdate("0.21.0", { failInstall: true });
    const t = setup([u]);
    await t.runner.checkNow();
    await t.runner.updateNow();
    expect(t.relaunches()).toBe(0);
    expect(t.logged).toEqual(["update install failed"]);
    expect(t.runner.snapshot()).toEqual({ kind: "available", version: "0.21.0", error: "install" });
  });

  test("update with nothing announced does nothing", async () => {
    const t = setup([]);
    await t.runner.updateNow();
    expect(t.checks()).toBe(0);
    expect(t.runner.snapshot()).toEqual({ kind: "none" });
  });

  test("no checks run while an update is under way", async () => {
    let finish: () => void = () => {};
    const u = fakeUpdate("0.21.0");
    u.download = () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      });
    const t = setup([u, fakeUpdate("0.21.1")]);
    await t.runner.checkNow();
    const updating = t.runner.updateNow();
    await t.runner.checkNow();
    expect(t.checks()).toBe(1);
    finish();
    await updating;
    expect(t.relaunches()).toBe(1);
  });
});

describe("progress figures", () => {
  test("percent is whole and capped, null without a size", () => {
    expect(downloadPercent(4_550_000, 10_000_000)).toBe(45);
    expect(downloadPercent(12, 10)).toBe(100);
    expect(downloadPercent(5, null)).toBeNull();
    expect(downloadPercent(5, 0)).toBeNull();
  });

  test("megabytes have one decimal", () => {
    expect(megabytes(15.1 * 1024 * 1024)).toBe("15.1");
    expect(megabytes(0)).toBe("0.0");
  });
});
