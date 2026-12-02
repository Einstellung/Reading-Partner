// Lumen at the top centre of every screen (2026-12 redesign, replacing the
// draggable corner): a small head and a name pill under it, the box's red case
// and its count beside him. The call key is next to him on the wide shell
// and at the top right on the phone.
//
// Rendering and event binding only. What a tap, a drag, Escape and the pill
// mean is lumen-stage.ts; what a tap opens over a book is the book's lesson
// (reading/session/lesson-entry.ts openLessonDoor); box cards and their jumps
// are the corner's own modules (box-jump.ts, box-cards.ts).
//
// Outside a call a tap is the way into a conversation: over a book its
// lesson (the iPad and desktop book page, the phone's lesson sheet),
// anywhere else Lumen's own conversation at the door, a full page on the iPad
// and the desktop and the whole screen on the phone.
//
// The call key starts a call and becomes the call's pill: hang up and the
// microphone, stacked on the phone and in a row in the wide top bar, plus the
// grow or shrink key where there is a bigger or smaller size. During a call the
// pill under his head says so, and for a moment after it starts or the
// conversation shown changes, where what is said is filed.
//
// Sizes in a call: on the phone small, a 130px circle, the top half over the
// transcript, the whole screen; a tap on him grows one size and the grip drags
// between them. On the iPad and the desktop small, the conversation's page,
// the whole screen; Escape steps back one. One head moves between all of them:
// its box is resized and moved with a transition, so a size change is one
// continuous motion and not a swap.
//
// The call is built here and held for the life of the shell (use-voice-call.ts),
// so it outlives every screen it is carried across.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";

import type { BoxItem } from "../../../box/types";
import { useT } from "../../../i18n";
import { voiceStartFeedback, voiceStopFeedback } from "../../../platform/app/haptics";
import { hasNativeSpeech } from "../../../platform/app/platform";
import { subscribeVoiceCapability } from "../../../platform/app/voice-capability";
import { IconEnd, IconExpand, IconMic, IconMicOff, IconPhone, IconShrink } from "../base/icons";
import { useCompanionName } from "../base/use-companion-name";
import { cn } from "../lib/utils";
import { orbErrorLine } from "../orb/orb";
import { Button } from "../ui/button";
import { OVERLAY_Z, useBottomSheetOpen } from "../ui/overlay";
import { CallResultCard } from "./CallResultCard";
import { Companion, CompanionCase } from "./Companion";
import type { CompanionJumpTargets } from "./CompanionCorner";
import { DoorChat, type DoorBox } from "./DoorChat";
import { ErrorLine } from "./ErrorLine";
import { LumenCallScreen, Grip, type GripHandlers } from "./LumenCallScreen";
import { badgeCount, caseLabel } from "./box-cards";
import { doorFocusKey, type DoorFocus, type Place } from "./box-jump";
import { dismissBoxItem, followBoxItem, registerDoorOpener } from "./box-follow";
import { voiceOffLine } from "./door-voice";
import type { IntakeOpenDocument } from "./intake-view";
import {
	FILED_MS,
	FREE_ROOM_PX,
	WIDE_HEAD_PX,
	escapeStep,
	keepsFreeRoom,
	modalityAfter,
	growPhone,
	phoneTap,
	pillLine,
	shrinkPhone,
	stageAfterDrag,
	wideForm,
	wideStage,
	wideTap,
	type Modality,
	type PhoneStage,
	type ReaderChatPage,
	type WideStage,
} from "./lumen-stage";
import { openLessonDoor } from "../../../reading/session/lesson-entry";
import {
	PHONE_CALL_PILL_TOP_PX,
	PHONE_KEY_EDGE_PX,
	PHONE_KEY_TOP_PX,
	PHONE_SMALL_HEAD_PX,
	PHONE_TOUCH_PX,
	phoneHeadShown,
	phoneKeyShown,
	phoneLumen,
	useReaderWantsLumen,
} from "./phone-row";
import { useBoxItems } from "./use-box-items";
import { useVoiceCall, voiceCallHandle } from "./use-voice-call";

