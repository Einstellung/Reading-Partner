// Public sync surface for the shell. Owns the single engine instance and the
// in-memory status the Settings page and shelf subscribe to. Nothing here runs
// unless Google is configured and the user is signed in with auto-sync (or they
// press Sync now).
//
// "Not running" is a state of its own, not the absence of one: whether the
// engine started and why it did not are both part of the status, and health.ts
// turns them into what the user is told.
//
// This is also where the engine meets the host: the shell it was mounted in
// (which decides whether books travel at all) and the window's foreground and
// background edges, both kept out of the pass itself.

import { appData, onPathChanged } from "../app/appdata";
import { APPLE_SIGN_IN_ENABLED } from "../app/apple-sign-in";
import { isDeleted, readDeletions } from "../app/deleted-books";
import { onFileWritten } from "../app/atomic-fs";
import { observeAppLifecycle } from "../app/lifecycle";
import type { Shell } from "../app/shell";
import { DriveBackend } from "./driveBackend";
import { SyncEngine, type EngineDeps } from "./engine";
import { dispatchPull } from "./pull-routes";
import { tauriSyncFs } from "./syncFs";
import { tauriBookFs } from "./books";
import { HOLDINGS_DIR } from "./holdings";
import {
  BASE_DIR,
  tauriBaseStore,
  tauriHoldingsStore,
  tauriTrashJournal,
} from "./localStore";
import { currentDeviceId } from "../app/device";
import { currentPlatform } from "../app/platform";
import { currentAppVersion } from "../app/version";
import { isGoogleConfigured } from "./googleConfig";
import {
  appAccountIdentity,
  appAccountUsesGoogle,
  clearAccountSession,
  markGoogleDriveOnly,
  observeAccountIdentity,
  reportAppleOnStartup,
  reportAfterSignIn,
  reportOnStartup,
  selectGoogleAccount,
  type AppAccountIdentity,
} from "../account";
import {
  currentEmail,
  freshIdToken,
  getAccessToken,
  isSignedIn,
  loadAuth,
  signIn,
  signOut,
} from "./auth";
import { createFirstPassWatch } from "./first-pass";
import { nextGraceSince, syncStartAction } from "./health";
import {
  emptyState,
  loadState,
  recordPassResult,
  saveState,
  signedInState,
  signedOutState,
  type SyncState,
} from "./state";

export { isGoogleConfigured } from "./googleConfig";
// The app's heartbeat. Exported so that what else runs on this beat — the
// soul's bell pass (src/soul/bell.ts) — runs on the same one rather than on a
// second timer nobody would think to keep in step with it.
export { TICK_MS } from "./engine";
export {
  syncHealth,
  SYNC_GRACE_MS,
  SYNC_STALE_MS,
  type SyncAlert,
  type SyncHealth,
  type SyncHealthReport,
} from "./health";

// Written into sync-state.json when auto-sync is on and the engine cannot run.
// A null lastError next to autoSync:true reads as healthy, which is what let a
// stopped sync go unnoticed for four days (docs/pitfall/51).
export const SIGNED_OUT_STOP_REASON =
  "Auto-sync is on but this device is signed out of Google";

export interface SyncStatus {
  configured: boolean;
  signedIn: boolean;
  email: string | null;
  autoSync: boolean;
  // The ticking engine is started. Distinguishes "syncing" from "auto-sync is
  // on and nothing is running".
  engineStarted: boolean;
  running: boolean;
  lastSyncAt: number | null;
  lastError: string | null;
  // When the current sync setup started running (health.ts), or null before
  // initSync has run.
  graceSince: number | null;
}

let state: SyncState = emptyState();
let engine: SyncEngine | null = null;
let initialized = false;
let signedIn = false;
let email: string | null = null;
let engineStarted = false;
let graceSince: number | null = null;
// Which shell mounted us, as the shell itself reports it in initSync. Not
// re-detected here: the form factor was decided once at mount (docs/22), and
// asking the window a second time could answer differently. Desktop until told
// otherwise — the shell that syncs everything.
let shell: Shell = "desktop";
// Undo for the foreground/background hooks, bound only while the engine ticks.
let unobserveLifecycle: (() => void) | null = null;

const statusListeners = new Set<(s: SyncStatus) => void>();

function buildStatus(): SyncStatus {
  const s = engine?.status();
  return {
    configured: isGoogleConfigured(),
    signedIn,
    email,
    autoSync: state.autoSync,
    engineStarted,
    running: s?.running ?? false,
    lastSyncAt: s?.lastSyncAt ?? state.lastSyncAt,
    lastError: s?.lastError ?? state.lastError,
    graceSince,
  };
}

