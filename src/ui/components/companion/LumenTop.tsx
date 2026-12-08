// Lumen at the top centre of every screen (2026-12 redesign, replacing the
// draggable corner): a small head and a name pill under it, the box's red case
// and its count beside him, and the call key at the top right.
//
// Rendering and event binding only. What a tap, Escape and the pill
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
// outside the reader bar; inside it they stand side by side with the expand
// key as plain icons. The pill under his head carries his name only. The
// reader bar draws his head alone, with neither the pill nor the box's case.
//
// The call key grows the head in place into a haloed circle on the phone and
// on the wide shell's sheet; in the reader bar it grows him by a quarter in a
// small halo that stays off the book's text. The phone capsule's third key toggles the circle
// with a half-screen card, with Lumen large and the name pill at the top. A
// swipe up on the card collapses it. Hang-up shrinks him back to the idle
// head. The page under him stays as it was; a tap on Lumen opens the call's
// conversation (with the box's cards) under him, or delivers them to a
// conversation already open, and what is open stays open after hang-up.
// On iPad and desktop, Escape steps from full screen to the conversation.
//
// On Today he leaves the top row and peeks out from behind the cover of the
// book being read, with a bubble saying where the reader left off
// (HomeLumen.tsx, home-lumen.ts); a call or his conversation puts him back at
// the top, and the two hand over in one crossfade.
//
// The call is built here and held for the life of the shell (use-voice-call.ts),
// so it outlives every screen it is carried across.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useT } from "../../../i18n";
import { voiceStartFeedback, voiceStopFeedback } from "../../../platform/app/haptics";
import { hasNativeSpeech } from "../../../platform/app/platform";
import { subscribeVoiceCapability } from "../../../platform/app/voice-capability";
import { IconClose, IconCollapseDiagonal, IconExpand, IconExpandDiagonal, IconMic, IconMicOff, IconPhone, IconShrink } from "../base/icons";
import { BAR_CONTROL, BAR_GROUP, BAR_GROUP_TOUCH, BAR_ICON } from "../base/chrome";
import { SHEET_INSET } from "../base/shell-sheet";
import { COLUMN_CENTRE, sidebarEdge } from "../base/sidebar-edge";
import { useCompanionName } from "../base/use-companion-name";
import { useShellKeyboard } from "../common/useKeyboardInset";
import { useViewportSize } from "../common/useViewportSize";
import { cn } from "../lib/utils";
import { orbErrorLine } from "../orb/orb";
import { Button } from "../ui/button";
import { OVERLAY_Z, useBottomSheetOpen } from "../ui/overlay";
import { CallResultCards } from "./CallResultCard";
import { Companion, CompanionCase } from "./Companion";
import { DoorChat, type DoorBox } from "./DoorChat";
import { ErrorLine } from "./ErrorLine";
import { HomeLumen } from "./HomeLumen";
import { homeBubble, lumenAtHome, useHomeRecap, type HomeLumenSlots, type HomeRecapTarget } from "./home-lumen";
import { LumenCallScreen } from "./LumenCallScreen";
import { badgeCount, caseLabel } from "./box-cards";
import { doorFocusKey } from "./box-jump";
import {
	BAR_HALO_RING_PX,
	CALL_CIRCLE_MOTION,
	COMPACT_ART_INSET_PX,
	PHONE_ART_INSET_PX,
	PHONE_CARD_HANDLE_INSET_PX,
	PHONE_CARD_RADIUS_PX,
	WIDE_KEY_TOP_PX,
	barCallLayout,
	callCircleStage,
	phoneCallLayout,
	wideCallLayout,
	wideCircleLayout,
} from "./call-screen-layout";
import { voiceOffLine } from "./door-voice";
import type { IntakeOpenDocument } from "./intake-view";
import {
	AVATAR_PX,
	BAR_HEAD_TOP_PX,
	COMPACT_HEAD_PX,
	FREE_ROOM_PX,
	callCircleTap,
	canExpandWideCall,
	escapeStep,
	keepsFreeRoom,
	modalityAfter,
	wideForm,
	wideStage,
	wideTap,
	wideUsesCallCircle,
	type Modality,
	type ReaderChatPage,
	type WideStage,
} from "./lumen-stage";
import {
	PHONE_KEY_EDGE_PX,
	PHONE_KEY_TOP_PX,
	PHONE_TOUCH_PX,
	phoneHeadShown,
	phoneLumen,
	useReaderWantsLumen,
} from "./phone-row";
import { useBoxItems, type BoxItems } from "./use-box-items";
import { useCardSwipe } from "./use-card-swipe";
import type { ChatBoxTap } from "./use-chat-box";
import { callConversationDestination, voiceDestination, type BookCallDestination, type ReaderVoiceConversation } from "./voice-destination";
import { useVoiceCall, voiceCallHandle } from "./use-voice-call";
import { useLumenBox } from "./use-lumen-box";

