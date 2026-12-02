// Lumen at the top centre of every screen (2026-12 redesign, replacing the
// draggable corner): a small head and a name pill under it, the box's red case
// and its count beside him, and the call key at the top right.
//
// Rendering and event binding only. What a tap, a drag, Escape and the pill
// mean is lumen-stage.ts; what a tap opens over a book is the book's lesson
// (reading/session/lesson-entry.ts openLessonDoor); box cards and their jumps
// are the corner's own modules (box-jump.ts, box-cards.ts).
//
// A tap in an open conversation delivers unread box cards or focuses its
// composer. A tap from elsewhere is the way into a conversation: over a book its
// lesson (the iPad and desktop book page, the phone's lesson sheet),
// anywhere else Lumen's own conversation at the door, a full page on the iPad
// and the desktop and the whole screen on the phone.
//
// The call key becomes a pill with hang-up and microphone controls stacked
// outside the reader bar and side by side inside it. During a call the
// pill under his head says so, and for a moment after it starts or the
// conversation shown changes, where what is said is filed.
//
// Sizes in a call: on the phone small, a 130px circle, the top half over the
// transcript, the whole screen; outside an open conversation a tap on him
// grows one size and the grip drags between sizes. On the iPad and the desktop small, the conversation's page,
// the whole screen; Escape steps back one. One head moves between all of them:
// its box is resized and moved with a transition, so a size change is one
// continuous motion and not a swap.
//
// The call is built here and held for the life of the shell (use-voice-call.ts),
// so it outlives every screen it is carried across.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";

import type { BoxItem } from "../../../box/types";
import { useT } from "../../../i18n";
import { voiceStartFeedback, voiceStopFeedback } from "../../../platform/app/haptics";
import { hasNativeSpeech } from "../../../platform/app/platform";
import { subscribeVoiceCapability } from "../../../platform/app/voice-capability";
import { IconExpand, IconMic, IconMicOff, IconPhone, IconShrink } from "../base/icons";
import { useCompanionName } from "../base/use-companion-name";
import { useShellKeyboard } from "../common/useKeyboardInset";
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
import { expandedHeadLayout } from "./call-screen-layout";
import { voiceOffLine } from "./door-voice";
import type { IntakeOpenDocument } from "./intake-view";
import {
	AVATAR_PX,
	BAR_HEAD_TOP_PX,
	CIRCLE_AVATAR_PX,
	COMPACT_HEAD_PX,
	FILED_MS,
	FREE_ROOM_PX,
	canExpandWideCall,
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
	PHONE_KEY_EDGE_PX,
	PHONE_KEY_TOP_PX,
	PHONE_TOUCH_PX,
	phoneHeadShown,
	phoneKeyShown,
	phoneLumen,
	useReaderWantsLumen,
} from "./phone-row";
import { useBoxItems } from "./use-box-items";
import type { ChatBoxTap } from "./use-chat-box";
import { doorDate } from "../../../soul/door";
import { voiceDestination, voiceDestinationKey, type ReaderVoiceConversation } from "./voice-destination";
import { useVoiceCall, voiceCallHandle } from "./use-voice-call";

interface DoorOpen {
	date?: string;
	focus?: DoorFocus;
}

const SAFE_TOP = "env(safe-area-inset-top)";
const SAFE_LEFT = "env(safe-area-inset-left)";
const SAFE_RIGHT = "env(safe-area-inset-right)";
const VOICE_NOTE_MS = 4000;
const SOFT_SURFACE = "rounded-full bg-popover shadow-[0_3px_16px_rgb(37_41_34/0.08)]";
const CALL_SURFACE = "relative isolate before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-full before:bg-popover before:shadow-[0_3px_16px_rgb(37_41_34/0.09)] coarse:before:inset-1";
const CALL_BUTTON = "text-muted-foreground can-hover:hover:bg-muted/65 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-ring";
const MIC_STROKE = "[&_rect]:fill-none [&_rect]:stroke-current [&_rect]:stroke-[1.4]";

const FIGURE_SMALL = { "--companion-figure-inset": "-1px" } as CSSProperties;
const FIGURE_COMPACT = { "--companion-figure-inset": "-2px" } as CSSProperties;
const FIGURE_CIRCLE = { "--companion-figure-inset": "1px" } as CSSProperties;

