// The mobile background keepalive wrapper (src/platform/app/background-keepalive.ts)
// and static contract checks across the Rust plugin, iOS plist, and Android manifest.
//
// Run: scripts/t.sh tests/platform/app/background-keepalive.test.ts

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  acquireBackgroundKeepalive,
  backgroundKeepaliveAvailable,
  backgroundKeepaliveStatus,
  createBackgroundKeepalive,
} from "../../../src/platform/app/background-keepalive";

type Call = { command: string; args?: Record<string, unknown> };

const ROOT = new URL("../../../", import.meta.url).pathname;

function host(opts: {
  platform?: string | null;
  answer?: (command: string, args?: Record<string, unknown>) => unknown;
  now?: () => number;
  updateThrottleMs?: number;
}) {
  const calls: Call[] = [];
  const keepalive = createBackgroundKeepalive({
    platform: () => {
      if (opts.platform === null) throw new Error("not under Tauri");
      return opts.platform ?? "ios";
    },
    invoke: (async (command: string, args?: Record<string, unknown>) => {
      calls.push({ command, args });
      return opts.answer ? opts.answer(command, args) : { active: true, mode: "ios-bg-task" };
    }) as <T>(command: string, args?: Record<string, unknown>) => Promise<T>,
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.updateThrottleMs !== undefined ? { updateThrottleMs: opts.updateThrottleMs } : {}),
  });
  return { calls, keepalive };
}

test("outside Tauri defaults stay quiet and report unsupported", async () => {
  expect(backgroundKeepaliveAvailable()).toBe(false);
  const lease = acquireBackgroundKeepalive({ title: "Lumen is working", userInitiated: true });
  lease.update("Step 1/4");
  lease.release();
  expect(await backgroundKeepaliveStatus()).toEqual({
    active: false,
    mode: "unsupported",
    bgTaskActive: false,
    continuedActive: false,
    continuedPending: false,
    expiredCount: 0,
  });
});

test("desktop and unknown hosts perform zero IPC calls", async () => {
  for (const platform of ["macos", "windows", "linux", "unknown", null]) {
    const { calls, keepalive } = host({ platform });
    expect(keepalive.available()).toBe(false);
    const lease = keepalive.acquire({
      title: "Lumen is working",
      subtitle: "Thinking...",
      userInitiated: true,
    });
    lease.update("Step 2/8");
    lease.release();
    await keepalive.flush();
    expect(await keepalive.status()).toMatchObject({ active: false, mode: "unsupported" });
    expect(calls).toEqual([]);
  }
});

test("concurrent leases on iOS and Android reference-count begin and end", async () => {
  for (const platform of ["ios", "android"]) {
    const { calls, keepalive } = host({ platform });
    expect(keepalive.available()).toBe(true);

    const first = keepalive.acquire({
      title: "Lumen is working",
      subtitle: "Thinking...",
      userInitiated: true,
    });
    const second = keepalive.acquire({
      title: "Lumen is working",
      subtitle: "Running think...",
      userInitiated: true,
    });

    first.release();
    first.release();
    await keepalive.flush();
    expect(calls).toEqual([
      {
        command: "plugin:background-keepalive|begin",
        args: { title: "Lumen is working", subtitle: "Thinking...", userInitiated: true },
      },
    ]);

    second.release();
    await keepalive.flush();
    expect(calls).toEqual([
      {
        command: "plugin:background-keepalive|begin",
        args: { title: "Lumen is working", subtitle: "Thinking...", userInitiated: true },
      },
      { command: "plugin:background-keepalive|end", args: {} },
    ]);
  }
});

test("acquiring a user-initiated lease escalates an active background lease", async () => {
  const { calls, keepalive } = host({ platform: "ios" });
  const bg = keepalive.acquire({
    title: "Lumen is working",
    subtitle: "Running distill...",
    userInitiated: false,
  });
  const user = keepalive.acquire({
    title: "Lumen is working",
    subtitle: "Thinking...",
    userInitiated: true,
  });
  await keepalive.flush();
  expect(calls).toEqual([
    {
      command: "plugin:background-keepalive|begin",
      args: { title: "Lumen is working", subtitle: "Running distill...", userInitiated: false },
    },
    {
      command: "plugin:background-keepalive|begin",
      args: { title: "Lumen is working", subtitle: "Thinking...", userInitiated: true },
    },
  ]);

  user.release();
  await keepalive.flush();
  expect(calls).toHaveLength(2);

  bg.release();
  await keepalive.flush();
  expect(calls).toHaveLength(3);
  expect(calls[2]).toEqual({ command: "plugin:background-keepalive|end", args: {} });
});

