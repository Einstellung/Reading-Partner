// The phone's conversation and the wide full-screen captions. LumenTop draws
// the portrait and keys. The rows and box cards belong to the call's thread.

import { useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MutableRefObject } from "react";
import { useT } from "../../../i18n";
import type { CallThread } from "../../../soul/voice/live/call-transcript";
import { IconMic, IconMicOff, IconSend } from "../base/icons";
import { MessageList } from "../chat/MessageList";
import type { CardActionHandler } from "../chat/chatParts";
import { transcriptLines } from "../chat/transcript-reveal";
import type { ThreadMessage } from "../chat/types";
import { useVoiceRows } from "../chat/voice-rows";
import { useKeyboardRoom } from "../common/useKeyboardInset";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { OVERLAY_Z, OverlaySurface } from "../ui/overlay";
import { CallTranscript } from "./CallTranscript";
import { PHONE_PORTRAIT_MOTION } from "./call-screen-layout";
import type { IntakeOpenDocument } from "./intake-view";
import { phoneCircleRows, type PhoneStage } from "./lumen-stage";
import type { BoxItems } from "./use-box-items";
import { useReaderChatBox, type ReaderBoxBinding } from "./use-chat-box";
import { useDoorChat } from "./use-door-chat";
import { useVoiceBookThread } from "./use-voice-thread";
import { phoneVoiceThread, type CallDestination, type ReaderVoiceConversation } from "./voice-destination";

const GLOW = "bg-[radial-gradient(ellipse_58%_72%_at_50%_34%,rgb(96_140_255/0.14),transparent_82%)]";
const CALL_SURFACE = "absolute inset-0 flex flex-col overflow-hidden bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300";

interface PhoneCallProps extends ReaderBoxBinding {
	phone: true;
	stage: PhoneStage;
	followTranscript: boolean;
	circleOverPage: boolean;
	startedAt: number;
	heroHeight: number;
	muted: boolean;
	placeholder: string;
	pendingBox: MutableRefObject<BoxItems | null>;
	onOpenDocument(doc: IntakeOpenDocument): void;
}

type CallScreenProps = PhoneCallProps | { phone: false };

export function LumenCallScreen({ destination, ...props }: CallScreenProps & { destination: CallDestination }) {
	return destination.place === "book"
		? <BookCallScreen bookId={destination.bookId} conversation={destination.conversation} {...props} />
		: <DoorCallScreen key={destination.date ?? "today"} date={destination.date} {...props} />;
}

function BookCallScreen({ bookId, conversation, ...props }: CallScreenProps & {
	bookId: string;
	conversation?: ReaderVoiceConversation;
}) {
	const { messages, thread } = useVoiceBookThread(bookId, conversation);
	return (
		<CallScreen
			{...props}
			messages={messages}
			thread={conversation ?? thread}
			historyPending={!thread}
			onSend={(text) => {
				if (conversation?.send) {
					conversation.send(text);
					return;
				}
				const writer = phoneVoiceThread();
				if (writer?.bookId === bookId) writer.send(text);
			}}
		/>
	);
}

function DoorCallScreen({ date, ...props }: CallScreenProps & { date?: string }) {
	const chat = useDoorChat({ date, onOpenDocument: props.phone ? props.onOpenDocument : undefined });
	return (
		<CallScreen
			{...props}
			messages={chat.messages}
			thread={chat.thread}
			historyPending={!chat.ready}
			onCardAction={chat.onCardAction}
			onSend={(text) => void chat.send(text)}
		/>
	);
}

interface CallConversation {
	thread?: CallThread & { ensure?(): void };
	messages: ThreadMessage[];
	historyPending: boolean;
	onSend(text: string): void;
	onCardAction?: CardActionHandler;
}

function CallScreen({ thread, messages, historyPending, onSend, onCardAction, ...props }: CallScreenProps & CallConversation) {
	const rows = useVoiceRows(messages, thread);
	return props.phone ? (
		<PhoneCallScreen
			{...props}
			thread={thread}
			messages={rows}
			historyPending={historyPending}
			onCardAction={onCardAction}
			onSend={onSend}
		/>
	) : <WideCallScreen messages={rows} />;
}

function CallGlow() {
	return (
		<div
			aria-hidden
			className={cn("pointer-events-none absolute inset-x-0 top-0 mx-auto h-(--call-hero-height) w-[min(100%,calc(var(--call-portrait-width)*2))]", GLOW)}
		/>
	);
}

