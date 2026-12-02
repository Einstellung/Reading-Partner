import { beforeEach, expect, spyOn, test } from "bun:test";
import * as http from "@tauri-apps/plugin-http";
import {
  accountSession,
  clearAccountSession,
  observeAccountIdentity,
  reportAppleOnStartup,
  reportOnStartup,
  selectGoogleAccount,
  signInToApple,
} from "../../../src/platform/account";
import { type AppleSignInDeps, sha256Hex } from "../../../src/platform/app/apple-sign-in";
import * as nativeApple from "../../../src/platform/app/apple-sign-in";
import * as device from "../../../src/platform/app/device";
import { deleteAppAccount, signOutAppAccount } from "../../../src/platform/license";
import { currentAppAccount } from "../../../src/platform/sync";
import { signOut as disconnectDrive } from "../../../src/platform/sync/auth";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";
import { jsonResponse } from "../../support/fetch";

const APPLE_SESSION = {
  provider: "apple",
  email: "relay@example.com",
  accessToken: "apple-access",
  refreshToken: "apple-refresh",
  expiresAt: Date.now() + 3_600_000,
  userId: "apple-user",
};
const DRIVE_AUTH = JSON.stringify({ access: "ga", refresh: "gr", expires: 0, email: "drive@example.com" });
const nativeSignIn = nativeApple.signInWithApple;

let disk: FakeDisk;
let nativeDeps: AppleSignInDeps;
let iosCalls: Array<{ command: string; args?: Record<string, unknown> }>;
let requests: Array<{ path: string; init: RequestInit }>;
let nativeResult: unknown;
let route: (path: string, init: RequestInit) => Promise<Response>;

function writeAccount(session: unknown, consent = true, driveOnly = false): void {
  disk.files.set("account.json", JSON.stringify({ consent, lastReportDay: null, session, ...(driveOnly && { driveOnly }) }));
}

function readAccount() {
  return JSON.parse(disk.files.get("account.json")!);
}

function grant(tag = "apple", email: string | undefined = APPLE_SESSION.email): Response {
  return jsonResponse({
    access_token: `${tag}-access`,
    refresh_token: `${tag}-refresh`,
    expires_in: 3600,
    user: { id: "apple-user", email },
  });
}

function barrier() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { open, opened };
}

beforeEach(() => {
  disk = installAppData();
  iosCalls = [];
  requests = [];
  nativeResult = { ok: true, idToken: "apple-id-token" };
  nativeDeps = {
    enabled: true,
    isTauri: () => true,
    platform: () => "ios",
    randomBytes: (n) => new Uint8Array(n).fill(0xab),
    invoke: async (command, args) => {
      iosCalls.push({ command, args });
      return nativeResult;
    },
  };
  route = async (path) => path.endsWith("grant_type=id_token")
    ? grant()
    : new Response(null, { status: 204 });
  spyOn(nativeApple, "signInWithApple").mockImplementation(() => nativeSignIn(nativeDeps));
  spyOn(device, "currentDeviceId").mockReturnValue("dev-1");
  spyOn(http, "fetch").mockImplementation((async (url: string, init: RequestInit) => {
    const { pathname, search } = new URL(url);
    const path = pathname + search;
    requests.push({ path, init });
    return route(path, init);
  }) as typeof http.fetch);
});

test("uses the native token and raw nonce to persist Apple, publish sign-in and report the device", async () => {
  const reported = barrier();
  route = async (path) => {
    if (path.endsWith("grant_type=id_token")) return grant();
    if (path.endsWith("/report_device")) reported.open();
    return new Response(null, { status: 204 });
  };
  let accountChanges = 0;
  const off = observeAccountIdentity(() => { accountChanges++; });
  try {
    expect(await signInToApple()).toEqual({ ok: true });
    await reported.opened;
  } finally {
    off();
  }
  const nonce = "ab".repeat(32);
  expect(iosCalls).toEqual([{ command: "plugin:apple-sign-in|sign_in", args: { nonce: await sha256Hex(nonce) } }]);
  expect(JSON.parse(requests[0].init.body as string)).toEqual({ provider: "apple", id_token: "apple-id-token", nonce });
  expect(requests.map((request) => request.path)).toEqual(["/auth/v1/token?grant_type=id_token", "/rest/v1/rpc/report_device"]);
  expect(new Headers(requests[1].init.headers).get("Authorization")).toBe("Bearer apple-access");
  expect(readAccount()).toMatchObject({
    driveOnly: true,
    session: { ...APPLE_SESSION, expiresAt: expect.any(Number) },
    lastReportDay: expect.any(String),
  });
  expect(accountChanges).toBe(1);
});

test("cancelling the native sheet keeps the existing account and sends no requests", async () => {
  writeAccount(null);
  const before = disk.files.get("account.json");
  nativeResult = { ok: false, cancelled: true };
  expect(await signInToApple()).toEqual({ ok: false, error: "cancelled" });
  expect(iosCalls).toHaveLength(1);
  expect(requests).toEqual([]);
  expect(disk.files.get("account.json")).toBe(before);
});

test("exchange failure leaves the existing app account unchanged", async () => {
  writeAccount({ ...APPLE_SESSION, provider: undefined });
  const before = disk.files.get("account.json");
  route = async () => jsonResponse({ code: "invalid_token" }, 400);
  expect(await signInToApple()).toEqual({ ok: false, error: "failed" });
  expect(iosCalls).toHaveLength(1);
  expect(requests).toHaveLength(1);
  expect(disk.files.get("account.json")).toBe(before);
});