export function LumenTop({
	shell,
	shown,
	inReader = false,
	stoodDown = false,
	openBookId = null,
	bookTitle = null,
	readerChatPage,
	readerVoiceConversation,
	readerControlsVisible = false,
	readerCallTarget,
	onReaderChatTap,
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
	/** The kind of reader conversation on screen. */
	readerChatPage?: ReaderChatPage;
	readerVoiceConversation?: ReaderVoiceConversation;
	readerControlsVisible?: boolean;
	/** The right side of the reader bar, before Book AI and More. */
	readerCallTarget?: HTMLDivElement | null;
	onReaderChatTap?: ChatBoxTap;
	targets: CompanionJumpTargets;
}) {
	const t = useT();
	const companionName = useCompanionName();
	const asPhone = shell === "phone";
	const sheet = useBottomSheetOpen();
	const keyboard = useShellKeyboard();

	const box = useBoxItems();
	const count = box.items.length;
	const [note, setNote] = useState<string | null>(null);

	const [door, setDoor] = useState<DoorOpen | null>(null);
	const demoReaderVoice = import.meta.env.VITE_DEMO === "1";
	const destination = voiceDestination(demoReaderVoice ? openBookId : null, door, readerVoiceConversation);
	const destinationKey = voiceDestinationKey(destination);
	const call = useVoiceCall({ inReader, destination: () => destination });
	const live = call.phase !== "idle";
	const speaks = useSyncExternalStore(subscribeVoiceCapability, hasNativeSpeech);
	const handle = voiceCallHandle(call);
	const [voiceNote, setVoiceNote] = useState<string | null>(null);
	const errorLine = voiceNote ?? (speaks ? orbErrorLine(handle.error) : null);

	const doorBoxTap = useRef<ChatBoxTap | null>(null);
	const [phoneStage, setPhoneStage] = useState<PhoneStage>("small");
	const [full, setFull] = useState(false);
	const [muted, setMuted] = useState(false);
	const page = door === null ? readerChatPage : "door";
	const pageUp = page !== undefined;
	const wide: WideStage = wideStage(full, pageUp);
	const stage = asPhone ? phoneStage : wide;
	const readerBar = inReader && door === null;
	const form = asPhone ? null : wideForm(wide, readerBar);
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
		setDoor((open) => open ?? { date: doorDate() });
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

	let place = companionName;
	if (destination.place === "book") {
		const kind = destination.conversation?.kind;
		if (kind === "mark") place = t("shell.companion.filedMark");
		else if (kind === "aside") place = t("reader.aside.label");
		else if (kind === "lesson") place = t("phone.bookLesson.ariaLabel");
		else place = bookTitle ?? t("shell.box.bookFallback");
	}
	const [filing, setFiling] = useState(false);
	useEffect(() => {
		if (!live) {
			setFiling(false);
			return;
		}
		setFiling(true);
		const timer = window.setTimeout(() => setFiling(false), FILED_MS);
		return () => window.clearTimeout(timer);
	}, [live, destinationKey]);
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
		const action = asPhone ? phoneTap(live, inReader, phoneStage, pageUp) : wideTap(inReader, wide);
		if (action === "chat-tap") {
			const tapChat = door ? doorBoxTap.current : onReaderChatTap;
			tapChat?.(box);
		} else if (action === "reader-tap") {
			if (!openLessonDoor()) openDoor();
		} else if (action === "open-door") openDoor();
		else if (action === "grow") setPhoneStage(growPhone);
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
		<div className={cn(
			"contents",
			// Match the header only when it is drawn, leaving the transcript's size alone with a cramped keyboard.
			asPhone && live && stage === "mid" && "[&>[role=dialog]>div>.bg-chat-surface>div.touch-none:first-child]:min-h-48",
			!asPhone && "[&>[role=dialog]>.bg-chat-surface>div.h-14:first-child]:min-h-20",
		)}>
			<DoorChat
				key={`${door.date ?? "today"}:${doorFocusKey(door.focus)}`}
				form={asPhone ? "sheet" : "page"}
				lumenRow={asPhone && (shown || live)}
				{...(door.date ? { date: door.date } : {})}
				{...(door.focus ? { focus: door.focus } : {})}
				box={doorBox}
				boxTapRef={doorBoxTap}
				onOpenDocument={openDocument}
				onClose={closeDoor}
			/>
		</div>
	);
	const inBar = form === "bar";
	const mid = stage === "mid";
	const half = stage === "half";
	const big = half || stage === "full";
	const expandedStage = half ? "half" : "full";
	const overSheet = sheet && !big && !pageUp;
	const phoneHead = { inReader: readerBar, readerWants: readerWants || readerControlsVisible, live, stage: phoneStage };
	const hidden = overSheet || stoodDown || (big && keyboard?.cramped) || (asPhone && !phoneHeadShown(phoneHead));
	const keyHidden = overSheet || stoodDown || (asPhone && !phoneKeyShown(phoneHead));
	const hasCluster = !mid && !big;
	const headSize = inBar ? COMPACT_HEAD_PX : mid ? CIRCLE_AVATAR_PX : PHONE_TOUCH_PX;
	const rowTop = asPhone ? PHONE_KEY_TOP_PX : 10;
	const headTop = inBar ? BAR_HEAD_TOP_PX : mid ? 12 : rowTop;
	const headWidth = big ? "var(--call-portrait-width)" : headSize;
	const headHeight = big ? "var(--call-portrait-height)" : headSize;
	const figureStyle = mid ? FIGURE_CIRCLE : inBar ? FIGURE_COMPACT : FIGURE_SMALL;
	const shownCount = badgeCount(count);
	const canExpand = form !== null && canExpandWideCall(live, wide, form);
	const canShrink = live && (asPhone ? phoneStage !== "small" : stage === "full");

	const pill = (
		<div
			data-lumen="name"
			className={cn(
				SOFT_SURFACE,
				"relative flex min-w-0 items-center px-2.5 py-1 text-center",
				inBar
					? "absolute left-full top-1/2 ml-1.5 max-w-36 -translate-y-1/2 flex-row gap-1"
					: "max-w-[min(56vw,14rem)] flex-col",
				big && "mt-[clamp(-0.25rem,calc(0.5rem_-_var(--call-portrait-width)*0.05),0.25rem)]",
				!big && !inBar && "-mt-2",
			)}
		>
			<span className={cn("max-w-full shrink-0 truncate text-[11px] font-semibold leading-3 text-foreground", inBar && "max-w-20")}>{companionName}</span>
			{line.kind !== "none" && inBar && (
				<span aria-hidden className="text-[10px] leading-3 text-muted-foreground">·</span>
			)}
			{line.kind !== "none" && (
				<span role="status" className="min-w-0 max-w-full truncate text-[10px] leading-3 text-muted-foreground">
					{line.kind === "filed" ? t("shell.companion.filedTo", { place: line.place }) : t("shell.companion.inCallStatus")}
				</span>
			)}
		</div>
	);

	const sizeKey = (expanded: boolean) => (
		<Button
			type="button"
			variant="ghost"
			size="float"
			aria-label={t(expanded ? "shell.door.shrink" : "shell.door.expand")}
			title={t(expanded ? "shell.door.shrink" : "shell.door.expand")}
			onClick={() => {
				if (asPhone) setPhoneStage(shrinkPhone);
				else if (!expanded && wide === "small") tap();
				else setFull(!expanded);
			}}
			data-lumen={expanded ? "shrink" : "expand"}
			className={cn(CALL_SURFACE, CALL_BUTTON)}
		>
			{expanded ? <IconShrink size={16} /> : <IconExpand size={16} />}
		</Button>
	);

	if (!shown && !live) return doorChat;

	const callControls = (
		<div
			className={cn(
				"flex items-center",
				inBar ? "gap-0.5 min-[900px]:gap-1" : cn("fixed gap-1", OVERLAY_Z.floatingTop),
				keyHidden && "invisible",
			)}
			style={inBar ? undefined : { top: `calc(${SAFE_TOP} + ${rowTop}px)`, right: `calc(${SAFE_RIGHT} + ${PHONE_KEY_EDGE_PX}px)` }}
		>
			{inBar && canExpand && sizeKey(false)}
			<div data-lumen="capsule" className={cn(CALL_SURFACE, "flex", live && !inBar && "flex-col")}>
				{live ? (
					<>
						<Button type="button" variant="ghost" size="float" aria-label={t("shell.companion.hangUp")} title={t("shell.companion.hangUp")} onClick={endCall} data-lumen="end" className={cn(CALL_BUTTON, "text-destructive")}>
							<span aria-hidden className="rotate-[135deg]"><IconPhone size={18} /></span>
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="float"
							aria-pressed={muted}
							aria-label={muted ? t("shell.companion.unmute") : t("shell.companion.mute")}
							title={muted ? t("shell.companion.unmute") : t("shell.companion.mute")}
							onClick={() => setMuted((m) => !m)}
							data-lumen="mic"
							className={cn(CALL_BUTTON, MIC_STROKE)}
						>
							{muted ? <IconMicOff size={18} /> : <IconMic size={18} />}
						</Button>
					</>
				) : (
					<Button
						type="button"
						variant="ghost"
						size="float"
						aria-label={t("shell.companion.call", { name: companionName })}
						title={t("shell.companion.call", { name: companionName })}
						aria-disabled={speaks ? undefined : true}
						onClick={startCall}
						data-lumen="call"
						className={cn(CALL_BUTTON, !speaks && "opacity-50")}
					>
						<IconPhone size={18} />
					</Button>
				)}
			</div>
		</div>
	);

	// A fullscreen dialog owns its focus scope (docs/pitfall/746).
	return (
		<div
			className="contents [body:has([data-slot=dialog-full-screen-content][data-state=open])_&]:invisible"
			style={big ? expandedHeadLayout(expandedStage, asPhone, keyboard?.covered) as CSSProperties : undefined}
		>
			{doorChat}
			{live && big && (
				<LumenCallScreen destination={destination} stage={expandedStage} phone={asPhone} grip={grip} placeholder={t("shell.door.placeholder", { name: companionName })} />
			)}

			{/* Keep one avatar mounted as it moves between the row, circle and portrait. */}
			<div
				className={cn(
					"pointer-events-none left-1/2 flex -translate-x-1/2 flex-col items-center motion-safe:transition-[top] motion-safe:duration-300",
					big ? "absolute" : "fixed",
					hidden && "invisible",
					OVERLAY_Z.floatingTop,
				)}
				style={{ ...figureStyle, top: big ? "var(--call-portrait-top)" : `calc(${SAFE_TOP} + ${headTop}px)` }}
			>
				<div className="relative">
					<div
						className={cn(
							"relative motion-safe:transition-[width,height] motion-safe:duration-300",
							mid && "rounded-full bg-[radial-gradient(circle,var(--popover)_28%,transparent_72%)] shadow-[0_8px_32px_rgb(37_41_34/0.06)]",
						)}
						style={{ width: headWidth, height: headHeight }}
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
							tabIndex={stage === "full" ? -1 : undefined}
							portrait={big}
							className={cn(
								"h-full w-full touch-none select-none outline-hidden [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring data-[modality=pointer]:focus-visible:outline-none",
								stage !== "full" && "pointer-events-auto",
								hasCluster && "rounded-full motion-safe:transition-transform motion-safe:duration-150 can-hover:hover:scale-[1.06]",
							)}
						/>
					</div>
					{shownCount !== null && hasCluster && (
						<Button
							type="button"
							variant="link"
							size="icon-touch"
							aria-label={caseLabel(count)}
							aria-haspopup="dialog"
							onClick={openDoor}
							className={cn(
								"pointer-events-auto absolute top-1/2 -translate-y-1/2 rounded-full",
								inBar ? "right-[calc(100%-2px)]" : "right-[calc(100%-3px)]",
							)}
						>
							<span className="relative block" style={{ width: inBar ? COMPACT_HEAD_PX : AVATAR_PX, height: inBar ? COMPACT_HEAD_PX : AVATAR_PX }}>
								<CompanionCase />
								<span className="pointer-events-none absolute -top-0.5 -left-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-line px-0.5 text-[10px] leading-none font-semibold text-primary-foreground">
									{shownCount}
								</span>
							</span>
						</Button>
					)}
					{inBar && pill}
				</div>
				{!inBar && pill}
				{asPhone && live && mid && <Grip handlers={grip} label={t("shell.companion.grip")} />}
				{!big && call.card && (
					<div className="pointer-events-auto mt-2"><CallResultCard card={call.card} onClose={call.dismissCard} /></div>
				)}
				{!big && errorLine && (
					<div className="mt-2"><ErrorLine line={errorLine} /></div>
				)}
			</div>

			{(canShrink || (canExpand && !inBar)) && (
				<div
					className={cn("fixed", keyHidden && "invisible", OVERLAY_Z.floatingTop)}
					style={{ top: `calc(${SAFE_TOP} + ${rowTop}px)`, left: `calc(${SAFE_LEFT} + ${big ? PHONE_KEY_EDGE_PX : 62}px)` }}
				>
					{sizeKey(canShrink)}
				</div>
			)}

			{inBar ? readerCallTarget && createPortal(callControls, readerCallTarget) : callControls}
		</div>
	);
}