function WideCallScreen({ messages }: { messages: ThreadMessage[] }) {
	const keyboard = useKeyboardRoom();
	const lines = useMemo(() => transcriptLines(messages), [messages]);
	return (
		<div data-lumen-call="full" className={cn(CALL_SURFACE, OVERLAY_Z.floating)}>
			<CallGlow />
			<div className="relative mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col pr-safe-4 pb-safe-10 pl-safe-4">
				<div aria-hidden className={cn("flex-1", !keyboard.cramped && "min-h-(--call-hero-height)")} />
				<CallTranscript
					lines={lines}
					compact
					className="max-h-[min(32dvh,12rem)] pt-2 pb-2 [mask-image:linear-gradient(transparent,black_0.5rem)]"
				/>
			</div>
		</div>
	);
}

function PhoneCallScreen({
	stage, followTranscript, circleOverPage, startedAt, heroHeight, muted, placeholder, thread, messages, historyPending, onSend, boxTapRef, pendingBox, onCardAction,
}: PhoneCallProps & CallConversation) {
	const t = useT();
	const keyboard = useKeyboardRoom();
	const field = useRef<HTMLInputElement>(null);
	const chatBox = useReaderChatBox(thread, messages, { boxTapRef }, onCardAction);
	const { focusComposerRef, tap } = chatBox;
	useLayoutEffect(() => {
		focusComposerRef.current = () => field.current?.focus();
		return () => { focusComposerRef.current = null; };
	}, [focusComposerRef]);
	useLayoutEffect(() => {
		const pending = pendingBox.current;
		if (pending && tap(pending, true)) pendingBox.current = null;
	}, [pendingBox, tap]);

	const [draft, setDraft] = useState("");
	const text = draft.trim();
	const send = (event: FormEvent) => {
		event.preventDefault();
		if (!text) return;
		setDraft("");
		onSend(text);
	};

	return (
		<div
			data-lumen-call={stage}
			className={cn(
				"absolute inset-0 flex flex-col overflow-hidden",
				OVERLAY_Z.floating,
				circleOverPage && "pointer-events-none",
			)}
		>
			<div
				aria-hidden
				className={cn(
					"pointer-events-none absolute inset-0 bg-background motion-safe:transition-opacity",
					PHONE_PORTRAIT_MOTION,
					circleOverPage && "opacity-0",
				)}
			/>
			<div
				className="relative mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col pb-safe-3"
				style={{ paddingBottom: keyboard.padding }}
			>
				<div
					aria-hidden
					className={cn("shrink-0 motion-safe:transition-[height]", PHONE_PORTRAIT_MOTION)}
					style={{ height: keyboard.cramped ? 0 : `calc(env(safe-area-inset-top) + ${heroHeight}px)` }}
				/>
				<div className={cn("relative flex min-h-0 flex-1 flex-col pr-safe-4 pl-safe-4", circleOverPage && "mt-auto max-h-[min(25dvh,12rem)]")}>
					<OverlaySurface layer="floating">
						<MessageList
							messages={circleOverPage ? phoneCircleRows(chatBox.messages, startedAt) : chatBox.messages}
							onCardAction={chatBox.onCardAction}
							conversation
							size="lg"
							className={cn(
								"min-h-0 flex-1 justify-end-safe overflow-y-auto overscroll-contain pb-2 [--chat-bubble-bg:var(--color-chat-bubble)]",
								circleOverPage && "[&>*]:pointer-events-auto",
							)}
							historyPending={historyPending}
							stickKey={thread && `phone-call:${thread.threadId}`}
							revealLatest={chatBox.revealLatest}
							followLatest={followTranscript}
						/>
					</OverlaySurface>
					{!circleOverPage && <form
						onSubmit={send}
						className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-full bg-card shadow-[0_2px_12px_rgb(0_0_0/0.08)] focus-within:ring-1 focus-within:ring-ring"
					>
						<Button
							type="button"
							size="composer"
							variant="ghost"
							aria-label={t("chat.composer.switchToKeyboard")}
							onClick={() => field.current?.focus()}
							className="shrink-0 text-lg font-normal text-muted-foreground"
						>
							<span aria-hidden>+</span>
						</Button>
						<Input
							ref={field}
							value={draft}
							onChange={(event) => setDraft(event.target.value)}
							aria-label={placeholder}
							placeholder={placeholder}
							className="flex-1 border-0 bg-transparent px-0 outline-none placeholder:text-faint-foreground"
						/>
						{text ? (
							<Button type="submit" size="composer" variant="ghost" aria-label={t("chat.composer.send")}>
								<IconSend size={17} />
							</Button>
						) : stage !== "idle" && (
							<div aria-hidden className="pointer-events-none grid w-11 shrink-0 place-items-center text-muted-foreground">
								{muted ? <IconMicOff size={16} /> : <IconMic size={16} />}
							</div>
						)}
					</form>}
				</div>
			</div>
		</div>
	);
}