interface DoorOpen {
	date?: string;
	focus?: DoorFocus;
}

// Where the head stands and how big it is at each size: its outer box, the
// 130px circle included. `top` is a CSS length so the safe area and the
// viewport go in as they are.
const SAFE_TOP = "env(safe-area-inset-top)";
const PHONE_HEAD: Record<PhoneStage, { size: number | string; top: string }> = {
	small: { size: PHONE_TOUCH_PX, top: SAFE_TOP },
	mid: { size: 130, top: `calc(${SAFE_TOP} + 10px)` },
	half: { size: 168, top: `calc(25dvh - 104px)` },
	// A landscape phone is short: he shrinks with the height so the last line under him stays clear.
	full: { size: "min(260px, 38dvh)", top: "calc(42dvh - min(170px, 31dvh))" },
};
const WIDE_HEAD: Record<"free" | "bar" | "full", { size: number; top: string }> = {
	free: { size: WIDE_HEAD_PX.free.size, top: `calc(${SAFE_TOP} + ${WIDE_HEAD_PX.free.top}px)` },
	bar: { size: WIDE_HEAD_PX.bar.size, top: `calc(${SAFE_TOP} + ${WIDE_HEAD_PX.bar.top}px)` },
	full: { size: 300, top: `calc(40dvh - 190px)` },
};
const MOVE = "320ms cubic-bezier(0.2, 0.8, 0.2, 1)";
const VOICE_NOTE_MS = 4000;
const PHONE_SMALL_FIGURE = {
	"--companion-figure-inset": `${(PHONE_TOUCH_PX - PHONE_SMALL_HEAD_PX) / 2}px`,
} as CSSProperties;

