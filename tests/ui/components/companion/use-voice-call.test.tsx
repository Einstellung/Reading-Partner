// The call key after a call that did not end with a hang-up
// (src/ui/components/companion/use-voice-call.ts). voice-call-line.test.ts holds
// the rule; this is the part only a render shows — that the next start builds a
// new call instead of returning on the dead one it still holds.
//
// Run: bun test tests/ui/components/companion/use-voice-call.test.tsx

import { afterEach, expect, test } from "bun:test";

import { useDom } from "../../../support/dom";
import type { SessionPhase } from "../../../../src/soul/voice/voice-session";
import type { VoiceCall, VoiceCallError, VoiceCallSnapshot } from "../../../../src/soul/voice/voice-call";

const { act, cleanup, render, waitFor } = await useDom();
afterEach(cleanup);

const { useVoiceCall } = await import("../../../../src/ui/components/companion/use-voice-call");
const { requestCall } = await import("../../../../src/soul/voice/live/call-host");

// A call with the native side scripted: its start either fails or brings the
// call up, and an up call can be ended from the device's side.
function scriptedCall(start: "fails" | "opens") {
	let running = false;
	const phases = new Set<(phase: SessionPhase) => void>();
	const errors = new Set<(error: VoiceCallError | null) => void>();
	const say = (phase: SessionPhase, error: VoiceCallError | null) => {
		for (const cb of phases) cb(phase);
		for (const cb of errors) cb(error);
	};
	const call = {
		async start() {
			if (start === "fails") say("idle", { reason: "start-failed", message: "The recognizer would not start." });
			else {
				running = true;
				say("listening", null);
			}
		},
		async stop() {
			running = false;
		},
		subscribePhase: (cb: (phase: SessionPhase) => void) => (phases.add(cb), () => void phases.delete(cb)),
		subscribeError: (cb: (error: VoiceCallError | null) => void) => (errors.add(cb), () => void errors.delete(cb)),
		subscribeLevel: () => () => {},
		subscribeEnvelope: () => () => {},
		subscribeActivity: () => () => {},
		snapshot: () => ({ running }) as VoiceCallSnapshot,
		settled: async () => {},
	} as unknown as VoiceCall;
	return {
		call,
		endFromDevice() {
			running = false;
			say("idle", { reason: "interrupted", message: "The call was interrupted. Tap to start it again." });
		},
	};
}

function Probe() {
	const call = useVoiceCall({});
	return <span data-testid="call">{`${call.phase}|${call.error?.reason ?? ""}`}</span>;
}

function read(container: HTMLElement): string {
	return container.querySelector("[data-testid=call]")?.textContent ?? "";
}

test("a start that failed does not hold the line: the next tap builds a new call", async () => {
	const { container } = render(<Probe />);
	const first = scriptedCall("fails");
	const second = scriptedCall("opens");
	let built = 0;
	act(() => {
		requestCall(async () => (++built, first.call));
	});
	await waitFor(() => expect(read(container)).toBe("idle|start-failed"));

	act(() => {
		requestCall(async () => (++built, second.call));
	});
	await waitFor(() => expect(read(container)).toBe("listening|"));
	expect(built).toBe(2);
});

test("a call the device ended does not hold the line either", async () => {
	const { container } = render(<Probe />);
	const first = scriptedCall("opens");
	const second = scriptedCall("opens");
	act(() => {
		requestCall(async () => first.call);
	});
	await waitFor(() => expect(read(container)).toBe("listening|"));

	act(() => first.endFromDevice());
	expect(read(container)).toBe("idle|interrupted");

	let built = false;
	act(() => {
		requestCall(async () => ((built = true), second.call));
	});
	await waitFor(() => expect(read(container)).toBe("listening|"));
	expect(built).toBe(true);
});

test("a call that is up still holds the line: a second tap builds nothing", async () => {
	const { container } = render(<Probe />);
	const first = scriptedCall("opens");
	act(() => {
		requestCall(async () => first.call);
	});
	await waitFor(() => expect(read(container)).toBe("listening|"));

	let built = false;
	act(() => {
		requestCall(async () => ((built = true), scriptedCall("opens").call));
	});
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(built).toBe(false);
});