// The first pass since the start or the last return to the front (first-pass.ts).
// Created with the module, which is the process's own start.
const firstPass = createFirstPassWatch(() => Date.now());

function notify(): void {
  const s = buildStatus();
  firstPass.status(s);
  for (const l of statusListeners) l(s);
}

/**
 * The app came back to the front: the first pass starts over. Called from the
 * engine's own foreground hook, and by anything that acts on the same edge and
 * may hear of it first (presence, the schedule clock). Idempotent.
 */
export function markSyncEdge(): void {
  firstPass.status(buildStatus());
  firstPass.edge();
}

/**
 * Whether the first sync pass since this start or the last return to the front
 * has finished, in error or not, or there is no sync to wait for.
 */
export function firstSyncPassSettled(): boolean {
  return firstPass.settled();
}

// Everything the engine is handed, as a value the test can hold: the pass is
// headless, so every way it reaches the rest of the app is one of these fields.
// `onPulled` is the one the whole pull-route table hangs off — a pass that stops
// announcing what it wrote leaves every route unfired and nothing anywhere
// throws, which is the silence tests/platform/sync/pull-coverage.test.ts exists
// to prevent, and it could not see this line.
//
// The shell is a parameter rather than the module's own, so the books decision
// can be asked both ways without mounting anything.
export function engineDeps(forShell: Shell): EngineDeps {
  const backend = new DriveBackend({
    getToken: getAccessToken,
    ids: state.drive,
    persistIds: () => saveState(state),
  });
  return {
    backend,
    fs: tauriSyncFs,
    books: tauriBookFs,
    // The phone downloads a book only when it is tapped, so it mirrors none;
    // what it imported still goes up every pass until the account has it
    // (docs/13). Decided here rather than in the engine: the pass stays
    // headless, and the one thing it would need — which shell is running — is
    // something the caller already knows.
    booksPolicy: forShell === "phone" ? "upload" : "mirror",
    base: tauriBaseStore,
    trash: tauriTrashJournal,
    // Who this device is, for the tree it publishes (docs/59). Read at pass
    // time rather than now: the engine can be built before device.json has been
    // loaded, and an id that is not there yet means one pass publishes nothing
    // rather than a device publishing under an empty name.
    deviceId: currentDeviceId,
    // "0.15.0 (macos)": the version alone would not say whether a peer stuck on
    // an old build is also the one on the phone.
    appVersion: () => `${currentAppVersion()} (${currentPlatform()})`,
    holdings: tauriHoldingsStore,
    snapshot: state.snapshot,
    purge: state.purge,
    restoredLastSyncAt: state.lastSyncAt,
    // The two ways a local file changes, joined here rather than in the engine:
    // the atomic writer every store writes through (platform/app/atomic-fs.ts),
    // and the AppData door every removal and rename goes through
    // (platform/app/appdata.ts). Both are module-level registries, which is
    // exactly what the pass must not import if it is to stay headless.
    watchLocal: (listener) => {
      const offWrites = onFileWritten(listener);
      const offPaths = onPathChanged(listener);
      return () => {
        offWrites();
        offPaths();
      };
    },
    onPulled: (paths) => dispatchPull(paths),
    onStatus: (r) => {
      recordPassResult(state, r);
      void saveState(state);
      notify();
    },
    onSignedOut: () => void handleSignedOut(),
  };
}

function makeEngine(): SyncEngine {
  return new SyncEngine(engineDeps(shell));
}

function ensureEngine(): SyncEngine {
  if (!engine) engine = makeEngine();
  return engine;
}

// The ticking engine and the lifecycle hooks go up and down together: the hooks
// run passes, so leaving them bound after the user turned auto-sync off would
// keep syncing a device that asked not to be synced. They read `engine` at call
// time — a signed-out engine is replaced, not reused.
function startEngine(): void {
  // A setup that starts now gets the whole grace window before its missing
  // first pass is called a fault; a start on an already ticking engine leaves
  // the anchor where it is (health.ts).
  graceSince = nextGraceSince(graceSince, engineStarted, Date.now());
  ensureEngine().start();
  engineStarted = true;
  unobserveLifecycle ??= observeAppLifecycle(window, {
    onForeground: () => {
      markSyncEdge();
      void engine?.onForeground();
    },
    onBackground: () => void engine?.onBackground(),
  });
}

