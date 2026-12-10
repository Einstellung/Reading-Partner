import { afterEach, expect, test } from "bun:test";
import { useState } from "react";
import { rebuildThreadStoreForTests } from "../../../../src/platform/app/threads";
import { registerLessonDoor } from "../../../../src/reading/session/lesson-entry";
import { requestCall } from "../../../../src/soul/voice/live/call-host";
import type { VoiceCall } from "../../../../src/soul/voice/voice-call";
import type { ReaderChatPage } from "../../../../src/ui/components/companion/lumen-stage";
import { installAppData } from "../../../support/appdata-fake";
import { useDom } from "../../../support/dom";

const { act, cleanup, fireEvent, render } = await useDom();
const { LumenTop } = await import("../../../../src/ui/components/companion/LumenTop");
const { default: ReaderTopBar } = await import("../../../../src/ui/components/reader/ReaderTopBar");

afterEach(cleanup);

function Screen({ page }: { page: "home" | "book" | ReaderChatPage }) {
	const [readerCallTarget, setReaderCallTarget] = useState<HTMLDivElement | null>(null);
	const inReader = page !== "home";
	return (
		<>
			{inReader && (
				<header>
					<ReaderTopBar
						view={{ current: null }}
						stats={null}
						viewReady
						sidebarOpen={false}
						sidebarBusy={false}
						onToggleSidebar={() => {}}
						onCloseReader={() => {}}
						status=""
						tool={{ type: "none", color: "" }}
						onToolChange={() => {}}
						onOpenBookThread={() => {}}
						gate={{ aiPen: null, bookThread: null }}
						onOpenSettings={() => {}}
						settingsAlert={false}
						companionShown
						callControlsRef={setReaderCallTarget}
					/>
				</header>
			)}
			<LumenTop
				shell="desktop"
				shown
				inReader={inReader}
				openBookId={inReader ? "book" : null}
				readerChatPage={page === "lesson" || page === "thread" ? page : undefined}
				readerCallTarget={readerCallTarget}
			/>
		</>
	);
}

const ignore = () => {};
const voice: VoiceCall = {
	start: async () => {},
	stop: async () => {},
	subscribePhase: (cb) => {
		cb("listening");
		return ignore;
	},
	subscribeLevel: () => ignore,
	subscribeEnvelope: () => ignore,
	subscribeError: () => ignore,
	subscribeActivity: () => ignore,
	snapshot: () => { throw new Error("No voice snapshot in this test"); },
	settled: async () => {},
};

test("each desktop screen shows one set of voice controls across screen changes", async () => {
	const { container, rerender } = render(<Screen page="home" />);
	const key = (name: string) => container.querySelector<HTMLButtonElement>(`[data-lumen="${name}"]`)!;
	const check = (live: boolean, inReader: boolean) => {
		const capsule = container.querySelectorAll('[data-lumen="capsule"]');
		expect(capsule).toHaveLength(1);
		expect(container.querySelectorAll('[data-lumen="call"]')).toHaveLength(live ? 0 : 1);
		expect(container.querySelectorAll('[data-lumen="end"]')).toHaveLength(live ? 1 : 0);
		expect(container.querySelectorAll('[data-lumen="mic"]')).toHaveLength(live ? 1 : 0);
		expect(Boolean(capsule[0].closest("header"))).toBe(inReader);
		expect(container.querySelector("[data-lumen-stage]")?.getAttribute("data-lumen-stage"))
			.toBe(inReader ? undefined : live ? "circle" : "idle");
		if (inReader) {
			const buttons = container.querySelectorAll(
				'header button:is([data-lumen], [aria-label="Learn this book with AI"], [aria-label="More"])',
			);
			expect(Array.from(buttons, (button) => button.getAttribute("data-lumen") ?? button.getAttribute("aria-label")))
				.toEqual([...(live ? ["expand", "end", "mic"] : ["call"]), "Learn this book with AI", "More"]);
		}
	};

	check(false, false);
	await act(async () => { expect(requestCall(async () => voice)).toBe(true); });
	check(true, false);

	let opened = false;
	const unregister = registerLessonDoor(() => { opened = true; });
	try {
		rerender(<Screen page="book" />);
		check(true, true);
		fireEvent.click(key("expand"));
		expect(opened).toBe(true);
		rerender(<Screen page="lesson" />);
		check(true, true);
		rerender(<Screen page="thread" />);
		check(true, true);
		fireEvent.click(key("end"));
		check(false, true);
		rerender(<Screen page="lesson" />);
		check(false, true);
		rerender(<Screen page="book" />);
		check(false, true);
		rerender(<Screen page="home" />);
		check(false, false);
	} finally {
		unregister();
	}
});

