// The license decision table (src/platform/license/decide.ts): what a verified
// answer, a missing session or an unreachable server amounts to under the
// skippable welcome screen and 1-book free model. Run: bun test.

import { expect, test } from "bun:test";
import {
  canImportBook,
  decideGate,
  lockActions,
  shouldRecheck,
  upgradeActions,
  viewOfPayload,
  withinGrace,
} from "../../../src/platform/license/decide";
import type { LicensePayload, LicenseStatus } from "../../../src/platform/license/signed";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 1, 1, 12);

function payload(status: LicenseStatus, over: Partial<LicensePayload> = {}): LicensePayload {
  return { v: 1, userId: "u1", status, trialEndsAt: NOW + 10 * DAY, issuedAt: NOW - DAY, ...over };
}

test("open and purchased grant unlimited access", () => {
  expect(viewOfPayload(payload("open"), NOW)).toEqual({ view: "open", tier: "unlimited", userId: "u1" });
  expect(viewOfPayload(payload("purchased", { trialEndsAt: NOW - 100 * DAY }), NOW)).toEqual({
    view: "open",
    tier: "unlimited",
    userId: "u1",
  });
});

test("trial and expired stay open on the free tier instead of locking the app", () => {
  expect(viewOfPayload(payload("trial"), NOW)).toEqual({ view: "open", tier: "free", userId: "u1" });
  expect(viewOfPayload(payload("trial", { trialEndsAt: NOW - 1 }), NOW)).toEqual({
    view: "open",
    tier: "free",
    userId: "u1",
  });
  expect(viewOfPayload(payload("expired"), NOW)).toEqual({ view: "open", tier: "free", userId: "u1" });
});

test("banned locks the app", () => {
  expect(viewOfPayload(payload("banned"), NOW)).toEqual({ view: "locked", reason: "banned", userId: "u1" });
});

test("the grace is seven days from the issue time", () => {
  expect(withinGrace(NOW - 7 * DAY, NOW)).toBe(true);
  expect(withinGrace(NOW - 7 * DAY - 1, NOW)).toBe(false);
  expect(withinGrace(NOW, NOW)).toBe(true);
  expect(withinGrace(NOW + DAY, NOW)).toBe(true);
  expect(withinGrace(NOW + DAY + 1, NOW)).toBe(false);
});

test("signed out shows welcome until dismissed, then opens on the free tier", () => {
  expect(decideGate({ kind: "signed-out" }, payload("purchased"), NOW, false)).toEqual({ view: "welcome" });
  expect(decideGate({ kind: "signed-out" }, payload("purchased"), NOW, true)).toEqual({
    view: "open",
    tier: "free",
    userId: null,
  });
  expect(decideGate({ kind: "signed-out" }, null, NOW)).toEqual({
    view: "open",
    tier: "free",
    userId: null,
  });
});

test("a fresh answer wins over the cache", () => {
  expect(decideGate({ kind: "answer", payload: payload("expired") }, payload("purchased"), NOW)).toEqual({
    view: "open",
    tier: "free",
    userId: "u1",
  });
});

test("unreachable within the grace uses the cached answer", () => {
  const cached = payload("purchased", { issuedAt: NOW - 6 * DAY });
  expect(decideGate({ kind: "unreachable", userId: "u1" }, cached, NOW)).toEqual({
    view: "open",
    tier: "unlimited",
    userId: "u1",
  });
  expect(decideGate({ kind: "unreachable", userId: null }, cached, NOW)).toEqual({
    view: "open",
    tier: "unlimited",
    userId: "u1",
  });
});

test("unreachable past the grace opens on the free tier, except for banned accounts", () => {
  const purchased = payload("purchased", { issuedAt: NOW - 8 * DAY });
  expect(decideGate({ kind: "unreachable", userId: "u1" }, purchased, NOW)).toEqual({
    view: "open",
    tier: "free",
    userId: "u1",
  });
  const banned = payload("banned", { issuedAt: NOW - 8 * DAY });
  expect(decideGate({ kind: "unreachable", userId: "u1" }, banned, NOW)).toEqual({
    view: "locked",
    reason: "banned",
    userId: "u1",
  });
});

test("unreachable with no cache opens on the free tier", () => {
  expect(decideGate({ kind: "unreachable", userId: null }, null, NOW)).toEqual({
    view: "open",
    tier: "free",
    userId: null,
  });
});

test("another account's cached answer does not count", () => {
  const cached = payload("purchased", { userId: "someone-else" });
  expect(decideGate({ kind: "unreachable", userId: "u1" }, cached, NOW)).toEqual({
    view: "open",
    tier: "free",
    userId: "u1",
  });
});

test("canImportBook allows 1 active book on free and unlimited on pro", () => {
  const free = { view: "open", tier: "free", userId: null } as const;
  const pro = { view: "open", tier: "unlimited", userId: "u1" } as const;
  const banned = { view: "locked", reason: "banned", userId: "u1" } as const;
  expect(canImportBook(free, 0)).toBe(true);
  expect(canImportBook(free, 1)).toBe(false);
  expect(canImportBook(free, 3)).toBe(false);
  expect(canImportBook(pro, 0)).toBe(true);
  expect(canImportBook(pro, 10)).toBe(true);
  expect(canImportBook(banned, 0)).toBe(false);
});

test("the foreground re-checks unlimited after six hours, and always when welcome, free, or locked", () => {
  const pro = { view: "open", tier: "unlimited", userId: "u1" } as const;
  const free = { view: "open", tier: "free", userId: null } as const;
  expect(shouldRecheck(pro, null, NOW)).toBe(true);
  expect(shouldRecheck(pro, NOW - 6 * 60 * 60 * 1000 + 1, NOW)).toBe(false);
  expect(shouldRecheck(pro, NOW - 6 * 60 * 60 * 1000, NOW)).toBe(true);
  expect(shouldRecheck(free, NOW, NOW)).toBe(true);
  expect(shouldRecheck({ view: "welcome" }, NOW, NOW)).toBe(true);
  expect(shouldRecheck({ view: "locked", reason: "banned", userId: "u1" }, NOW, NOW)).toBe(true);
});

test("lock and upgrade actions match each state and purchase path", () => {
  expect(lockActions("banned")).toEqual(["delete-account", "sign-out"]);
  expect(upgradeActions("store")).toEqual(["buy", "restore"]);
  expect(upgradeActions("web")).toEqual(["buy"]);
  expect(upgradeActions("web", true)).toEqual(["buy", "refresh"]);
  expect(upgradeActions("none")).toEqual(["refresh"]);
});