test("update is throttled and ignored after release", async () => {
  let clock = 1000;
  const { calls, keepalive } = host({
    platform: "android",
    now: () => clock,
    updateThrottleMs: 1000,
  });

  const lease = keepalive.acquire({
    title: "Lumen is working",
    subtitle: "Starting...",
    userInitiated: true,
  });

  clock = 1400;
  lease.update("Step 1/4");
  clock = 2000;
  lease.update("Step 2/4");
  clock = 2500;
  lease.update("Step 3/4");

  lease.release();
  clock = 5000;
  lease.update("Step 4/4");
  await keepalive.flush();

  expect(calls).toEqual([
    {
      command: "plugin:background-keepalive|begin",
      args: { title: "Lumen is working", subtitle: "Starting...", userInitiated: true },
    },
    {
      command: "plugin:background-keepalive|update",
      args: { title: "Lumen is working", subtitle: "Step 2/4" },
    },
    { command: "plugin:background-keepalive|end", args: {} },
  ]);
});

test("IPC failures are swallowed and do not stall later commands", async () => {
  let count = 0;
  const { calls, keepalive } = host({
    platform: "ios",
    answer: () => {
      count += 1;
      if (count === 1) throw new Error("bridge offline");
      return { active: false, mode: "inactive", expiredCount: 2 };
    },
  });

  const warn = console.warn;
  console.warn = () => {};
  try {
    const lease = keepalive.acquire({
      title: "Lumen is working",
      userInitiated: true,
    });
    lease.release();
    await keepalive.flush();
  } finally {
    console.warn = warn;
  }

  expect(calls.map((c) => c.command)).toEqual([
    "plugin:background-keepalive|begin",
    "plugin:background-keepalive|end",
  ]);
});

test("status normalizes valid payloads and folds errors into status", async () => {
  const okHost = host({
    platform: "ios",
    answer: () => ({
      active: true,
      mode: "ios-continued",
      bgTaskActive: true,
      continuedActive: true,
      continuedPending: false,
      continuedError: undefined,
      remainingSeconds: 24.5,
      expiredCount: 1,
    }),
  });
  expect(await okHost.keepalive.status()).toEqual({
    active: true,
    mode: "ios-continued",
    bgTaskActive: true,
    continuedActive: true,
    continuedPending: false,
    remainingSeconds: 24.5,
    expiredCount: 1,
  });

  const badHost = host({
    platform: "ios",
    answer: () => {
      throw new Error("ipc down");
    },
  });
  expect(await badHost.keepalive.status()).toEqual({
    active: false,
    mode: "error",
    bgTaskActive: false,
    continuedActive: false,
    continuedPending: false,
    expiredCount: 0,
    error: "ipc down",
  });
});

test("plugin build.rs COMMANDS matches permissions/default.toml", () => {
  const buildRs = readFileSync(join(ROOT, "plugins/background-keepalive/build.rs"), "utf8");
  const defaultToml = readFileSync(
    join(ROOT, "plugins/background-keepalive/permissions/default.toml"),
    "utf8",
  );
  const commandsMatch = buildRs.match(/const COMMANDS: &\[&str\] = &\[([^\]]+)\]/);
  expect(commandsMatch).not.toBeNull();
  const commands = [...commandsMatch![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

  const permsMatch = defaultToml.match(/permissions = \[([^\]]+)\]/);
  expect(permsMatch).not.toBeNull();
  const perms = [...permsMatch![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

  expect(perms.sort()).toEqual(commands.map((cmd) => `allow-${cmd}`).sort());
});

test("iOS Info.plist declares processing mode and AI continued task identifiers", () => {
  const plist = readFileSync(join(ROOT, "src-tauri/Info.ios.plist"), "utf8");
  expect(plist).toContain("<string>audio</string>");
  expect(plist).toContain("<string>processing</string>");
  expect(plist).toContain("<key>BGTaskSchedulerPermittedIdentifiers</key>");
  expect(plist).toContain("<string>com.xinyuan.readingpartner.ai.*</string>");
  expect(plist).toContain("<string>com.xinyuan.readingpartner.dev.ai.*</string>");
});

test("Android manifest and proguard rules cover the keepalive plugin and shortService", () => {
  const manifest = readFileSync(
    join(ROOT, "plugins/background-keepalive/android/src/main/AndroidManifest.xml"),
    "utf8",
  );
  expect(manifest).toContain("android.permission.FOREGROUND_SERVICE");
  expect(manifest).toContain('android:name=".BackgroundKeepaliveService"');
  expect(manifest).toContain('android:foregroundServiceType="shortService"');
  expect(manifest).not.toContain("android:process=");

  const proguard = readFileSync(
    join(ROOT, "plugins/background-keepalive/android/consumer-rules.pro"),
    "utf8",
  );
  expect(proguard).toContain("com.xinyuan.readingpartner.keepalive.BackgroundKeepalivePlugin");
  expect(proguard).toContain("com.xinyuan.readingpartner.keepalive.BackgroundKeepaliveService");
});
