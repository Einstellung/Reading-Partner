// The license gate over the app's lifetime (src/platform/license/gate.ts):
// when it checks, welcome dismissal, 1-book import gating, email OTP, and
// what each upgrade/lock button does. Run: bun test.

import { expect, test } from "bun:test";
import type { GateView } from "../../../src/platform/license/decide";
import { createLicenseGate, type GateDeps, type PurchaseResult } from "../../../src/platform/license/gate";

const HOUR = 60 * 60 * 1000;
const PRO: GateView = { view: "open", tier: "unlimited", userId: "u1" };
const FREE_SIGNED_IN: GateView = { view: "open", tier: "free", userId: "u1" };
const FREE_ANON: GateView = { view: "open", tier: "free", userId: null };
const WELCOME: GateView = { view: "welcome" };
const BANNED: GateView = { view: "locked", reason: "banned", userId: "u1" };

function harness(answers: GateView[], over: Partial<GateDeps> = {}) {
  let now = 0;
  const log: string[] = [];
  let foreground: (() => void) | null = null;
  let signInChanged: (() => void) | null = null;
  const queue = [...answers];
  const deps: GateDeps = {
    enabled: true,
    check: async () => {
      log.push("check");
      return queue.shift() ?? PRO;
    },
    now: () => now,
    observeForeground: (cb) => {
      foreground = cb;
      return () => {
        foreground = null;
      };
    },
    observeSignIn: (cb) => {
      signInChanged = cb;
      return () => {
        signInChanged = null;
      };
    },
    signIn: async () => {
      log.push("signIn");
    },
    signOut: async () => {
      log.push("signOut");
    },
    deleteAccount: async () => {
      log.push("deleteAccount");
      return true;
    },
    purchases: {
      buy: async (id) => {
        log.push(`buy:${id}`);
        return { ok: true };
      },
      restore: async (id) => {
        log.push(`restore:${id}`);
        return { ok: true };
      },
    },
    purchasePath: () => "store",
    openCheckout: async (id) => {
      log.push(`checkout:${id}`);
      return true;
    },
    countActiveBooks: async () => 0,
    dismissWelcome: async () => {
      log.push("dismissWelcome");
    },
    requestEmailOtp: async (email) => {
      log.push(`otp:${email}`);
      return { ok: true };
    },
    verifyEmailOtp: async (email, code) => {
      log.push(`verify:${email}:${code}`);
      return { ok: true };
    },
    ...over,
  };
  const gate = createLicenseGate(deps);
  return {
    gate,
    log,
    advance: (ms: number) => {
      now += ms;
    },
    foreground: () => foreground?.(),
    signInChanged: () => signInChanged?.(),
    bound: () => foreground !== null && signInChanged !== null,
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test("starts with one check and shows its answer", async () => {
  const h = harness([FREE_SIGNED_IN]);
  const seen: GateView[] = [];
  h.gate.subscribe(() => seen.push(h.gate.get()));
  expect(h.gate.get()).toEqual({ view: "open", tier: "unlimited", userId: null });
  const stop = h.gate.start();
  await settle();
  expect(h.log).toEqual(["check"]);
  expect(seen).toEqual([FREE_SIGNED_IN]);
  stop();
  expect(h.bound()).toBe(false);
});

test("the foreground re-checks an unlimited app only after six hours", async () => {
  const h = harness([PRO, PRO]);
  h.gate.start();
  await settle();
  h.advance(5 * HOUR);
  h.foreground();
  await settle();
  expect(h.log).toEqual(["check"]);
  h.advance(HOUR);
  h.foreground();
  await settle();
  expect(h.log).toEqual(["check", "check"]);
});

test("the foreground re-checks a free or locked app every time", async () => {
  const h = harness([FREE_SIGNED_IN, FREE_SIGNED_IN]);
  h.gate.start();
  await settle();
  h.foreground();
  await settle();
  expect(h.log).toEqual(["check", "check"]);
});

test("dismissWelcome persists and opens on the free tier", async () => {
  const h = harness([WELCOME]);
  await h.gate.recheck();
  await h.gate.dismissWelcome();
  expect(h.log).toEqual(["check", "dismissWelcome"]);
  expect(h.gate.get()).toEqual(FREE_ANON);
});

test("requireImportSlot allows 1st book on free, opens upgrade on 2nd, and allows unlimited on pro", async () => {
  let count = 0;
  const h = harness([FREE_ANON, PRO], { countActiveBooks: async () => count });
  await h.gate.recheck();
  expect(await h.gate.requireImportSlot()).toBe(true);
  expect(h.gate.upgradeOpen()).toBe(false);

  count = 1;
  expect(await h.gate.requireImportSlot()).toBe(false);
  expect(h.gate.upgradeOpen()).toBe(true);

  await h.gate.recheck();
  expect(h.gate.upgradeOpen()).toBe(false);
  expect(await h.gate.requireImportSlot()).toBe(true);
});

test("a sign-in change re-checks", async () => {
  const h = harness([WELCOME, PRO]);
  h.gate.start();
  await settle();
  h.signInChanged();
  await settle();
  expect(h.log).toEqual(["check", "check"]);
  expect(h.gate.get()).toEqual(PRO);
});

test("overlapping re-checks share one request", async () => {
  const h = harness([PRO]);
  await Promise.all([h.gate.recheck(), h.gate.recheck()]);
  expect(h.log).toEqual(["check"]);
});

test("a check that throws leaves the app open", async () => {
  const h = harness([], { check: async () => Promise.reject(new Error("bug")) });
  expect(await h.gate.recheck()).toEqual({ view: "open", tier: "unlimited", userId: null });
});

test("buy goes to the store for the signed-in free user and re-checks", async () => {
  const h = harness([FREE_SIGNED_IN, PRO]);
  await h.gate.recheck();
  expect(await h.gate.buy()).toEqual({ ok: true });
  expect(h.log).toEqual(["check", "buy:u1", "check"]);
  expect(h.gate.get()).toEqual(PRO);
});

test("a purchase the server does not show yet is pending", async () => {
  const h = harness([FREE_SIGNED_IN, FREE_SIGNED_IN]);
  await h.gate.recheck();
  expect(await h.gate.restore()).toEqual({ ok: false, error: "pending" });
  expect(h.log).toEqual(["check", "restore:u1", "check"]);
});

test("store failures are reported and nothing is re-checked", async () => {
  for (const [error, expected] of [
    ["unavailable", "unavailable"],
    ["cancelled", "cancelled"],
    ["network", "failed"],
  ] as const) {
    const result: PurchaseResult = { ok: false, error };
    const h = harness([FREE_SIGNED_IN], {
      purchases: { buy: async () => result, restore: async () => result },
    });
    await h.gate.recheck();
    expect(await h.gate.buy()).toEqual({ ok: false, error: expected });
    expect(h.log).toEqual(["check"]);
  }
});

test("buy with no signed-in user does nothing", async () => {
  const h = harness([FREE_ANON]);
  await h.gate.recheck();
  expect(await h.gate.buy()).toEqual({ ok: false, error: "failed" });
  expect(h.log).toEqual(["check"]);
});

test("delete account deletes, signs out, closes upgrade and re-checks", async () => {
  const h = harness([BANNED, WELCOME]);
  await h.gate.recheck();
  h.gate.openUpgrade();
  expect(await h.gate.deleteAccount()).toEqual({ ok: true });
  expect(h.log).toEqual(["check", "deleteAccount", "signOut", "check"]);
  expect(h.gate.upgradeOpen()).toBe(false);
  expect(h.gate.get()).toEqual(WELCOME);
});

test("a refused delete does not sign out", async () => {
  const h = harness([BANNED], { deleteAccount: async () => false });
  await h.gate.recheck();
  expect(await h.gate.deleteAccount()).toEqual({ ok: false, error: "failed" });
  expect(h.log).toEqual(["check"]);
});

test("sign in, email OTP, and sign out re-check", async () => {
  const h = harness([WELCOME, FREE_SIGNED_IN, PRO, WELCOME]);
  await h.gate.recheck();
  expect(await h.gate.signIn()).toEqual({ ok: true });
  expect(h.gate.get()).toEqual(FREE_SIGNED_IN);
  expect(await h.gate.requestEmailOtp("a@b.com")).toEqual({ ok: true });
  expect(await h.gate.verifyEmailOtp("a@b.com", "123456")).toEqual({ ok: true });
  expect(h.gate.get()).toEqual(PRO);
  expect(await h.gate.signOut()).toEqual({ ok: true });
  expect(h.log).toEqual([
    "check",
    "signIn",
    "check",
    "otp:a@b.com",
    "verify:a@b.com:123456",
    "check",
    "signOut",
    "check",
  ]);
});

test("on the web path, buy opens checkout without re-checking", async () => {
  const h = harness([FREE_SIGNED_IN], { purchasePath: () => "web" });
  await h.gate.recheck();
  expect(h.gate.purchasePath()).toBe("web");
  expect(await h.gate.buy()).toEqual({ ok: true });
  expect(h.log).toEqual(["check", "checkout:u1"]);
  expect(h.gate.get()).toEqual(FREE_SIGNED_IN);
});

test("a checkout with no link to open is unavailable", async () => {
  const h = harness([FREE_SIGNED_IN], { purchasePath: () => "web", openCheckout: async () => false });
  await h.gate.recheck();
  expect(await h.gate.buy()).toEqual({ ok: false, error: "unavailable" });
});

test("off the store path, the store is never called", async () => {
  for (const path of ["web", "none"] as const) {
    const h = harness([FREE_SIGNED_IN], { purchasePath: () => path });
    await h.gate.recheck();
    expect(await h.gate.restore()).toEqual({ ok: false, error: "unavailable" });
    if (path === "none") expect(await h.gate.buy()).toEqual({ ok: false, error: "unavailable" });
    expect(h.log.filter((l) => l.startsWith("buy") || l.startsWith("restore"))).toEqual([]);
  }
});

test("refresh unlocks when the server shows unlimited, and says not yet otherwise", async () => {
  const h = harness([FREE_SIGNED_IN, FREE_SIGNED_IN, PRO], { purchasePath: () => "web" });
  await h.gate.recheck();
  expect(await h.gate.refresh()).toEqual({ ok: false, error: "not-yet" });
  expect(await h.gate.refresh()).toEqual({ ok: true });
  expect(h.log).toEqual(["check", "check", "check"]);
  expect(h.gate.get()).toEqual(PRO);
});
