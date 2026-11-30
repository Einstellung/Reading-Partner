// Dropping the Google credentials drops the Supabase session with them
// (src/platform/sync/auth.ts, src/platform/account): on a dead refresh token,
// on the engine's sign-out, and against the account.json writes that were
// already in flight when it happened. Run: bun test.

import { beforeEach, expect, spyOn, test } from "bun:test";
import * as core from "@tauri-apps/api/core";
import * as http from "@tauri-apps/plugin-http";
import {
  accountSession,
  clearAccountSession,
  reportAfterSignIn,
  reportFailure,
  reportOnStartup,
} from "../../../src/platform/account";
import * as device from "../../../src/platform/app/device";
import { engineDeps } from "../../../src/platform/sync";
import { freshIdToken, getAccessToken } from "../../../src/platform/sync/auth";
import { isAuthFailure } from "../../../src/platform/sync/backend";
import * as googleConfig from "../../../src/platform/sync/googleConfig";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";
import { jsonResponse } from "../../support/fetch";

const SESSION = {
  accessToken: "old-acc",
  refreshToken: "old-ref",
  expiresAt: Date.now() + 3600_000,
  userId: "user-old",
};
const EXPIRED = { ...SESSION, expiresAt: 0 };

const REPORT = {
  job: "dream" as const,
  stage: "request",
  code: "network",
  errorName: "Error",
  httpStatus: null,
  provider: null,
  model: null,
  inputChars: null,
  occurredAt: 0,
};

type Answer = () => Response | Promise<Response>;

let disk: FakeDisk;
let calls: string[];
let google: Answer;
let refresh: Answer;
let exchange: Answer;

function grant(tag: string): Response {
  return jsonResponse({
    access_token: `${tag}-acc`,
    refresh_token: `${tag}-ref`,
    expires_in: 3600,
    user: { id: `user-${tag}` },
  });
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => {
    open = r;
  });
  return { open, opened };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

function storedSession(): { refreshToken: string } | null {
  return JSON.parse(disk.files.get("account.json")!).session;
}

function account(session: unknown, lastReportDay: string | null = null): void {
  disk.files.set("account.json", JSON.stringify({ consent: true, lastReportDay, session }));
}

beforeEach(() => {
  disk = installAppData();
  disk.files.set(
    "sync-auth.json",
    JSON.stringify({ access: "", refresh: "google-ref", expires: 0, email: "a@example.com" }),
  );
  account(SESSION);
  calls = [];
  google = () => jsonResponse({ error: "invalid_grant" }, 400);
  refresh = () => grant("rf");
  exchange = () => grant("id");
  spyOn(device, "currentDeviceId").mockReturnValue("dev-1");
  spyOn(googleConfig, "activeAuthFlow").mockReturnValue({
    kind: "desktop-loopback",
    clientId: "client",
    clientSecret: "secret",
    redirectUri: "http://127.0.0.1:53692/callback",
  });
  spyOn(http, "fetch").mockImplementation((async (input: string) => {
    calls.push(input);
    if (input === googleConfig.TOKEN_URL) return google();
    if (input.includes("grant_type=refresh_token")) return refresh();
    if (input.includes("grant_type=id_token")) return exchange();
    return new Response(null, { status: 204 });
  }) as typeof http.fetch);
});

test("a dead Google refresh token drops the Supabase session, and failure reports stop", async () => {
  await expect(getAccessToken()).rejects.toThrow("invalid_grant");
  expect(storedSession()).toBeNull();

  calls = [];
  expect(await reportFailure(REPORT, freshIdToken)).toBe(false);
  expect(calls).toEqual([]);
});

// The engine drops to signed-out on this predicate and on nothing else.
test("a dead Google refresh token is an auth failure, and an unreachable Google is not", async () => {
  const dead = await getAccessToken().catch((e: unknown) => e);
  expect(isAuthFailure(dead)).toBe(true);

  disk.files.set(
    "sync-auth.json",
    JSON.stringify({ access: "", refresh: "google-ref", expires: 0, email: "a@example.com" }),
  );
  google = () => {
    throw new TypeError("offline");
  };
  expect(isAuthFailure(await getAccessToken().catch((e: unknown) => e))).toBe(false);
  google = () => new Response("bad gateway", { status: 502 });
  expect(isAuthFailure(await getAccessToken().catch((e: unknown) => e))).toBe(false);
});

test("clearing the session keeps the rest of account.json", async () => {
  disk.files.set(
    "account.json",
    JSON.stringify({ consent: false, lastReportDay: "2026-10-20", session: SESSION }),
  );
  await clearAccountSession();
  expect(JSON.parse(disk.files.get("account.json")!)).toEqual({
    consent: false,
    lastReportDay: "2026-10-20",
    session: null,
  });
});

test("the engine's sign-out drops the Supabase session", async () => {
  engineDeps("desktop").onSignedOut?.();
  await settle();
  expect(JSON.parse(disk.files.get("sync-auth.json")!).refresh).toBe("");
  expect(storedSession()).toBeNull();
});

test("Google unreachable or failing keeps the Supabase session", async () => {
  google = () => {
    throw new TypeError("network down");
  };
  await expect(getAccessToken()).rejects.toThrow("network down");
  google = () => new Response("bad gateway", { status: 502 });
  await expect(getAccessToken()).rejects.toThrow();
  expect(storedSession()).toEqual(SESSION);
  expect(JSON.parse(disk.files.get("sync-auth.json")!).refresh).toBe("google-ref");
});

test("a session refresh in flight does not write the session back after it was cleared", async () => {
  account(EXPIRED);
  const held = gate();
  refresh = async () => {
    await held.opened;
    return grant("rf");
  };
  const pending = accountSession(freshIdToken);
  await settle();
  await clearAccountSession();
  held.open();
  await pending;
  expect(storedSession()).toBeNull();
});

test("a refresh of the old account does not replace the next account's session", async () => {
  account(EXPIRED);
  const held = gate();
  refresh = async () => {
    await held.opened;
    return grant("rf");
  };
  const pending = accountSession(freshIdToken);
  await settle();
  await clearAccountSession();
  await reportAfterSignIn("google-id");
  held.open();
  await pending;
  expect(storedSession()?.refreshToken).toBe("id-ref");
});

test("the startup report's refresh does not write the session back after it was cleared", async () => {
  const held = gate();
  refresh = async () => {
    await held.opened;
    return grant("rf");
  };
  const pending = reportOnStartup(freshIdToken);
  await settle();
  await clearAccountSession();
  held.open();
  await pending;
  expect(storedSession()).toBeNull();
});

test("the sign-in report's exchange does not store a session after a sign-out", async () => {
  account(null);
  const held = gate();
  exchange = async () => {
    await held.opened;
    return grant("id");
  };
  const pending = reportAfterSignIn("google-id");
  await settle();
  await clearAccountSession();
  held.open();
  await pending;
  expect(storedSession()).toBeNull();
});

test("a write of another field in flight does not put the session back", async () => {
  const held = gate();
  let first = true;
  const write = spyOn(core, "invoke").getMockImplementation() as (c: string, a?: unknown) => Promise<unknown>;
  spyOn(core, "invoke").mockImplementation((async (command: string, args?: unknown) => {
    if (first && command === "write_text_file_atomic") {
      first = false;
      await held.opened;
    }
    return write(command, args);
  }) as typeof core.invoke);

  // Marks the day, with the session it loaded in the same object.
  const pending = reportOnStartup(freshIdToken);
  await settle();
  const cleared = clearAccountSession();
  await settle();
  held.open();
  await Promise.all([pending, cleared]);
  expect(storedSession()).toBeNull();
});
