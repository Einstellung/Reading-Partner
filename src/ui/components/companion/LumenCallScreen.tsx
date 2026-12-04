// The phone's book call conversation and the wide full-screen captions.
// LumenTop draws Lumen and the keys over them.

import { useLayoutEffect, useMemo, type MutableRefObject } from "react";
import { useT } from "../../../i18n";
import CallView from "../chat/call/CallView";
import { composerVoiceDuringCall } from "../chat/composer-voice";
import { transcriptLines } from "../chat/transcript-reveal";
import type { ThreadMessage } from "../chat/types";
import { useVoiceRows } from "../chat/voice-rows";
import { useKeyboardRoom } from "../common/useKeyboardInset";
import { cn } from "../lib/utils";
import { OVERLAY_Z, OverlaySurface } from "../ui/overlay";
import { CallTranscript } from "./CallTranscript";
import { PHONE_ROW_PX } from "./phone-row";
import type { BoxItems } from "./use-box-items";
import { useReaderChatBox, type ReaderBoxBinding } from "./use-chat-box";
import { useDoorChat } from "./use-door-chat";
import { useVoiceBookThread } from "./use-voice-thread";
import { phoneVoiceThread, type BookCallDestination, type CallDestination } from "./voice-destination";

const GLOW = "bg-[radial-gradient(ellipse_58%_72%_at_50%_34%,rgb(96_140_255/0.14),transparent_82%)]";
const CALL_SURFACE = "absolute inset-0 flex flex-col overflow-hidden bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300";

interface PhoneCallProps extends ReaderBoxBinding {
	phone: true;
	destination: BookCallDestination;
	live: boolean;
	/** Scroll room above the first row for Lumen's circle (call-screen-layout.ts). */
	topRoom?: number;
	placeholder: string;
	pendingBox: MutableRefObject<BoxItems | null>;
	onClose(): void;
}

type CallScreenProps = PhoneCallProps | { phone: false; destination: CallDestination };

export function LumenCallScreen(props: CallScreenProps) {
	if (props.phone) return <PhoneCallScreen {...props} />;
	const { destination } = props;
	return destination.place === "book"
		? <WideBookCallScreen destination={destination} />
		: <WideDoorCallScreen key={destination.date ?? "today"} date={destination.date} />;
}

function WideBookCallScreen({ destination: { bookId, conversation } }: { destination: BookCallDestination }) {
	const { messages, thread } = useVoiceBookThread(bookId, conversation);
	return <WideCallScreen messages={useVoiceRows(messages, conversation ?? thread)} />;
}

function WideDoorCallScreen({ date }: { date?: string }) {
	const { messages, thread } = useDoorChat({ date });
	return <WideCallScreen messages={useVoiceRows(messages, thread)} />;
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
	destination: { bookId, conversation }, live, topRoom, placeholder, boxTapRef, pendingBox, onClose,
}: PhoneCallProps) {
	const t = useT();
	const { messages, thread: storedThread } = useVoiceBookThread(bookId, conversation);
	const thread = conversation ?? storedThread;
	const chatBox = useReaderChatBox(thread, messages, { boxTapRef });
	const { tap } = chatBox;
	useLayoutEffect(() => {
		const pending = pendingBox.current;
		if (pending && tap(pending, true)) pendingBox.current = null;
	}, [pendingBox, tap]);

	return (
		<OverlaySurface layer="floating">
			<div data-lumen-call="phone" className={cn(CALL_SURFACE, "p-safe", OVERLAY_Z.floating)}>
				<CallView
					messages={chatBox.messages}
					voiceThread={thread}
					historyPending={!storedThread}
					focusComposerRef={chatBox.focusComposerRef}
					onCardAction={chatBox.onCardAction}
					onSend={(text) => {
						if (conversation?.send) conversation.send(text);
						else {
							const writer = phoneVoiceThread();
							if (writer?.bookId === bookId) writer.send(text);
						}
					}}
					onHangUp={onClose}
					voice={composerVoiceDuringCall(live)}
					emptyTitle={t("shell.door.empty")}
					placeholder={placeholder}
					scalable={false}
					topRoom={topRoom}
					header={<div aria-hidden className="flex-none" style={{ height: live ? 0 : PHONE_ROW_PX }} />}
					stickKey={thread && `phone-call:${thread.threadId}`}
					revealLatest={chatBox.revealLatest}
				/>
			</div>
		</OverlaySurface>
	);
}