function stopEngine(): void {
  engine?.stop();
  engineStarted = false;
  unobserveLifecycle?.();
  unobserveLifecycle = null;
}

// A dead refresh token surfaced mid-pass: drop to signed-out but keep all local
// data and the toggle preference (docs/13). The UI prompts for re-login.
async function handleSignedOut(): Promise<void> {
  stopEngine();
  engine = null;
  signedIn = false;
  email = null;
  await signOut().catch(() => {});
  notify();
}

// `shell` is the form factor the entry point mounted (docs/22). It decides
// whether the books channel runs; everything else syncs the same on every
// device.
export async function initSync(mounted: Shell): Promise<void> {
  if (initialized) return;
  initialized = true;
  shell = mounted;
  (window as unknown as { __syncHoldings?: () => string }).__syncHoldings = syncHoldingsReport;
  const queued = state.purge;
  state = await loadState();
  // A purge requested before the file was read (the shells kick both off on the
  // way up and neither waits for the other) is merged in rather than dropped:
  // the module's own state object is replaced here, and whatever was queued on
  // the old one is the only record that the request was ever made.
  if (queued.length > 0) {
    state.purge = [...new Set([...state.purge, ...queued])];
    await saveState(state);
  }
  signedIn = await isSignedIn();
  email = await currentEmail();
  // The day's account registration (docs/platform/665). Not awaited, and it
  // swallows its own failures: sync never waits on it.
  if (signedIn && isGoogleConfigured()) void reportOnStartup(freshIdToken);
  else if (APPLE_SIGN_IN_ENABLED && currentPlatform() === "ios") void reportAppleOnStartup();
  // Covers the paths that start no engine; startEngine sets its own anchor.
  graceSince = Date.now();
  const action = syncStartAction({
    configured: isGoogleConfigured(),
    signedIn,
    autoSync: state.autoSync,
    lastSyncAt: state.lastSyncAt,
  });
  if (action === "start") {
    startEngine();
  } else if (action === "record-stopped") {
    // Say it on disk rather than leaving a state that reads as healthy.
    state.lastError = SIGNED_OUT_STOP_REASON;
    await saveState(state);
  }
  notify();
}

export function subscribeSyncStatus(cb: (s: SyncStatus) => void): () => void {
  statusListeners.add(cb);
  cb(buildStatus());
  return () => statusListeners.delete(cb);
}

async function connectGoogle(forAccount: boolean): Promise<void> {
  if (!forAccount && !signedIn && !(await isSignedIn())) await markGoogleDriveOnly();
  const idToken = await signIn();
  if (forAccount) {
    if (APPLE_SIGN_IN_ENABLED) await selectGoogleAccount();
    // Not awaited; failures are swallowed (docs/platform/665).
    void reportAfterSignIn(idToken);
  }
  signedIn = true;
  email = await currentEmail();
  signedInState(state, email);
  // Auto-sync defaults on after the first sign-in (docs/13).
  state.autoSync = true;
  // Drop any recorded reason the engine was not running; it is running now.
  state.lastError = null;
  await saveState(state);
  startEngine();
  notify();
}

export function signInToGoogle(): Promise<void> {
  return connectGoogle(true);
}

export function connectGoogleDrive(): Promise<void> {
  return connectGoogle(false);
}

export async function signOutOfGoogle(): Promise<void> {
  stopEngine();
  engine = null;
  await signOut();
  signedOutState(state, email);
  signedIn = false;
  email = null;
  await saveState(state);
  // The merge bases and the cached trees describe the Drive being left. Kept
  // into another account's Drive, a base would have a three-way merge read that
  // Drive's missing records as deletions; gone, the next merge takes the union.
  await appData.removeDir(BASE_DIR).catch(() => {});
  await appData.removeDir(HOLDINGS_DIR).catch(() => {});
  notify();
}

export async function signOutOfAppAccount(): Promise<void> {
  if (await appAccountUsesGoogle()) await signOutOfGoogle();
  else await clearAccountSession();
}

export async function currentAppAccount(): Promise<AppAccountIdentity | null> {
  return appAccountIdentity(async () => {
    const profile = await loadAuth();
    return { signedIn: !!profile?.refresh, email: profile?.email ?? null };
  });
}

