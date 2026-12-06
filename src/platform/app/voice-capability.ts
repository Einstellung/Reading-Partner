// Whether this device can hold a voice call or dictate on device
// (docs/companion/89, docs/1021).
//
// iOS always can, and Windows/Linux never can, so neither asks anything. Android
// and macOS ask the voice plugin's `voice_capability` command: Android checks OS
// level, shipped engine ABI, and RAM; macOS checks whether OS 26+ Apple Silicon
// SpeechAnalyzer is available. The answer is held here for the life of the
// webview.
//
// Until the command answers, and if it never does (it fails, the ACL refuses
// it, an older shell does not have it), the capability is false. There is no
// degraded mode: no capability means no voice entry point at all.
//
// `subscribeVoiceCapability` exists because the answer lands after first
// paint. Components that read `hasNativeSpeech()` or `hasOnDeviceDictation()`
// through `useSyncExternalStore` show the entry the moment it is known.

import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";

export const VOICE_CAPABILITY_COMMAND = "plugin:voice|voice_capability";

type Invoke = <T>(command: string) => Promise<T>;

let androidCall = false;
let macosCall = false;
// The demo build's fake voice plugin (src/demo/voice.ts) answers on any host,
// so the call's screens can be looked at on a desktop too (docs/platform/726).
let demoCall = false;
let started = false;
const listeners = new Set<() => void>();

function hostPlatform(): string | null {
	try {
		return platform();
	} catch {
		// Not running under Tauri (unit tests, plain-browser dev).
		return null;
	}
}

// The Android answer as last heard; false until it arrives.
export function androidVoiceCapable(): boolean {
	return androidCall;
}

// The macOS answer as last heard; false until it arrives.
export function macosVoiceCapable(): boolean {
	return macosCall;
}

// Whether this device can dictate on device: always on iOS, probed on macOS 26+,
// false on Android, Windows, and Linux.
export function onDeviceDictationCapable(): boolean {
	switch (hostPlatform()) {
		case "ios":
			return true;
		case "macos":
			return macosCall;
		default:
			return false;
	}
}

// Whether this device can hold a voice call. A function of the platform alone
// on iOS (true) and Linux/Windows (false); on Android and macOS, what the
// plugin said (plus demo mode on desktop).
export function voiceCallCapable(): boolean {
	switch (hostPlatform()) {
		case "ios":
			return true;
		case "android":
			return androidCall;
		case "macos":
			return macosCall || demoCall;
		default:
			return demoCall;
	}
}

// Ask once on Android and macOS. Safe to call again: the second call is a
// no-op. Never throws; a failed command leaves the capability false.
export async function loadVoiceCapability(call: Invoke = invoke): Promise<void> {
	const host = hostPlatform();
	if (started || (host !== "android" && host !== "macos")) return;
	started = true;
	let answer: unknown;
	try {
		answer = await call<unknown>(VOICE_CAPABILITY_COMMAND);
	} catch {
		return;
	}
	const ok = typeof answer === "object" && answer !== null && (answer as { call?: unknown }).call === true;
	const changed = host === "android" ? ok !== androidCall : ok !== macosCall;
	if (!changed) return;
	if (host === "android") androidCall = ok;
	else macosCall = ok;
	for (const fn of [...listeners]) fn();
}

/** The demo build only: its fake voice plugin can hold a call on a desktop host. */
export function allowDemoVoiceCall(): void {
	demoCall = true;
	for (const fn of [...listeners]) fn();
}

export function subscribeVoiceCapability(fn: () => void): () => void {
	listeners.add(fn);
	return () => {
		listeners.delete(fn);
	};
}

// Test seam: forget what was heard and let the next load ask again.
export function resetVoiceCapability(): void {
	androidCall = false;
	macosCall = false;
	demoCall = false;
	started = false;
	listeners.clear();
}