test("the door has one close key and closing it keeps the voice call running", async () => {
	installAppData();
	rebuildThreadStoreForTests();
	const { container, rerender } = render(<LumenTop shell="desktop" shown />);
	const key = (name: string) => container.querySelector<HTMLButtonElement>(`[data-lumen="${name}"]`)!;
	const dialog = () => container.querySelector('[role="dialog"]');
	const openDoor = async () => {
		await act(async () => { fireEvent.click(key("head")); });
		expect(Boolean(dialog())).toBe(true);
		expect(container.querySelectorAll('[aria-label="Close"]')).toHaveLength(1);
	};

	await openDoor();
	rerender(<LumenTop shell="desktop" shown={false} />);
	fireEvent.click(key("close"));
	expect(Boolean(dialog())).toBe(false);

	rerender(<LumenTop shell="desktop" shown />);
	await openDoor();
	await act(async () => { expect(requestCall(async () => voice)).toBe(true); });
	const capsule = () => container.querySelector('[data-lumen="capsule"]')!;
	expect(capsule().className).not.toContain("flex-col");
	fireEvent.click(key("expand"));
	expect(Boolean(key("close"))).toBe(false);
	expect(capsule().contains(key("shrink"))).toBe(true);
	fireEvent.click(key("shrink"));
	expect(Boolean(key("close"))).toBe(true);
	fireEvent.click(key("expand"));
	fireEvent.keyDown(window, { key: "Escape" });
	expect(Boolean(key("close"))).toBe(true);
	fireEvent.click(key("close"));
	expect(Boolean(dialog())).toBe(false);
	expect(Boolean(key("end"))).toBe(true);
	fireEvent.click(key("end"));
});

test("in the desktop/iPad reader bar, Lumen hides with the top chrome unless a call or lesson is open", async () => {
	const target = document.createElement("div");
	document.body.appendChild(target);
	try {
		const { container, rerender } = render(
			<LumenTop shell="desktop" shown inReader openBookId="book" readerControlsVisible={false} readerCallTarget={target} />,
		);
		const headWrap = () => container.querySelector('[data-lumen="head"]')?.closest("[aria-hidden], .flex-col") as HTMLElement;
		expect(headWrap().getAttribute("aria-hidden")).toBe("true");
		expect(headWrap().className).toContain("opacity-0");

		rerender(<LumenTop shell="desktop" shown inReader openBookId="book" readerControlsVisible readerCallTarget={target} />);
		expect(headWrap().getAttribute("aria-hidden")).toBeNull();
		expect(headWrap().className).not.toContain("opacity-0");

		rerender(<LumenTop shell="desktop" shown inReader openBookId="book" readerControlsVisible={false} readerChatPage="lesson" readerCallTarget={target} />);
		expect(headWrap().getAttribute("aria-hidden")).toBeNull();

		rerender(<LumenTop shell="desktop" shown inReader openBookId="book" readerControlsVisible={false} readerCallTarget={target} />);
		expect(headWrap().getAttribute("aria-hidden")).toBe("true");
		await act(async () => { expect(requestCall(async () => voice)).toBe(true); });
		expect(headWrap().getAttribute("aria-hidden")).toBeNull();
		fireEvent.click(target.querySelector<HTMLButtonElement>('[data-lumen="end"]')!);
	} finally {
		target.remove();
	}
});