const SAFE_TOP = "env(safe-area-inset-top)";
const SAFE_LEFT = "env(safe-area-inset-left)";
const SAFE_RIGHT = "env(safe-area-inset-right)";
const VOICE_NOTE_MS = 4000;
const SOFT_SURFACE = "rounded-full bg-popover shadow-[0_3px_16px_rgb(0_0_0/0.08)]";
// The call keys are the bar's controls (base/chrome.ts), with the inset focus
// ring a key filling its capsule needs.
const CALL_BUTTON = `${BAR_CONTROL} focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-ring`;
const MIC_STROKE = "[&_rect]:fill-none [&_rect]:stroke-current [&_rect]:stroke-[1.4]";

const FIGURE_SMALL = { "--companion-figure-inset": `-${PHONE_ART_INSET_PX}px` } as CSSProperties;
const FIGURE_COMPACT = { "--companion-figure-inset": `-${COMPACT_ART_INSET_PX}px` } as CSSProperties;
// Leaving the top for the hero and coming back: the same pace as HomeLumen's fade.
const TOP_FADE = "motion-safe:transition-[opacity,visibility] motion-safe:duration-300";
const TOP_AWAY = "invisible opacity-0";

export function LumenTop({
	shell,
	shown,
	inReader = false,
	stoodDown = false,
	openBookId = null,
	callBook = null,
	readerChatPage,
	readerVoiceConversation,
	readerControlsVisible = false,
	readerCallTarget,
	onReaderChatTap,
	onOpenDocument,
	onDoorOpenChange,
	onPhoneChatChange,
	renderInSettings,
	homeSlots = null,
	homeBookId = null,
	onOpenRecap,
}: {
	shell: "phone" | "desktop";
	/** The logo's switch, per device (corner-pref.ts). Hidden draws nothing but a call already up. */
	shown: boolean;
	inReader?: boolean;
	/** A screen that wants Lumen out of the way while it is up (the phone's PDF lesson, docs/74). */
	stoodDown?: boolean;
	openBookId?: string | null;
	/**
	 * The book open in the reader or lesson, still set while Settings covers it:
	 * its title and outline bias the call's recognition (soul/voice/live/door-call.ts).
	 */
	callBook?: { id: string | null; title: string | null } | null;
	/** The kind of reader conversation on screen. */
	readerChatPage?: ReaderChatPage;
	readerVoiceConversation?: ReaderVoiceConversation;
	readerControlsVisible?: boolean;
	/** The right side of the reader bar, before Book AI and More. */
	readerCallTarget?: HTMLDivElement | null;
	onReaderChatTap?: ChatBoxTap;
	onOpenDocument?: (doc: IntakeOpenDocument) => void | Promise<void>;
	onDoorOpenChange?: (open: boolean) => void;
	onPhoneChatChange?: (dismiss: (() => void) | null) => void;
	/** Render the controls as descendants of the Settings dialog's focus scope. */
	renderInSettings?: (content: ReactNode, shown: boolean, chatOpen: boolean) => ReactNode;
	/** Today's hero, while it is on screen: he stands there instead of at the top (home-lumen.ts). */
	homeSlots?: HomeLumenSlots | null;
	homeBookId?: string | null;
	/** The bubble's tap: the book at the page, with the recap's conversation if there is one. */
	onOpenRecap?: (target: HomeRecapTarget) => void;
}) {
	const t = useT();
	const companionName = useCompanionName();
	const asPhone = shell === "phone";
	const sheet = useBottomSheetOpen();
	const keyboard = useShellKeyboard();

	const box = useBoxItems();
	const recapBookId = homeSlots && onOpenRecap ? homeBookId : null;
	const recap = useHomeRecap(recapBookId);
	const count = box.items.length;
	const { door, doorBoxTap, closeDoor, openDoor, tap: tapBox, followIntake } = useLumenBox({
		box,
		bookId: openBookId,
		inReader: inReader && openBookId !== null,
		readerChatOpen: readerChatPage !== undefined,
		onReaderChatTap,
	});
	const demoReaderVoice = import.meta.env.VITE_DEMO === "1";
	const destination = useMemo(() => voiceDestination(demoReaderVoice ? openBookId : null, door, readerVoiceConversation),
		[demoReaderVoice, openBookId, door, readerVoiceConversation]);
	const call = useVoiceCall({
		inReader,
		destination: () => destination,
		openBookId: callBook?.id ?? null,
		bookTitle: callBook?.title ?? null,
	});
	const live = call.phase !== "idle";
	const speaks = useSyncExternalStore(subscribeVoiceCapability, hasNativeSpeech);
	const handle = voiceCallHandle(call);
	const [voiceNote, setVoiceNote] = useState<string | null>(null);
	const errorLine = voiceNote ?? (speaks ? orbErrorLine(handle.error) : null);

	const callDestination = callConversationDestination(destination, call.startedOn);
	// The phone's book call can open its transcript over the reader. Door calls open DoorChat.
	const [callChat, setCallChat] = useState<BookCallDestination | null>(null);
	const phoneBoxTap = useRef<ChatBoxTap | null>(null);
	const pendingPhoneBox = useRef<BoxItems | null>(null);
	const [full, setFull] = useState(false);
	const [muted, setMuted] = useState(false);
	// The phone call's half-screen card, from the capsule's third key.
	const [expanded, setExpanded] = useState(false);
	const swipe = useCardSwipe(() => setExpanded(false));
	const page = door === null ? readerChatPage : "door";
	const pageUp = page !== undefined;
	const existingPhoneChat = door !== null || readerVoiceConversation !== undefined;
	const phoneCallScreen = asPhone && door === null && callChat !== null;
	const closeCallChat = useCallback(() => setCallChat(null), []);
	const doorOpen = door !== null;
	const dismissConversation = doorOpen ? closeDoor : phoneCallScreen ? closeCallChat : null;
	useLayoutEffect(() => {
		if (!onDoorOpenChange || !doorOpen) return;
		onDoorOpenChange(true);
		return () => onDoorOpenChange(false);
	}, [doorOpen, onDoorOpenChange]);
	useLayoutEffect(() => {
		if (!onPhoneChatChange || !dismissConversation) return;
		onPhoneChatChange(dismissConversation);
		return () => onPhoneChatChange(null);
	}, [dismissConversation, onPhoneChatChange]);
	const wide: WideStage = wideStage(full, pageUp);
	const wideFull = !asPhone && wide === "full";
	const circleForm = asPhone || wideUsesCallCircle(inReader, wide);
	const circleLive = circleForm && live;
	const inSettings = !!renderInSettings;
	const atHome = lumenAtHome({ slots: homeSlots !== null && !inReader && !inSettings, live, doorOpen: door !== null, callChatOpen: phoneCallScreen });
	const readerBar = inReader && !inSettings && door === null;
	const form = asPhone ? null : wideForm(wide, readerBar);
	const readerWants = useReaderWantsLumen();
	const viewport = useViewportSize();
	const stage = callCircleStage(circleLive, asPhone && expanded);
	const phoneLayout = phoneCallLayout(stage, viewport);
	const circleLayout = asPhone ? phoneLayout : wideCircleLayout(circleLive);
	const barCall = barCallLayout(live);

	// A conversation the reader opens themselves takes the call's place.
	useLayoutEffect(() => {
		if (existingPhoneChat) setCallChat(null);
	}, [existingPhoneChat]);

	// The phone shell and its reader make room for Lumen's row (phone-row.ts);
	// his call circle and card stand over the screen without moving it. A
	// conversation over the screen brings its own corner key over the card; the
	// lessons are the screen's own conversation, so the screen's left key stands on it.
	const cardOverScreen = stage === "card" && !phoneCallScreen && door === null;
	useLayoutEffect(() => {
		if (!asPhone) return;
		phoneLumen.set({ atTop: shown || live, live, card: cardOverScreen });
	}, [asPhone, shown, live, cardOverScreen]);
	useEffect(() => {
		if (!asPhone) return;
		return () => phoneLumen.set({ atTop: false, live: false, card: false });
	}, [asPhone]);

	// A call that ends puts every size back.
	useEffect(() => {
		if (live) return;
		setFull(false);
		setMuted(false);
		setExpanded(false);
	}, [live]);

	useEffect(() => {
		if (!phoneCallScreen) pendingPhoneBox.current = null;
	}, [phoneCallScreen]);

	useEffect(() => {
		if (!voiceNote) return;
		const timer = window.setTimeout(() => setVoiceNote(null), VOICE_NOTE_MS);
		return () => window.clearTimeout(timer);
	}, [voiceNote]);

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
		const action = circleForm ? callCircleTap(live, inReader, pageUp || existingPhoneChat || phoneCallScreen) : wideTap(inReader, wide);
		if (phoneCallScreen) {
			if (!phoneBoxTap.current?.(box, true)) pendingPhoneBox.current = box;
		} else if (action === "open-call") {
			if (callDestination.place === "door") openDoor(callDestination.date, asPhone);
			else if (asPhone) {
				pendingPhoneBox.current = box;
				setCallChat(callDestination);
			} else tapBox();
		} else if (action !== "none") tapBox();
	};

	// Escape on the desktop: the whole screen back to the page, the door's page
	// closed. Captured ahead of the shell's own Escape (reader/escape.ts), which
	// takes the reader's page down, so one press is one step.
	const fullRef = useRef(full);
	fullRef.current = full;
	const doorRef = useRef(door);
	doorRef.current = door;
	useEffect(() => {
		if (asPhone && !inSettings) return;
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
	}, [asPhone, closeDoor, inSettings]);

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

	const doorBox = useMemo<DoorBox>(
		() => ({ items: box.items, titles: box.titles, onFollow: followIntake }),
		[box, followIntake],
	);
	const openDocument = useCallback(
		(doc: IntakeOpenDocument) => {
			closeDoor();
			void onOpenDocument?.(doc);
		},
		[onOpenDocument, closeDoor],
	);
	const callRoom = circleLive ? (keyboard?.cramped ? 0 : circleLayout.room - (asPhone ? 0 : FREE_ROOM_PX)) : undefined;
	const doorChat = door && (
		<DoorChat
			key={`${door.date}:${doorFocusKey(door.focus)}`}
			form={asPhone ? "sheet" : "page"}
			lumenRow={asPhone}
			besideSidebar={!asPhone && !inReader}
			callRoom={callRoom}
			callLive={asPhone && live}
			date={door.date}
			{...(door.focus ? { focus: door.focus } : {})}
			initialBox={door.initialBox}
			revealInitialBox={door.revealInitialBox}
			inSettings={inSettings}
			box={doorBox}
			boxTapRef={doorBoxTap}
			onOpenDocument={openDocument}
			onClose={closeDoor}
		/>
	);
	const inBar = form === "bar";
	const portraitLayout = wideFull ? wideCallLayout(keyboard?.covered) : undefined;
	const overSheet = sheet && !wideFull && !phoneCallScreen && !pageUp;
	const phoneHead = { inReader: readerBar, readerWants: readerWants || readerControlsVisible, live: live || phoneCallScreen };
	const hidden = overSheet || stoodDown || ((wideFull || circleLive) && keyboard?.cramped) || (asPhone && !phoneHeadShown(phoneHead));
	const keyHidden = overSheet || stoodDown || (asPhone && !phoneHeadShown(phoneHead));
	const headSize = inBar ? COMPACT_HEAD_PX : PHONE_TOUCH_PX;
	const rowTop = asPhone ? PHONE_KEY_TOP_PX : WIDE_KEY_TOP_PX;
	const headTop = inBar ? BAR_HEAD_TOP_PX : rowTop;
	const headWidth = wideFull ? "var(--call-portrait-width)" : headSize;
	const headHeight = wideFull ? "var(--call-portrait-height)" : headSize;
	const figureStyle = inBar ? FIGURE_COMPACT : FIGURE_SMALL;
	const shownCount = badgeCount(count);
	const canExpand = form !== null && canExpandWideCall(live, wide, form);
	const canShrink = live && wideFull;
	const rowKeyTop = `calc(${SAFE_TOP} + ${rowTop}px + ${SHEET_INSET})`;

	// Beside the sidebar he stands on the column's centre line, over the
	// screen or the conversation in it, not the window's (base/sidebar-edge.ts).
	const columnAxis = asPhone || wideFull ? undefined : { left: COLUMN_CENTRE };

	const pill = (
		<div
			data-lumen="name"
			className={cn(
				SOFT_SURFACE,
				"relative flex min-w-0 max-w-[min(56vw,14rem)] flex-col items-center px-2.5 py-1 text-center",
				wideFull && "mt-[clamp(-0.25rem,calc(0.5rem_-_var(--call-portrait-width)*0.05),0.25rem)]",
				!circleForm && !wideFull && "-mt-2",
				// Larger on the call circle, in Muse's proportion to it.
				circleLive && "px-3 py-1.5",
			)}
		>
			<span className={cn("max-w-full shrink-0 truncate text-[11px] font-semibold leading-3 text-foreground", circleLive && "text-[13px] leading-4")}>{companionName}</span>
		</div>
	);

	// A key standing alone is a capsule of one, the phone's at its touch size
	// at every pointer; in the reader bar the keys join the bar's capsule.
	const keyGroup = asPhone ? BAR_GROUP_TOUCH : BAR_GROUP;
	const keySize = inBar ? "icon" : asPhone ? "icon-touch" : "icon";
	const sizeKeyButton = (expanded: boolean) => (
		<Button
			type="button"
			variant="ghost"
			size={keySize}
			aria-label={t(expanded ? "shell.door.shrink" : "shell.door.expand")}
			title={t(expanded ? "shell.door.shrink" : "shell.door.expand")}
			onClick={() => {
				if (!expanded && wide === "small") tap();
				else setFull(!expanded);
			}}
			data-lumen={expanded ? "shrink" : "expand"}
			className={CALL_BUTTON}
		>
			{expanded ? <IconShrink size={16} /> : <IconExpand size={16} />}
		</Button>
	);
	const sizeKey = (expanded: boolean, inCapsule = false) =>
		inCapsule ? sizeKeyButton(expanded) : <span className={keyGroup}>{sizeKeyButton(expanded)}</span>;

	const closeKey = !wideFull && dismissConversation && (
		<div
			className={cn("fixed", OVERLAY_Z.floatingTop)}
			style={{
				top: rowKeyTop,
				left: `calc(${asPhone ? SAFE_LEFT : sidebarEdge(SAFE_LEFT)} + ${PHONE_KEY_EDGE_PX}px)`,
			}}
		>
			<span className={keyGroup}>
				<Button
					type="button"
					variant="ghost"
					size={keySize}
					aria-label={t("shell.door.close")}
					title={t("shell.door.close")}
					onClick={dismissConversation}
					data-lumen="close"
					className={CALL_BUTTON}
				>
					<IconClose size={BAR_ICON} />
				</Button>
			</span>
		</div>
	);

	const phoneChat = phoneCallScreen && (
		<LumenCallScreen
			destination={callChat}
			phone
			live={live}
			topRoom={callRoom}
			placeholder={t("shell.door.placeholder", { name: companionName })}
			boxTapRef={phoneBoxTap}
			pendingBox={pendingPhoneBox}
			onClose={closeCallChat}
		/>
	);
	if (!shown && !live) {
		const conversation = dismissConversation && <>{doorChat}{phoneChat}{closeKey}</>;
		return renderInSettings ? renderInSettings(conversation, false, !!dismissConversation) : conversation;
	}

	const callControls = (
		<div
			className={cn(
				"flex items-center",
				!inBar && cn("fixed gap-1", OVERLAY_Z.floatingTop),
				keyHidden && "invisible",
			)}
			style={inBar ? undefined : { top: rowKeyTop, right: `calc(${SAFE_RIGHT} + ${PHONE_KEY_EDGE_PX}px + ${SHEET_INSET})` }}
		>
			<div data-lumen="capsule" className={cn(inBar ? "flex items-center gap-0.5" : keyGroup, live && !inBar && "flex-col")}>
				{inBar && canExpand && sizeKey(false, true)}
				{live ? (
					<>
						<Button type="button" variant="ghost" size={keySize} aria-label={t("shell.companion.hangUp")} title={t("shell.companion.hangUp")} onClick={endCall} data-lumen="end" className={cn(CALL_BUTTON, "text-destructive")}>
							<span aria-hidden className="rotate-[135deg]"><IconPhone size={18} /></span>
						</Button>
						<Button
							type="button"
							variant="ghost"
							size={keySize}
							aria-pressed={muted}
							aria-label={muted ? t("shell.companion.unmute") : t("shell.companion.mute")}
							title={muted ? t("shell.companion.unmute") : t("shell.companion.mute")}
							onClick={() => setMuted((m) => !m)}
							data-lumen="mic"
							className={cn(CALL_BUTTON, MIC_STROKE)}
						>
							{muted ? <IconMicOff size={18} /> : <IconMic size={18} />}
						</Button>
						{canExpand && doorOpen && sizeKey(false, true)}
						{asPhone && (
							<Button
								type="button"
								variant="ghost"
								size={keySize}
								aria-label={t(expanded ? "shell.door.shrink" : "shell.door.expand")}
								title={t(expanded ? "shell.door.shrink" : "shell.door.expand")}
								onClick={() => setExpanded((now) => !now)}
								data-lumen={expanded ? "collapse" : "expand"}
								className={CALL_BUTTON}
							>
								{expanded ? <IconCollapseDiagonal size={18} /> : <IconExpandDiagonal size={18} />}
							</Button>
						)}
					</>
				) : (
					<Button
						type="button"
						variant="ghost"
						size={keySize}
						aria-label={t("shell.companion.call", { name: companionName })}
						title={t("shell.companion.call", { name: companionName })}
						aria-disabled={speaks ? undefined : true}
						// Drawn at full ink even without a voice: it still answers a
						// press (the line saying why there is no call), and a key at
						// half opacity alone on a page read as an empty capsule.
						onClick={startCall}
						data-lumen="call"
						className={CALL_BUTTON}
					>
						<IconPhone size={18} />
					</Button>
				)}
			</div>
		</div>
	);

	const avatar = (
		<Companion
			handle={handle}
			attention={call.attention}
			work={call.work}
			narrating={call.narrating}
			still={(inReader && !live) || atHome}
			label={live ? t("shell.companion.inCall", { name: companionName }) : t("shell.companion.tapToChat", { name: companionName })}
			aria-haspopup={asPhone && live ? undefined : "dialog"}
			aria-expanded={asPhone ? (live || pageUp || phoneCallScreen) : pageUp}
			onActivate={tap}
			data-lumen="head"
			data-modality={modality}
			tabIndex={wideFull ? -1 : undefined}
			portrait={wideFull}
			className={cn(
				"h-full w-full touch-none select-none outline-hidden [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring data-[modality=pointer]:focus-visible:outline-none",
				!wideFull && "pointer-events-auto",
				!wideFull && !circleLive && "rounded-full motion-safe:transition-transform motion-safe:duration-150 can-hover:hover:scale-[1.06]",
			)}
		/>
	);
	const caseButton = shownCount !== null && (
		<Button
			type="button"
			variant="link"
			size="icon-touch"
			aria-label={caseLabel(count)}
			aria-haspopup="dialog"
			onClick={tap}
			className={cn(
				"pointer-events-auto absolute top-1/2 right-[calc(100%-3px)] -translate-y-1/2 rounded-full",
			)}
		>
			<span className="relative block" style={{ width: AVATAR_PX, height: AVATAR_PX }}>
				<CompanionCase />
				<span className="pointer-events-none absolute -top-0.5 -left-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent-line px-0.5 text-[9px] leading-none font-semibold text-primary-foreground">
					{shownCount}
				</span>
			</span>
		</Button>
	);
	// He in the hero, a second body for the second place: one of the two is
	// always faded out and still (its loop stopped), so he is never drawn twice.
	const bubble = homeBubble(recapBookId, recap.page, recap.recap);
	const bubbleTap = () => {
		if (bubble && onOpenRecap) onOpenRecap(bubble);
	};
	// His head goes where the bubble does when it names a conversation, and to
	// his own conversation otherwise.
	const headOpensRecap = bubble?.threadId != null;
	const headTap = headOpensRecap ? bubbleTap : tap;
	const homeLumen = (slots: HomeLumenSlots) => (
		<HomeLumen
			slots={slots}
			shown={atHome}
			phone={asPhone}
			line={bubble?.line ?? null}
			onTap={bubbleTap}
			avatar={
				<Companion
					handle={handle}
					attention={call.attention}
					work={call.work}
					narrating={call.narrating}
					still={!atHome}
					label={headOpensRecap ? `${companionName} · ${bubble.line}` : t("shell.companion.tapToChat", { name: companionName })}
					aria-haspopup={headOpensRecap ? undefined : "dialog"}
					aria-expanded={headOpensRecap ? undefined : false}
					onActivate={headTap}
					data-lumen="home-head"
					data-modality={modality}
					tabIndex={atHome ? undefined : -1}
					className="h-full w-full touch-none select-none outline-hidden [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring data-[modality=pointer]:focus-visible:outline-none"
				/>
			}
		/>
	);
	const notices = <>
		{call.cards.length > 0 && <div className="pointer-events-auto mt-2"><CallResultCards cards={call.cards} onClose={call.dismissCard} /></div>}
		{errorLine && <div className="mt-2"><ErrorLine line={errorLine} /></div>}
	</>;
	const { circle, circleTop, scale, dy, pillTop, room } = circleLayout;
	const { cardBottom } = phoneLayout;
	const card = stage === "card";
	const cardHeight = `calc(${SAFE_TOP} + ${cardBottom}px)`;
	const callCircle = (
		<div
			data-lumen-circle={stage === "idle" ? "idle" : "call"}
			data-lumen-stage={stage}
			// Centred over the column beside the sidebar: carried when it moves (base/shell-motion.ts).
			data-shell-flip={asPhone ? undefined : ""}
			data-flip-anchor="center"
			// The card sits a layer under the keys, so the screen's corner key can stand on it.
			className={cn("pointer-events-none fixed", asPhone && "inset-x-0", hidden && "invisible", card ? OVERLAY_Z.floating : OVERLAY_Z.floatingTop)}
			style={asPhone ? { ...FIGURE_SMALL, top: SAFE_TOP } : {
				...FIGURE_SMALL,
				top: `calc(${SAFE_TOP} + ${SHEET_INSET})`,
				left: sidebarEdge(SAFE_LEFT),
				right: `calc(${SAFE_RIGHT} + ${SHEET_INSET})`,
			}}
			onPointerDown={asPhone ? swipe.down : undefined}
			onPointerUp={card ? swipe.up : undefined}
			onPointerCancel={asPhone ? swipe.cancel : undefined}
			onClickCapture={asPhone ? swipe.click : undefined}
		>
			{/* The halo grows from the idle head's own box, and opens into the card. */}
			<div
				aria-hidden
				onClick={card || (!asPhone && circleLive) ? tap : undefined}
				className={cn(
					"absolute left-1/2 origin-top bg-card motion-safe:transition-[opacity,translate,scale,top,width,height,border-radius,box-shadow]",
					card
						? "pointer-events-auto touch-none bg-[radial-gradient(ellipse_70%_62%_at_50%_58%,oklch(from_var(--color-primary)_l_c_h_/_0.13),transparent_72%)] shadow-[0_0_0_0_transparent,0_14px_36px_-14px_rgb(0_0_0/0.16)]"
						: "bg-[radial-gradient(circle,var(--color-card)_42%,oklch(from_var(--color-primary)_l_c_h_/_0.10))] shadow-[0_0_0_5px_oklch(from_var(--color-card)_l_c_h_/_0.55),0_6px_28px_rgb(0_0_0/0.12)]",
					CALL_CIRCLE_MOTION,
					!asPhone && circleLive && "pointer-events-auto",
					stage === "idle" && "opacity-0",
				)}
				style={card ? {
					top: `calc(-1 * ${SAFE_TOP})`,
					width: "100%",
					height: cardHeight,
					borderRadius: `0 0 ${PHONE_CARD_RADIUS_PX}px ${PHONE_CARD_RADIUS_PX}px`,
					translate: "-50% 0",
					scale: "1",
				} : {
					top: circleTop,
					width: circle,
					height: circle,
					borderRadius: circle / 2,
					translate: circleLive ? "-50% 0" : `-50% ${rowTop - circleTop}px`,
					// A string: React would put "px" after a bare number (docs/pitfall 788).
					scale: circleLive ? "1" : `${PHONE_TOUCH_PX / circle}`,
				}}
			/>
			{/* He grows and shrinks inside the halo's edge, for the eye and for taps. */}
			<div
				className={cn(
					"absolute inset-x-0 overflow-clip",
					CALL_CIRCLE_MOTION,
					asPhone ? TOP_FADE : "motion-safe:transition-[height,opacity,visibility]",
					atHome && TOP_AWAY,
				)}
				style={{
					top: `calc(-1 * ${SAFE_TOP})`,
					// Level with the halo's lower edge, so he grows and shrinks inside it.
					height: `calc(${SAFE_TOP} + ${card ? cardBottom : circleLive ? circleTop + circle : room}px)`,
					borderRadius: `0 0 ${PHONE_CARD_RADIUS_PX}px ${PHONE_CARD_RADIUS_PX}px`,
				}}
			>
				<div
					className={cn("absolute left-[calc(50%-22px)] size-11 origin-top motion-safe:transition-transform", CALL_CIRCLE_MOTION)}
					style={{ top: `calc(${SAFE_TOP} + ${rowTop}px)`, transform: `translateY(${dy}px) scale(${scale})` }}
				>
					{avatar}
				</div>
			</div>
			{/* The handle says the card goes back up. */}
			{asPhone && <div
				aria-hidden
				className={cn(
					"absolute left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-foreground/30",
					// It comes in once the card is out, and goes before it folds.
					card
						? "motion-safe:[transition:top_360ms_cubic-bezier(.28,.72,.28,1.03),opacity_160ms_ease-out_220ms]"
						: "opacity-0 motion-safe:[transition:top_360ms_cubic-bezier(.28,.72,.28,1.03),opacity_100ms_ease-out]",
				)}
				style={{ top: (card ? cardBottom : circleTop + circle) - PHONE_CARD_HANDLE_INSET_PX }}
			/>}
			{stage === "idle" && !atHome && (
				<div className="absolute left-[calc(50%-22px)] size-11" style={{ top: rowTop }}>{caseButton}</div>
			)}
			<div
				className={cn("absolute inset-x-0 flex flex-col items-center motion-safe:transition-[top]", CALL_CIRCLE_MOTION)}
				style={{ top: pillTop }}
			>
				<div className={cn(TOP_FADE, atHome && TOP_AWAY)}>{pill}</div>
				{!card && notices}
			</div>
			{card && (
				<div className="absolute inset-x-0 flex flex-col items-center" style={{ top: cardBottom + 4 }}>
					{notices}
				</div>
			)}
		</div>
	);

	// A fullscreen dialog owns its focus scope (docs/pitfall/746).
	const content = (
		<div
			className="contents [body:has([data-slot=dialog-full-screen-content][data-state=open]:not([data-lumen-settings]))_&]:invisible"
			style={portraitLayout as CSSProperties | undefined}
		>
			{doorChat}
			{phoneChat}
			{live && wideFull && <LumenCallScreen destination={callDestination} phone={false} />}

			{circleForm ? callCircle : (
				<div
					data-shell-flip={columnAxis ? "" : undefined}
					data-flip-anchor="center"
					className={cn(
						"pointer-events-none left-1/2 flex -translate-x-1/2 flex-col items-center motion-safe:transition-[top] motion-safe:duration-300",
						wideFull ? "absolute" : "fixed",
						hidden && "invisible",
						OVERLAY_Z.floatingTop,
					)}
					style={{ ...figureStyle, top: wideFull ? "var(--call-portrait-top)" : `calc(${SAFE_TOP} + ${headTop}px + ${SHEET_INSET})`, ...columnAxis }}
				>
					{/* On Today he is in the hero instead (HomeLumen.tsx); the notices stay. */}
					<div className={cn("flex flex-col items-center", TOP_FADE, atHome && TOP_AWAY)}>
						<div className="relative">
							<div className="relative motion-safe:transition-[width,height] motion-safe:duration-300" style={{ width: headWidth, height: headHeight }}>
								{/* In the bar a call grows him a quarter in a small halo, over the bar and off the text. */}
								{inBar && <div
									aria-hidden
									className={cn(
										"absolute left-1/2 rounded-full bg-[radial-gradient(circle,var(--color-card)_42%,oklch(from_var(--color-primary)_l_c_h_/_0.10))] motion-safe:transition-[opacity,scale]",
										CALL_CIRCLE_MOTION,
										!live && "opacity-0",
									)}
									style={{
										top: barCall.haloTop,
										width: barCall.halo,
										height: barCall.halo,
										marginLeft: -barCall.halo / 2,
										boxShadow: `0 0 0 ${BAR_HALO_RING_PX}px oklch(from var(--color-card) l c h / 0.55), 0 1px 6px rgb(0 0 0 / 0.10)`,
										// A string: React would put "px" after a bare number (docs/pitfall 788).
										scale: `${barCall.haloScale}`,
									}}
								/>}
								<div
									className={cn("relative h-full w-full", inBar && cn("motion-safe:transition-[scale]", CALL_CIRCLE_MOTION))}
									style={inBar ? { scale: `${barCall.scale}` } : undefined}
								>
									{avatar}
								</div>
							</div>
							{/* The reader's bar draws his head alone: no case, no name. */}
							{!wideFull && !inBar && caseButton}
						</div>
						{!inBar && pill}
					</div>
					{!wideFull && notices}
				</div>
			)}
			{closeKey}
			{homeSlots && homeLumen(homeSlots)}

			{(canShrink || (canExpand && !inBar && !doorOpen)) && (
				<div
					data-shell-flip={wideFull ? undefined : ""}
					className={cn("fixed", keyHidden && "invisible", OVERLAY_Z.floatingTop)}
					style={{ top: `calc(${SAFE_TOP} + ${rowTop}px + ${SHEET_INSET})`, left: wideFull ? `calc(${SAFE_LEFT} + ${PHONE_KEY_EDGE_PX}px)` : `calc(${sidebarEdge(`calc(${SAFE_LEFT} + 50px)`)} + ${PHONE_KEY_EDGE_PX}px)` }}
				>
					{sizeKey(canShrink)}
				</div>
			)}

			{inBar ? readerCallTarget && createPortal(callControls, readerCallTarget) : callControls}
		</div>
	);
	return renderInSettings ? renderInSettings(content, !hidden, door !== null || phoneCallScreen) : content;
}