export function LumenTop({
	shell,
	shown,
	inReader = false,
	stoodDown = false,
	openBookId = null,
	bookTitle = null,
	readerChatPage,
	targets,
}: {
	shell: "phone" | "desktop";
	/** The logo's switch, per device (corner-pref.ts). Hidden draws nothing but a call already up. */
	shown: boolean;
	inReader?: boolean;
	/** A screen that wants Lumen out of the way while it is up (the phone's PDF lesson, docs/74). */
	stoodDown?: boolean;
	openBookId?: string | null;
	/** The open book's title: where a call over it is filed. */
	bookTitle?: string | null;
	/** The kind of reader conversation filling the window on iPad and desktop. */
	readerChatPage?: ReaderChatPage;
	targets: CompanionJumpTargets;
}) {
	const t = useT();
	const companionName = useCompanionName();
	const asPhone = shell === "phone";
	const sheet = useBottomSheetOpen();

	const box = useBoxItems();
	const count = box.items.length;
	const [note, setNote] = useState<string | null>(null);

	const call = useVoiceCall({ inReader });
	const live = call.phase !== "idle";
	const speaks = useSyncExternalStore(subscribeVoiceCapability, hasNativeSpeech);
	const handle = voiceCallHandle(call);
	const [voiceNote, setVoiceNote] = useState<string | null>(null);
	const errorLine = voiceNote ?? (speaks ? orbErrorLine(handle.error) : null);

	const [door, setDoor] = useState<DoorOpen | null>(null);
	const [phoneStage, setPhoneStage] = useState<PhoneStage>("small");
	const [full, setFull] = useState(false);
	const [muted, setMuted] = useState(false);
	const page = door === null ? readerChatPage : "door";
	const pageUp = page !== undefined;
	const stage: PhoneStage | WideStage = asPhone ? phoneStage : wideStage(full, pageUp);
	const form = asPhone ? null : wideForm(stage as WideStage, inReader);
	const readerWants = useReaderWantsLumen();

	// The phone shell and its reader make room for Lumen's row (phone-row.ts).
	useEffect(() => {
		if (!asPhone) return;
		phoneLumen.set({ atTop: shown || live, live });
	}, [asPhone, shown, live]);
	useEffect(() => {
		if (!asPhone) return;
		return () => phoneLumen.set({ atTop: false, live: false });
	}, [asPhone]);

	const openDoor = useCallback(() => {
		setNote(null);
		setDoor((open) => open ?? {});
	}, []);
	const closeDoor = useCallback(() => setDoor(null), []);
	const openDoorOn = useCallback((date: string, focus?: DoorFocus) => setDoor({ date, ...(focus ? { focus } : {}) }), []);
	// The lesson's box cards (App.tsx) open this conversation through the same door.
	useEffect(() => registerDoorOpener(openDoorOn), [openDoorOn]);

	// A call that ends puts every size back.
	useEffect(() => {
		if (live) return;
		setPhoneStage("small");
		setFull(false);
		setMuted(false);
	}, [live]);

	useEffect(() => {
		if (!voiceNote) return;
		const timer = window.setTimeout(() => setVoiceNote(null), VOICE_NOTE_MS);
		return () => window.clearTimeout(timer);
	}, [voiceNote]);

	// Where what is said is filed: the book over a book, his own conversation
	// anywhere else. Said for a moment when the call starts and whenever that changes.
	const place = door === null && inReader && bookTitle ? bookTitle : companionName;
	const [filing, setFiling] = useState(false);
	useEffect(() => {
		if (!live) {
			setFiling(false);
			return;
		}
		setFiling(true);
		const timer = window.setTimeout(() => setFiling(false), FILED_MS);
		return () => window.clearTimeout(timer);
	}, [live, place, readerChatPage]);
	const line = pillLine(live, filing, place);

	const startCall = useCallback(() => {
		if (!speaks) {
			setVoiceNote(t(voiceOffLine("no-device")));
			return;
		}
		setVoiceNote(null);
		call.start();
		void voiceStartFeedback();
	}, [speaks, call, t]);
	const endCall = useCallback(() => {
		call.stop();
		void voiceStopFeedback();
	}, [call]);

	const tap = () => {
		const action = asPhone ? phoneTap(live, inReader, phoneStage) : wideTap(live, inReader, stage as WideStage, page);
		if (action === "reader-tap") {
			if (!openLessonDoor()) openDoor();
		} else if (action === "open-door") openDoor();
		else if (action === "grow") setPhoneStage(growPhone);
		else if (action === "enter-full") setFull(true);
	};

	// Escape on the desktop: the whole screen back to the page, the door's page
	// closed. Captured ahead of the shell's own Escape (reader/escape.ts), which
	// takes the reader's page down, so one press is one step.
	const fullRef = useRef(full);
	fullRef.current = full;
	const doorRef = useRef(door);
	doorRef.current = door;
	useEffect(() => {
		if (asPhone) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.repeat) return;
			const step = escapeStep(fullRef.current, doorRef.current !== null);
			if (!step) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			if (step === "exit-full") setFull(false);
			else closeDoor();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [asPhone, closeDoor]);

	// A screen with no bar moves down to leave Lumen standing free his room
	// (App.tsx reads the property on the column beside the sidebar).
	const freeRoom = keepsFreeRoom(asPhone, shown || live, inReader);
	useEffect(() => {
		if (!freeRoom) return;
		const root = document.documentElement;
		root.style.setProperty("--lumen-free-room", `${FREE_ROOM_PX}px`);
		return () => {
			root.style.removeProperty("--lumen-free-room");
		};
	}, [freeRoom]);

	// The head's focus ring follows the keyboard only: after a press, the focus
	// Escape hands back to him draws no ring (lumen-stage.ts modalityAfter).
	const [modality, setModality] = useState<Modality>("pointer");
	useEffect(() => {
		const onPointer = () => setModality((now) => modalityAfter(now, { type: "pointerdown" }));
		const onKey = (event: KeyboardEvent) => setModality((now) => modalityAfter(now, { type: "keydown", key: event.key }));
		window.addEventListener("pointerdown", onPointer, true);
		window.addEventListener("keydown", onKey, true);
		return () => {
			window.removeEventListener("pointerdown", onPointer, true);
			window.removeEventListener("keydown", onKey, true);
		};
	}, []);

	// The grip: a drag down grows, up shrinks, a tap does nothing (lumen-stage.ts).
	const gripFrom = useRef<number | null>(null);
	const grip: GripHandlers = {
		onPointerDown: (event: PointerEvent<HTMLElement>) => {
			try {
				event.currentTarget.setPointerCapture(event.pointerId);
			} catch {
				// Without capture the release still lands while over the grip.
			}
			gripFrom.current = event.clientY;
		},
		onPointerUp: (event: PointerEvent<HTMLElement>) => {
			const from = gripFrom.current;
			gripFrom.current = null;
			if (from !== null) setPhoneStage((now) => stageAfterDrag(now, event.clientY - from));
		},
		onPointerCancel: () => {
			gripFrom.current = null;
		},
	};

	const place_ = useMemo<Place>(
		() => ({ shell: asPhone ? "phone" : "desktop", inReader, openBookId }),
		[asPhone, inReader, openBookId],
	);
	const follow = useCallback(
		(item: BoxItem) => followBoxItem(item, place_, { targets, leaveDoor: closeDoor, openDoor: openDoorOn, say: setNote }),
		[place_, targets, closeDoor, openDoorOn],
	);
	const dismiss = useCallback((item: BoxItem) => dismissBoxItem(item), []);
	const doorBox = useMemo<DoorBox>(
		() => ({ items: box.items, titles: box.titles, onFollow: (item) => void follow(item), onDismiss: dismiss, note }),
		[box, follow, dismiss, note],
	);
	const openDocument = useCallback(
		(doc: IntakeOpenDocument) => {
			closeDoor();
			void targets.openDocument?.(doc);
		},
		[targets, closeDoor],
	);

	const doorChat = door && (
		<DoorChat
			key={`${door.date ?? "today"}:${doorFocusKey(door.focus)}`}
			form={asPhone ? "sheet" : "page"}
			lumenRow={asPhone && (shown || live)}
			{...(door.date ? { date: door.date } : {})}
			{...(door.focus ? { focus: door.focus } : {})}
			box={doorBox}
			onOpenDocument={openDocument}
			onClose={closeDoor}
		/>
	);
	if (!shown && !live) return <>{doorChat}</>;

	const head = asPhone ? PHONE_HEAD[phoneStage] : WIDE_HEAD[form ?? "bar"];
	const inBar = form === "bar";
	const big = stage === "half" || stage === "full";
	// The door's own sheet keeps him: his row is its top bar. Any other sheet
	// over the screen puts him away while he is small.
	const overSheet = sheet && !big && door === null;
	const phoneHead = { inReader, readerWants, live, stage: phoneStage };
	const hidden = overSheet || stoodDown || (asPhone && !phoneHeadShown(phoneHead));
	const keyHidden = overSheet || stoodDown || (asPhone && !phoneKeyShown(phoneHead));
	// One line while he is small, so head and pill fit the wide 44px top bar and the phone's row.
	const pillAcross = asPhone ? phoneStage === "small" : inBar;
	const callKeySize = asPhone ? "icon-touch" : "icon";
	const shownCount = badgeCount(count);
	const canExpand = !asPhone && live && stage === "page";
	const canShrink = live && (asPhone ? phoneStage !== "small" : stage === "full");

	// The name pill: under him on the phone, standing free and at full size;
	// in a bar, one line beside him, inside the bar and off the page under it.
	const pill = (
		<div
			className={cn(
				"flex items-center rounded-full border border-border bg-background/95 px-2.5 py-0.5 text-center shadow-sm",
				inBar
					? "absolute left-full top-1/2 ml-1.5 max-w-56 -translate-y-1/2 flex-row gap-1"
					: undefined,
				// Leave room for the compact reader's 6rem page label and the right actions.
				inBar && inReader && "sm:max-lg:max-w-[max(2.25rem,calc(50dvw-var(--reader-actions-width)-8.3125rem-env(safe-area-inset-right)))]",
				!inBar && (pillAcross
					? "mt-0.5 max-w-[min(60vw,15rem)] flex-row gap-1"
					: "mt-0.5 flex-col"),
			)}
		>
			<span
				className={cn(
					"shrink-0 whitespace-nowrap text-[11px] font-semibold leading-tight text-foreground",
					inBar && inReader && "sm:max-lg:truncate",
					inBar && inReader && (live ? "sm:max-lg:max-w-[60%]" : "sm:max-lg:max-w-full"),
				)}
			>{companionName}</span>
			{line.kind !== "none" && pillAcross && (
				<span aria-hidden className="text-[10px] leading-tight text-muted-foreground">
					·
				</span>
			)}
			{line.kind !== "none" && (
				<span role="status" className="min-w-0 truncate whitespace-nowrap text-[10px] leading-tight text-muted-foreground">
					{line.kind === "filed" ? t("shell.companion.filedTo", { place: line.place }) : t("shell.companion.inCallStatus")}
				</span>
			)}
		</div>
	);

	const boxButton = shownCount !== null && (stage === "small" || stage === "page") && (
		<button
			type="button"
			aria-label={caseLabel(count)}
			aria-haspopup="dialog"
			data-lumen={asPhone ? undefined : "box"}
			onClick={openDoor}
			className={cn(
				"pointer-events-auto flex h-11 items-center justify-center",
				asPhone ? "absolute right-full top-1/2 mr-0.5 w-11 -translate-y-1/2" : "w-9",
			)}
		>
			<span className={cn("relative block", asPhone || form === "free" ? "h-7 w-7" : "h-6 w-6")}>
				<CompanionCase />
				<span className="pointer-events-none absolute -left-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-line px-1 text-[10px] font-semibold leading-none text-background ring-2 ring-background">
					{shownCount}
				</span>
			</span>
		</button>
	);

	const callKeys = live ? (
		<div
			className={cn(
				"flex items-center gap-1",
				asPhone
					? "flex-col rounded-full border border-border bg-background/95 p-1 shadow-sm"
					: "flex-row-reverse [&_button]:pointer-events-auto",
				// The wide pill's background extends outside the targets without shifting the hang-up key.
				!asPhone && !inBar && "relative before:pointer-events-none before:absolute before:-inset-1 before:rounded-full before:border before:border-border before:bg-background/95 before:shadow-sm [&_button]:relative",
			)}
		>
			<Button
				type="button"
				variant="end"
				size={callKeySize}
				aria-label={t("shell.companion.hangUp")}
				title={t("shell.companion.hangUp")}
				onClick={endCall}
				data-lumen="end"
				className="rounded-full"
			>
				<IconEnd size={16} />
			</Button>
			<Button
				type="button"
				variant="ghost"
				size={callKeySize}
				aria-pressed={muted}
				aria-label={muted ? t("shell.companion.unmute") : t("shell.companion.mute")}
				title={muted ? t("shell.companion.unmute") : t("shell.companion.mute")}
				onClick={() => setMuted((m) => !m)}
				data-lumen="mic"
				className={cn("rounded-full", muted ? "text-destructive" : "text-muted-foreground")}
			>
				{muted ? <IconMicOff size={16} /> : <IconMic size={16} />}
			</Button>
			{canShrink && (
				<Button
					type="button"
					variant="ghost"
					size={callKeySize}
					aria-label={t("shell.door.shrink")}
					title={t("shell.door.shrink")}
					onClick={() => (asPhone ? setPhoneStage(shrinkPhone) : setFull(false))}
					data-lumen="shrink"
					className="rounded-full text-muted-foreground"
				>
					<IconShrink size={15} />
				</Button>
			)}
		</div>
	) : (
		<Button
			type="button"
			variant="ghost"
			size={callKeySize}
			aria-label={t("shell.companion.call", { name: companionName })}
			title={t("shell.companion.call", { name: companionName })}
			aria-disabled={speaks ? undefined : true}
			onClick={startCall}
			data-lumen="call"
			className={cn(
				"pointer-events-auto rounded-full text-muted-foreground",
				asPhone && "border border-border bg-background/90 shadow-sm",
				!speaks && "opacity-50",
			)}
		>
			<IconPhone size={18} />
		</Button>
	);

	return (
		<>
			{doorChat}
			{live && asPhone && big && (
				<LumenCallScreen
					stage={phoneStage as "half" | "full"}
					grip={grip}
					placeholder={t("shell.door.placeholder", { name: companionName })}
				/>
			)}
			{live && !asPhone && stage === "full" && (
				<LumenCallScreen stage="full" grip={grip} placeholder={t("shell.door.placeholder", { name: companionName })} />
			)}

			{/* Lumen: one head for every size, moved and resized in place. */}
			<div
				className={cn(
					"pointer-events-none fixed left-1/2 flex -translate-x-1/2 flex-col items-center",
					hidden && "invisible",
					OVERLAY_Z.floatingTop,
				)}
				style={{ top: head.top, transition: `top ${MOVE}` }}
			>
				<div className="relative">
					<div
						className={cn(
							"rounded-full transition-[background-color,box-shadow,padding,transform] duration-300 can-hover:hover:scale-[1.06]",
							stage === "mid" ? "bg-background p-2.5 shadow-lg ring-1 ring-black/5" : "p-0",
						)}
						style={{ width: head.size, height: head.size, transition: `width ${MOVE}, height ${MOVE}, padding ${MOVE}, background-color ${MOVE}, transform 150ms ease-out` }}
					>
						<Companion
							handle={handle}
							attention={call.attention}
							still={inReader && !live}
							label={live ? t("shell.companion.inCall", { name: companionName }) : t("shell.companion.tapToChat", { name: companionName })}
							aria-haspopup="dialog"
							aria-expanded={pageUp}
							onActivate={tap}
							data-lumen="head"
							data-modality={modality}
							style={asPhone && phoneStage === "small" ? PHONE_SMALL_FIGURE : undefined}
							className="pointer-events-auto h-full w-full touch-none select-none rounded-full outline-hidden [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring data-[modality=pointer]:focus-visible:outline-none"
						/>
					</div>
					{asPhone ? boxButton : (
						<div
							data-lumen-bar={inReader && !keyHidden ? "" : undefined}
							className="absolute right-full top-1/2 mr-1 flex -translate-y-1/2 flex-row-reverse items-center gap-1"
						>
							{callKeys}
							{boxButton}
						</div>
					)}
					{inBar && pill}
				</div>
				{!inBar && pill}
				{asPhone && live && stage === "mid" && <Grip handlers={grip} label={t("shell.companion.grip")} />}
				{!big && call.card && (
					<div className="pointer-events-auto mt-2">
						<CallResultCard card={call.card} onClose={call.dismissCard} />
					</div>
				)}
				{!big && errorLine && (
					<div className="mt-2">
						<ErrorLine line={errorLine} />
					</div>
				)}
			</div>

			{(asPhone || canExpand) && (
				<div
					className={cn("fixed flex items-center", !asPhone && "h-11", keyHidden && "invisible", OVERLAY_Z.floatingTop)}
					style={{
						top: asPhone ? `calc(${SAFE_TOP} + ${live ? PHONE_CALL_PILL_TOP_PX : PHONE_KEY_TOP_PX}px)` : SAFE_TOP,
						right: `calc(env(safe-area-inset-right) + ${asPhone ? PHONE_KEY_EDGE_PX : 8}px)`,
					}}
				>
					{asPhone ? callKeys : (
						<Button
							type="button"
							variant="ghost"
							size={callKeySize}
							aria-label={t("shell.door.expand")}
							title={t("shell.door.expand")}
							onClick={() => setFull(true)}
							data-lumen="expand"
							className="rounded-full text-muted-foreground"
						>
							<IconExpand size={15} />
						</Button>
					)}
				</div>
			)}
		</>
	);
}
