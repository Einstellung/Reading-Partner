import { beforeEach, expect, spyOn, test } from "bun:test";
import * as http from "@tauri-apps/plugin-http";
import {
  accountSession,
  appEmailSignInAvailable,
  clearAccountSession,
  dismissWelcomeScreen,
  EMAIL_SIGN_IN_ENABLED,
  isWelcomeDismissed,
  reportAppleOnStartup,
  requestEmailSignInCode,
  verifyEmailSignInCode,
} from "../../../src/platform/account";
import {
  isValidEmail,
  normalizeOtpCode,
  sendEmailOtpCode,
  verifyEmailOtpCode,
} from "../../../src/platform/account/email";
import {
  otpUrl,
  requestEmailOtp,
  verifyEmailOtp,
  verifyOtpUrl,
} from "../../../src/platform/account/supabase";
import * as device from "../../../src/platform/app/device";
import { deleteAppAccount, signOutAppAccount } from "../../../src/platform/license";
import { currentAppAccount } from "../../../src/platform/sync";
import { signOut as disconnectDrive } from "../../../src/platform/sync/auth";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";
import { jsonResponse } from "../../support/fetch";

const BACKEND = { url: "https://ref.supabase.co", key: "pk" };
const DRIVE_AUTH = JSON.stringify({ access: "ga", refresh: "gr", expires: 0, email: "drive@example.com" });

let disk: FakeDisk;
let requests: Array<{ path: string; init: RequestInit }>;
let route: (path: string, init: RequestInit) => Promise<Response>;

function writeAccount(session: unknown, consent = true, driveOnly = false): void {
  disk.files.set(
    "account.json",
    JSON.stringify({ consent, lastReportDay: null, session, ...(driveOnly && { driveOnly }) }),
  );
}

function readAccount() {
  return JSON.parse(disk.files.get("account.json")!);
}

function grant(tag = "email", email = "reader@example.com"): Response {
  return jsonResponse({
    access_token: `${tag}-access`,
    refresh_token: `${tag}-refresh`,
    expires_in: 3600,
    user: { id: "email-user", email },
  });
}

function barrier() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

beforeEach(() => {
  disk = installAppData();
  disk.files.set("google-auth.json", DRIVE_AUTH);
  requests = [];
  route = async (path) => {
    if (path === "/auth/v1/otp") return jsonResponse({});
    if (path === "/auth/v1/verify") return grant("otp", "reader@example.com");
    if (path === "/rest/v1/rpc/report_device") return new Response(null, { status: 204 });
    return new Response("unexpected", { status: 500 });
  };
  spyOn(device, "currentDeviceId").mockReturnValue("dev-1");
  spyOn(http, "fetch").mockImplementation(async (input, init) => {
    const path = new URL(String(input)).pathname;
    requests.push({ path, init: (init ?? {}) as RequestInit });
    return route(path, (init ?? {}) as RequestInit);
  });
});

// Pure unit tests ------------------------------------------------------------

test("otp urls and validation helpers", () => {
  expect(otpUrl(BACKEND)).toBe("https://ref.supabase.co/auth/v1/otp");
  expect(verifyOtpUrl(BACKEND)).toBe("https://ref.supabase.co/auth/v1/verify");
  expect(isValidEmail("reader@example.com")).toBe(true);
  expect(isValidEmail("  reader@example.com  ")).toBe(true);
  expect(isValidEmail("not-an-email")).toBe(false);
  expect(isValidEmail("a@b")).toBe(false);
  expect(normalizeOtpCode("123 456")).toBe("123456");
  expect(normalizeOtpCode("123-456")).toBe("123456");
});

test("requestEmailOtp and verifyEmailOtp normalize email and parse standalone session", async () => {
  const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchFn = async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    return url.endsWith("/otp") ? jsonResponse({}) : grant("otp", "reader@example.com");
  };
  await requestEmailOtp(BACKEND, "  Reader@Example.com ", fetchFn);
  const session = await verifyEmailOtp(BACKEND, "  Reader@Example.com ", " 123456 ", fetchFn, 1000);
  expect(seen).toEqual([
    { url: "https://ref.supabase.co/auth/v1/otp", body: { email: "reader@example.com", create_user: true } },
    {
      url: "https://ref.supabase.co/auth/v1/verify",
      body: { email: "reader@example.com", token: "123456", type: "email" },
    },
  ]);
  expect(session).toEqual({
    accessToken: "otp-access",
    refreshToken: "otp-refresh",
    expiresAt: 1000 + 3_600_000,
    userId: "email-user",
    provider: "email",
    email: "reader@example.com",
  });
});

test("sendEmailOtpCode classifies invalid email, 429 rate-limit, unavailable and failures", async () => {
  expect(await sendEmailOtpCode({ backend: { url: "", key: "" }, email: "a@b.com", fetch: async () => jsonResponse({}) }))
    .toEqual({ ok: false, error: "unavailable" });
  expect(await sendEmailOtpCode({ backend: BACKEND, email: "bad", fetch: async () => jsonResponse({}) }))
    .toEqual({ ok: false, error: "invalid-email" });
  expect(await sendEmailOtpCode({ backend: BACKEND, email: "a@b.com", fetch: async () => jsonResponse({}, 429) }))
    .toEqual({ ok: false, error: "rate-limited" });
  expect(await sendEmailOtpCode({ backend: BACKEND, email: "a@b.com", fetch: async () => jsonResponse({}, 500) }))
    .toEqual({ ok: false, error: "failed" });
  expect(await sendEmailOtpCode({ backend: BACKEND, email: "a@b.com", fetch: async () => jsonResponse({}) }))
    .toEqual({ ok: true });
});