test("the off switch reaches neither invoke nor the backend", async () => {
  nativeDeps.enabled = false;
  expect(await signInToApple()).toEqual({ ok: false, error: "unavailable" });
  expect(iosCalls).toEqual([]);
  expect(requests).toEqual([]);
  expect(disk.files.has("account.json")).toBe(false);
});

test("consent disables device registration without blocking Apple sign-in", async () => {
  writeAccount(null, false);
  expect(await signInToApple()).toEqual({ ok: true });
  expect(readAccount()).toMatchObject({ consent: false, lastReportDay: null, session: { provider: "apple" } });
  expect(requests.map((request) => request.path)).toEqual(["/auth/v1/token?grant_type=id_token"]);
});

test("a sign-out during the Apple sheet prevents storing its eventual session", async () => {
  const held = barrier();
  nativeDeps.invoke = async () => {
    await held.opened;
    return nativeResult;
  };
  const login = signInToApple();
  await clearAccountSession();
  held.open();
  expect(await login).toEqual({ ok: false, error: "cancelled" });
  expect(disk.files.has("account.json")).toBe(false);
});

test("startup report and account consumers share the Apple refresh and keep its Supabase email", async () => {
  writeAccount({ ...APPLE_SESSION, expiresAt: 0 }, true, true);
  const held = barrier();
  const entered = barrier();
  route = async (path) => {
    if (!path.endsWith("grant_type=refresh_token")) return new Response(null, { status: 204 });
    entered.open();
    await held.opened;
    return jsonResponse({
      access_token: "rotated-access", refresh_token: "rotated-refresh", expires_in: 3600, user: { id: "apple-user" },
    });
  };
  const startup = reportAppleOnStartup();
  await entered.opened;
  const checking = accountSession(async () => { throw new Error("should not ask Google"); });
  held.open();
  expect(await startup).toBe(true);
  expect(await checking).toMatchObject({ kind: "session", session: { provider: "apple", email: APPLE_SESSION.email } });
  expect(requests.map((request) => request.path)).toEqual(["/auth/v1/token?grant_type=refresh_token", "/rest/v1/rpc/report_device"]);
  expect(readAccount().session.refreshToken).toBe("rotated-refresh");
});

test("startup without an Apple account never creates or reports one", async () => {
  expect(await reportAppleOnStartup()).toBe(false);
  expect(disk.files.has("account.json")).toBe(false);
  expect(requests).toEqual([]);
});

test("an Apple refresh refusal leaves connected Drive separate across later checks", async () => {
  let googleCalls = 0;
  const googleToken = async () => { googleCalls++; return "google-token"; };
  writeAccount({ ...APPLE_SESSION, expiresAt: 0 });
  disk.files.set("sync-auth.json", DRIVE_AUTH);
  route = async () => jsonResponse({ code: "refresh_token_not_found" }, 400);
  expect(await accountSession(googleToken)).toEqual({ kind: "signed-out" });
  expect(await accountSession(googleToken)).toEqual({ kind: "signed-out" });
  expect(await reportOnStartup(googleToken)).toBe(false);
  expect(await currentAppAccount()).toBeNull();
  expect(readAccount()).toMatchObject({ driveOnly: true, session: null });
  expect(disk.files.get("sync-auth.json")).toBe(DRIVE_AUTH);
  expect(googleCalls).toBe(0);
  expect(requests.map((request) => request.path)).toEqual(["/auth/v1/token?grant_type=refresh_token"]);
});

test("Google Drive disconnect leaves the Apple identity and Supabase email", async () => {
  writeAccount(APPLE_SESSION);
  disk.files.set("sync-auth.json", DRIVE_AUTH);
  await disconnectDrive();
  expect(readAccount().session).toEqual(APPLE_SESSION);
  expect(await currentAppAccount()).toEqual({ provider: "apple", email: APPLE_SESSION.email });
});

test("Apple sign-out clears the session and license, while retaining Drive", async () => {
  writeAccount(APPLE_SESSION);
  disk.files.set("sync-auth.json", DRIVE_AUTH);
  disk.files.set("license.json", "{}");
  await signOutAppAccount();
  expect(readAccount()).toMatchObject({ driveOnly: true, session: null });
  expect(disk.files.has("license.json")).toBe(false);
  expect(disk.files.get("sync-auth.json")).toBe(DRIVE_AUTH);
  expect(await currentAppAccount()).toBeNull();
  await selectGoogleAccount();
  expect(await currentAppAccount()).toEqual({ provider: "google", email: "drive@example.com" });
});

test("Apple deletion uses the Apple session and cleans up without changing Drive", async () => {
  writeAccount(APPLE_SESSION);
  disk.files.set("sync-auth.json", DRIVE_AUTH);
  disk.files.set("license.json", "{}");
  expect(await deleteAppAccount()).toBe(true);
  expect(requests.map((request) => request.path)).toEqual(["/functions/v1/delete-account"]);
  expect(new Headers(requests[0].init.headers).get("Authorization")).toBe("Bearer apple-access");
  expect(readAccount()).toMatchObject({ driveOnly: true, session: null });
  expect(disk.files.has("license.json")).toBe(false);
  expect(disk.files.get("sync-auth.json")).toBe(DRIVE_AUTH);
});
