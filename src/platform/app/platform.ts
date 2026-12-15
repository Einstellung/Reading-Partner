// Platform detection for the webview. Used to pick the login layout: desktop
// keeps the loopback OAuth flow as the primary path; iOS (iPhone/iPad) has no
// working loopback listener, so the code-based flows are promoted to primary.
//
// The authoritative answer comes from the OS plugin (the Rust side knows the
// real platform). UA sniffing is only a fallback for non-Tauri contexts (tests,
// plain-browser dev): iPadOS webviews masquerade as "Macintosh" and were
// observed with a touch-point count that defeats the classic heuristic, so the
// plugin call is the one that matters on device.

import { platform } from "@tauri-apps/plugin-os";
import { onDeviceDictationCapable, voiceCallCapable } from "./voice-capability";

// Whether the host transcribes speech on the device, streaming partials as it
// goes (docs/15, docs/1021). iOS 26+ and macOS 26+ (Apple Silicon) do, via the
// voice plugin's SpeechAnalyzer stack; Android, Windows, Linux, and macOS < 26
// return false.
export function hasOnDeviceDictation(): boolean {
	return onDeviceDictationCapable();
}

// Which dictation control a host uses in the composer: iOS opens on its
// full-width hold-to-talk bar ("bar"), macOS 26+ keeps its keyboard with the
// round press-and-hold mic button ("button"), and unsupported hosts render none.
export function dictationControl(): "bar" | "button" | null {
	if (!hasOnDeviceDictation()) return null;
	return currentPlatform() === "ios" ? "bar" : "button";
}

// Whether the host can hold a voice call: listen, think and say the answer out
// loud (docs/33, docs/companion/89, docs/1021). iOS always can; Android and
// macOS can when the device passes the voice plugin's capability check
// (voice-capability.ts, false until it answers); Windows and Linux have no audio
// path behind it.
//
// Its own question rather than hasOnDeviceDictation's: that one is the
// dictation path and this one is the call, and Android answers yes to this one
// and no to that one.
export function hasNativeSpeech(): boolean {
	return voiceCallCapable();
}

export function hasPlayheadLongSpeech(): boolean {
	if (!hasNativeSpeech()) return false;
	const os = currentPlatform();
	return os === "ios" || os === "macos";
}

// Whether the host can render an article in a hidden webview
// (src-tauri/src/webview_fetch, docs/17): the command is compiled `#[cfg(desktop)]`,
// and behind it is a bridge into the hidden page's DOM, which exists for
// WebKitGTK on Linux and for WKWebView on macOS. Windows is registered but
// returns `unsupported`; iOS has no command at all.
const WEBVIEW_FETCH_PLATFORMS = new Set(["linux", "macos"]);

export function hasWebviewFetch(): boolean {
	try {
		return WEBVIEW_FETCH_PLATFORMS.has(platform());
	} catch {
		// Not running under Tauri (unit tests, plain-browser dev).
		return false;
	}
}

// Whether the host can also hold the user's own session with a site: open its
// login page, say whether the profile is signed in, and sign out again
// (src-tauri/src/webview_fetch/session.rs). The same two desktops as
// hasWebviewFetch, and it stays a question of its own because the two are
// answered by different machinery: fetching needs the DOM bridge, holding a
// session needs the engine's cookie store as well — WebKitGTK's cookie manager
// on Linux, WKHTTPCookieStore on macOS. A host that reads pages but cannot
// delete one site's cookies would be offering a sign-in with no way out of it,
// which is worse than offering none.
const WEBVIEW_SIGN_IN_PLATFORMS = new Set(["linux", "macos"]);

export function hasWebviewSignIn(): boolean {
	try {
		return WEBVIEW_SIGN_IN_PLATFORMS.has(platform());
	} catch {
		return false;
	}
}

// Whether this is a phone or tablet OS rather than a desktop one. It decides the
// device's role (docs/36): collection needs tens of seconds of live webview per
// article, and a backgrounded mobile app gets seconds of runtime in total, so
// mobile is a reader and the choice is not offered there. Deliberately by
// platform and not by screen size — an iPad runs the desktop shell and is still
// a reader.
const MOBILE_PLATFORMS = new Set(["ios", "android"]);

export function isMobilePlatform(): boolean {
	try {
		return MOBILE_PLATFORMS.has(platform());
	} catch {
		// Not running under Tauri (unit tests, plain-browser dev): treat the dev
		// machine as the desktop it is.
		return false;
	}
}

// The raw platform name, for display rather than for a decision — every other
// function in this file asks a yes/no question of it, but a sync holdings file
// (docs/59) wants the name itself, next to the app version, so a report about
// another device's tree also says what kind of device it is.
export function currentPlatform(): string {
	try {
		return platform();
	} catch {
		// Not running under Tauri (unit tests, plain-browser dev).
		return "unknown";
	}
}

export function isIOS(): boolean {
	try {
		return platform() === "ios";
	} catch {
		// Not running under Tauri (unit tests, browser dev server).
	}
	if (typeof navigator === "undefined") return false;
	const ua = navigator.userAgent;
	if (/iPad|iPhone|iPod/.test(ua)) return true;
	return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}