test("verifyEmailOtpCode rejects malformed codes, maps 400/401/403, and honors cancelled activation", async () => {
  expect(
    await verifyEmailOtpCode({
      backend: BACKEND,
      email: "a@b.com",
      code: "12ab",
      activateSession: async () => true,
      fetch: async () => grant(),
      now: () => 0,
    }),
  ).toEqual({ ok: false, error: "invalid-code" });

  for (const status of [400, 401, 403]) {
    expect(
      await verifyEmailOtpCode({
        backend: BACKEND,
        email: "a@b.com",
        code: "123456",
        activateSession: async () => true,
        fetch: async () => jsonResponse({}, status),
        now: () => 0,
      }),
    ).toEqual({ ok: false, error: "invalid-code" });
  }

  expect(
    await verifyEmailOtpCode({
      backend: BACKEND,
      email: "a@b.com",
      code: "123-456",
      activateSession: async () => false,
      fetch: async () => grant(),
      now: () => 0,
    }),
  ).toEqual({ ok: false, error: "cancelled" });
});

// Host-bound integration tests -----------------------------------------------

test("email OTP sign-in stores driveOnly standalone session, preserves Drive, and reports device", async () => {
  expect(await requestEmailSignInCode("Reader@Example.com")).toEqual({ ok: true });
  expect(await verifyEmailSignInCode("Reader@Example.com", "123 456")).toEqual({ ok: true });
  for (let i = 0; i < 10 && requests.length < 3; i++) await new Promise((r) => setTimeout(r, 0));
  expect(readAccount()).toMatchObject({
    driveOnly: true,
    session: { provider: "email", email: "reader@example.com", userId: "email-user" },
  });
  expect(await currentAppAccount()).toEqual({ provider: "email", email: "reader@example.com" });
  expect(disk.files.get("google-auth.json")).toBe(DRIVE_AUTH);
  expect(requests.map((r) => r.path)).toEqual(["/auth/v1/otp", "/auth/v1/verify", "/rest/v1/rpc/report_device"]);
});

test("sign-out during email verification prevents storing the eventual session", async () => {
  const verify = barrier();
  route = async (path) => {
    await verify.opened;
    return path === "/auth/v1/verify" ? grant("late") : new Response(null, { status: 204 });
  };
  writeAccount({
    provider: "email",
    email: "old@example.com",
    accessToken: "old-a",
    refreshToken: "old-r",
    expiresAt: Date.now() + 3_600_000,
    userId: "old-user",
  }, true, true);
  const pending = verifyEmailSignInCode("new@example.com", "123456");
  await clearAccountSession();
  verify.open();
  expect(await pending).toEqual({ ok: false, error: "cancelled" });
  expect(readAccount()).toMatchObject({ driveOnly: true, session: null });
});

test("startup refresh works for email session and refused refresh preserves Drive", async () => {
  writeAccount({
    provider: "email",
    email: "reader@example.com",
    accessToken: "old-a",
    refreshToken: "old-r",
    expiresAt: 0,
    userId: "email-user",
  }, true, true);
  route = async (path) => {
    if (path === "/auth/v1/token") return grant("rotated", "reader@example.com");
    if (path === "/rest/v1/rpc/report_device") return new Response(null, { status: 204 });
    return new Response("unexpected", { status: 500 });
  };
  expect(await reportAppleOnStartup()).toBe(true);
  expect(readAccount().session).toMatchObject({
    provider: "email",
    email: "reader@example.com",
    refreshToken: "rotated-refresh",
  });

  writeAccount({
    ...readAccount().session,
    expiresAt: 0,
  }, true, true);
  route = async () => jsonResponse({}, 400);
  expect(await accountSession(async () => "google-id-token")).toEqual({ kind: "signed-out" });
  expect(readAccount()).toMatchObject({ driveOnly: true, session: null });
  expect(disk.files.get("google-auth.json")).toBe(DRIVE_AUTH);
});

test("email sign-out, deletion, and Drive disconnect stay separated", async () => {
  const session = {
    provider: "email",
    email: "reader@example.com",
    accessToken: "a1",
    refreshToken: "r1",
    expiresAt: Date.now() + 3_600_000,
    userId: "email-user",
  };
  writeAccount(session, true, true);
  disk.files.set("license.json", "{}");
  await disconnectDrive();
  expect(await currentAppAccount()).toEqual({ provider: "email", email: "reader@example.com" });

  disk.files.set("google-auth.json", DRIVE_AUTH);
  await signOutAppAccount();
  expect(disk.files.get("google-auth.json")).toBe(DRIVE_AUTH);
  expect(disk.files.has("license.json")).toBe(false);
  expect(readAccount()).toMatchObject({ driveOnly: true, session: null });

  writeAccount(session, true, true);
  route = async (path) =>
    path === "/functions/v1/delete-account" ? jsonResponse({ deleted: true }) : new Response("unexpected", { status: 500 });
  expect(await deleteAppAccount()).toBe(true);
  expect(disk.files.get("google-auth.json")).toBe(DRIVE_AUTH);
  expect(readAccount()).toMatchObject({ driveOnly: true, session: null });
});

test("email OTP ships switched off", () => {
  expect(EMAIL_SIGN_IN_ENABLED).toBe(false);
  expect(appEmailSignInAvailable()).toBe(false);
});

test("welcome dismissal persists in account.json", async () => {
  expect(await isWelcomeDismissed()).toBe(false);
  await dismissWelcomeScreen();
  expect(await isWelcomeDismissed()).toBe(true);
  expect(readAccount().welcomeDismissed).toBe(true);
});