export function observeAppAccount(onChange: () => void): () => void {
  const offAccount = observeAccountIdentity(onChange);
  let active = true;
  let last: Pick<SyncStatus, "signedIn" | "email"> | null = null;
  const offGoogle = subscribeSyncStatus((status) => {
    const changed = last !== null && (last.signedIn !== status.signedIn ||
      (APPLE_SIGN_IN_ENABLED && last.email !== status.email));
    last = status;
    if (!changed) return;
    if (!APPLE_SIGN_IN_ENABLED) onChange();
    else void appAccountUsesGoogle().then((usesGoogle) => {
      if (active && usesGoogle) onChange();
    });
  });
  return () => {
    active = false;
    offAccount();
    offGoogle();
  };
}

export async function setAutoSyncEnabled(on: boolean): Promise<void> {
  state.autoSync = on;
  // Turning it off leaves nothing to report; turning it on with the engine
  // running lets the first pass set the truth.
  if (!on) state.lastError = null;
  await saveState(state);
  if (on && signedIn && isGoogleConfigured()) startEngine();
  else stopEngine();
  notify();
}

// Say that these paths must not exist in the remote any more, and let the next
// pass take them out (engine.ts). For a build that has retired a file format
// outright: the local copies are the caller's to delete, and this is the half a
// device cannot do by deleting anything, because a sync propagates no file
// deletion of its own (reconcile.ts, docs/13) — a file dropped locally is simply
// left alone in Drive, where it outlives the code that could read it and comes
// back down onto any device whose snapshot does not cover it.
//
// Queued rather than done here: the request arrives when the app starts, which
// says nothing about whether this device is online, signed in, or syncing at
// all. It survives on disk until a pass gets to it, and costs nothing on a
// device that never signs in.
export async function requestRemotePurge(paths: readonly string[]): Promise<void> {
  const next = paths.filter((p) => !state.purge.includes(p));
  if (next.length === 0) return;
  state.purge.push(...next);
  // Before init the module's state is a placeholder that loadState is about to
  // replace; writing it out would put an empty snapshot and autoSync:false over
  // the real file. initSync merges the queue forward instead.
  if (initialized) await saveState(state);
  if (engineStarted) void engine?.syncNow().catch(() => {});
}

// What the last pass made of the devices' trees (docs/59 §7): this device's
// holdings, each peer's, and the deletions inferred from them. Two devices that
// disagree about a file are diagnosed from this and nothing else records why a
// path went, so it is reachable without a screen — `__syncHoldings()` in the
// webview console, on the desktop and over the iPad debug channel alike. A pass
// that did something also logs one line of it (holdings-exchange.ts).
export function syncHoldingsReport(): string {
  return engine?.holdingsReport() ?? "sync: no engine";
}

// Asking for one book, said the way the shelf has to say it when the answer is
// no. The shelf asks before it offers the tap, so this is the second line of
// defence rather than the first (ui/components/phone/shelf-list.ts).
export const NO_ACCOUNT_FOR_BOOK = "Sign in to your account to download this book";

/**
 * Download one book's blob out of the account (docs/13 「书按需下载」, docs/70).
 *
 * The phone's books channel is off, so nothing mirrors a book onto it; this is
 * how the one book the reader tapped gets here. Through the engine, which
 * serialises it against a pass: the channel carries one blob at a time.
 * `onProgress` hears bytes received against the book's size. A download that
 * gives up partway is held in memory, and asking again continues it.
 */
export async function fetchBook(
  hash: string,
  onProgress?: (received: number, total: number) => void,
): Promise<void> {
  if (!signedIn || !isGoogleConfigured()) throw new Error(NO_ACCOUNT_FOR_BOOK);
  // A deleted book is not brought back by asking for it: the blob may still be
  // in Drive for a while after the deletion, and a copy pulled now would be an
  // orphan the next pass cannot see (docs/50).
  if (isDeleted(await readDeletions(), "book", hash)) throw new Error(DELETED_BOOK);
  await ensureEngine().fetchBook(hash, onProgress);
}

export const DELETED_BOOK = "This book was deleted";

/**
 * Upload one book's blob to the account (docs/70): a book imported on the
 * phone, which mirrors none, so the iPad can open it. "no-account" when this
 * device cannot reach one; that is not an error, the book stays here.
 */
export async function pushBook(hash: string): Promise<"uploaded" | "no-account"> {
  if (!signedIn || !isGoogleConfigured()) return "no-account";
  await ensureEngine().pushBook(hash);
  return "uploaded";
}

export async function syncNow(): Promise<void> {
  if (!signedIn || !isGoogleConfigured()) throw new Error("Sign in to Google to sync");
  await ensureEngine().syncNow();
  if (state.autoSync) startEngine();
}
