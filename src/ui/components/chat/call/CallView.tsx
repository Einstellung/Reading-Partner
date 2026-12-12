// CallView: the main-screen call state (docs/03) — the conversation takes over
// the whole window, ChatGPT-style: a centered reading column and a big bottom
// composer. The host can supply a reading card for the top-right corner.
// Tailwind-only.
//
// The conversation is a ChatScaleScope and its column width follows the zoom;
// the hang-up button and the chapter-focus line stay outside it.

import type { ReactNode, Ref } from 'react';
import type { ReadingIntent } from '../../../../reading/intents';
import ChatScaleScope from '../../base/ChatScaleScope';
import { useComposerSlot } from './composer-slot';
import { IconClose } from '../../base/icons';
import ChapterFocusBar, { type ChapterFocusBarProps } from './ChapterFocusBar';
import { Composer, type ComposerSendExtra } from '../Composer';
import type { ComposerVoice } from '../composer-voice';
import { MessageList } from '../MessageList';
import type { ChatMarkHost } from '../ChatMarkLayer';
import IntentChips from './IntentChips';
import DeleteThreadButton from './DeleteThreadButton';
import { useKeyboardRoom } from '../../common/useKeyboardInset';
import { useT } from '../../../../i18n';
import type { PendingImage, ThreadMessage } from '../types';
import type { CardActionHandler } from '../chatParts';
import { Button } from '../../ui/button';
import { useVoiceRows } from '../voice-rows';
import type { CallThread } from '../../../../soul/voice/live/call-transcript';

interface CallViewProps {
	messages: ThreadMessage[];
	historyPending?: boolean;
	voiceThread?: CallThread;
	onSend(text: string, extra?: ComposerSendExtra): void;
	allowDictationAudio?: boolean;
	onHangUp(): void;
	// Delete this conversation (and, for a mark-anchored thread, its mark). Absent
	// = no delete control.
	onDelete?(): void;
	pendingImages?: PendingImage[];
	onRemoveImage?(id: string): void;
	// The element the composer sits in, for whatever has to keep out of its way
	// on the bottom edge — the companion's corner (ui/components/companion/corner-placement).
	// Both states report it: the empty conversation's composer is in the middle
	// of the screen, and the rule reads that off the box it measures.
	// Absent = whatever the shell hung over this screen (composer-slot.ts), which
	// is how the phone reaches every conversation it draws without a prop.
	composerRef?: (el: HTMLElement | null) => void;
	focusComposerRef?: Ref<() => void>;
	hint?: string;
	streaming?: boolean;
	onStop?(): void;
	// The chapter this conversation is focused on (docs/09), stated at the top of
	// the window. Null, or an absent chapter, = no focus and no line.
	chapterFocus?: ChapterFocusBarProps | null;
	// The empty-state heading and composer placeholder. Default to the passage
	// wording; the book-level thread (docs/03: the blackboard button) passes the
	// book's title and the ask that opens a lesson. A node rather than a string,
	// because an aside opens on the words it was pulled out of and shows them
	// (phone/lesson/PhoneLesson.tsx).
	emptyTitle?: ReactNode;
	placeholder?: string;
	// What an empty conversation offers under the composer (reading/intents.ts).
	// Absent on a surface that has no opening intents — info's chat is one, and
	// so is the book-level thread, where the reader types (docs/09).
	intents?: readonly ReadingIntent[];
	// One line under the composer saying why the book cannot be answered from yet
	// (reading/intents.ts bookTextNotice).
	// Absent = there is nothing to explain.
	emptyNote?: string | null;
	voice?: ComposerVoice | false;
	// Dispatches a card's actions (add-source flow). Absent = a chat with no cards.
	onCardAction?: CardActionHandler;
	// The two pens on these replies (docs/09). Passed on the open book's
	// conversations and nowhere else — a reply is the book continued, and the
	// info chat's is not.
	marks?: ChatMarkHost | null;
	// This conversation is itself an aside: the way back to the one it came off.
	// Absent = it is not one; a present `aside` with no `onBack` is one whose
	// parent is gone, and that one keeps the hang-up so the view still has a door.
	aside?: { onBack?(): void };
	// Whether this call takes the chat zoom. The phone reaches this view too, and
	// has neither of the gestures that drive it.
	scalable?: boolean;
	// Identifies the conversation for the transcript's scroll memory. Absent =
	// the list is not remembered and opens at the newest message.
	stickKey?: string;
	// Change this token to reveal the newest content after the rows render.
	revealLatest?: object;
	// A bar of the host's own across the top, in place of the floating controls
	// in the corner. The phone's lesson passes one (docs/70): the screen is the
	// conversation, so its top bar has to be the conversation's — a corner
	// hang-up under a bar would be a second, quieter way out of a screen that
	// already has a back. Absent = the corner controls, unchanged.
	header?: ReactNode;
	// The first line of the transcript, scrolling with it: the phone PDF
	// lesson's paper title, which has no bar to stand in.
	lead?: ReactNode;
	// Scroll room above the first row, in px, for what stands over the top of
	// the list (the phone's call circle). Rows scroll under it, and the oldest
	// can be scrolled out from under it.
	topRoom?: number;
	// A strip directly above the composer, in both the empty state and the full
	// one: the lesson's two standing chips. Absent = nothing there.
	footer?: ReactNode;
	// Beside the composer, outside its field: the door's voice chat button.
	beside?: ReactNode;
	// Drawn in the composer's place while it stands: the door's voice bar during
	// a call, when there is no typing.
	replaceComposer?: ReactNode;
	// A ReadingPipCard for the top-right corner of the built-in header.
	cornerCard?: ReactNode;
	// The host's bar above carries the close, the delete and the way back (the
	// iPad and desktop reader bar): the built-in header keeps only the chapter
	// line and any cornerCard, and is not drawn without either.
	hostBar?: boolean;
}

export default function CallView({
	messages: storedRows,
	historyPending,
	voiceThread,
	onSend,
	allowDictationAudio,
	onHangUp,
	onDelete,
	pendingImages,
	onRemoveImage,
	composerRef,
	focusComposerRef,
	hint,
	streaming,
	onStop,
	chapterFocus,
	emptyTitle = 'Ask about this passage',
	placeholder = 'Ask about this passage…',
	intents,
	emptyNote,
	voice,
	onCardAction,
	marks,
	aside,
	scalable = true,
	stickKey,
	revealLatest,
	header,
	lead,
	topRoom,
	footer,
	beside,
	replaceComposer,
	cornerCard,
	hostBar = false,
}: CallViewProps) {
	const messages = useVoiceRows(storedRows, voiceThread);
	const dictationAudioThread = voiceThread && JSON.stringify([voiceThread.key, voiceThread.threadId]);
	const empty = messages.length === 0;
	// The shell's claim on the bottom edge, where this view was not handed one.
	const slot = useComposerSlot();
	const composerSlot = composerRef ?? slot;
	const Scope = scalable ? ChatScaleScope : 'div';
	const t = useT();
	// Held in a variable because two of the three headers below use it. It only
	// closes the view: a turn still running carries on, and only Stop ends it.
	const hangUp = (
		<Button
			type="button"
			variant="ghost"
			size="badge"
			title={t("chat.call.close")}
			aria-label={t("chat.call.close")}
			onClick={onHangUp}
			className="h-9 w-9 bg-background text-muted-foreground shadow-[0_2px_12px_rgb(0_0_0/0.05)] active:bg-muted"
		>
			<IconClose size={18} />
		</Button>
	);
	const composerProps = {
		pendingImages, onRemoveImage, hint, streaming, onStop, voice, focusRef: focusComposerRef,
		allowDictationAudio: allowDictationAudio && !!dictationAudioThread,
		dictationAudioThread,
	};
	// The composer, or what stands in its place, with whatever goes beside it.
	const composerRow = (field: string) => {
		const composer = replaceComposer ?? <Composer onSend={onSend} placeholder={field} pill conversation {...composerProps} />;
		if (!beside) return composer;
		return (
			<div className="flex items-center gap-2">
				<div className="min-w-0 flex-1">{composer}</div>
				{beside}
			</div>
		);
	};
	// Reserve space for the soft keyboard so the bottom composer stays above it.
	// box-sizing:border-box shrinks the flex column by this padding, so the message
	// list gives up the room and the composer rises. None on desktop.
	// Cramped — a phone on its side with the software keyboard up leaves 168px —
	// the call drops everything above its list, the host's bar, the corner
	// controls and the chapter line, for the composer and a line or two of the
	// conversation. They come back with the keyboard's going.
	const keyboard = useKeyboardRoom();
	const cramped = keyboard.cramped;

	return (
		<Scope
			className="relative flex h-full w-full flex-col bg-chat-surface [--chat-bubble-bg:var(--chat-bubble)] [--chat-code-bg:var(--chat-code)]"
			style={{ paddingBottom: keyboard.padding }}
		>
			{!cramped && header}

			{/* The built-in header holds the controls and chapter line above the transcript. */}
			{!header && !cramped && !(hostBar && (aside || !chapterFocus) && !cornerCard) && (
			<div
				data-call-header
				className="relative grid min-h-14 flex-none grid-cols-2 items-start gap-x-2 px-3 py-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] sm:px-4"
			>
			{!hostBar && (
			<div className="col-start-1 row-start-1 flex min-h-12 items-center gap-2">
				{/* An aside's one control is the way back to the lesson it came out
				    of. What it was opened on is not quoted beside it: a reader can
				    mark a long stretch of a reply, and the reply is one press away
				    anyway. One whose parent is gone has no way back, so it keeps the
				    hang-up — the second door out of the view, the lit top-bar
				    blackboard being the other (reading/call-state.ts
				    mayOpenBookThread). */}
				{aside ? (
					aside.onBack ? (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={aside.onBack}
							className="h-9 whitespace-nowrap rounded-full bg-background px-3 text-muted-foreground shadow-[0_2px_12px_rgb(0_0_0/0.05)] active:bg-muted"
						>
							‹ Back to the lesson
						</Button>
					) : (
						hangUp
					)
				) : (
					<>
						{hangUp}
						{onDelete && <DeleteThreadButton onDelete={onDelete} conversation />}
					</>
				)}
			</div>
			)}
			{/* An aside never carries a chapter focus of its own — it reads its
			    parent's — so this slot is the non-aside's alone. */}
			{!aside && chapterFocus && (
				<div className="col-span-2 row-start-2 flex min-w-0 items-center justify-center empty:hidden sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:min-h-12">
					<ChapterFocusBar {...chapterFocus} />
				</div>
			)}
			{/* The card docks into the right rail on wide screens so the transcript
			    keeps its top edge, and stays in grid flow on narrower screens so
			    the header expands cleanly above the transcript. */}
			{cornerCard && (
				<div className="pointer-events-none col-start-2 row-start-1 flex min-w-0 justify-end sm:col-start-3 min-[1200px]:absolute min-[1200px]:right-4 min-[1200px]:top-1 min-[1200px]:z-10 min-[1200px]:w-[min(15rem,max(12rem,calc((100%-48rem*var(--chat-scale,1))/2-1.5rem)))]">
					{cornerCard}
				</div>
			)}
			</div>
			)}

			<div className={`flex min-h-0 flex-1 flex-col ${empty ? 'items-center justify-center px-4' : ''}`}>
				{empty && (
					<h1 className="mb-8 max-w-[calc(48rem*var(--chat-scale,1))] text-center text-[calc(1.5rem*var(--chat-scale,1))] font-medium text-neutral-700">
						{emptyTitle}
					</h1>
				)}
				{/* The transcript fades out over its bottom edge into what stands
				    under it (the lesson's chips, the composer), and the arrow floats
				    on that edge, in room the list leaves at its end. */}
				<div hidden={empty} className="relative flex min-h-0 flex-1 flex-col">
					<div className={`min-h-0 flex-1 overflow-y-auto px-4 ${header || cramped || hostBar ? 'pt-4' : 'pt-2'}`}
						style={topRoom ? { paddingTop: topRoom } : undefined}
					>
						{lead && <div className="mx-auto max-w-[calc(48rem*var(--chat-scale,1))]">{lead}</div>}
						<MessageList
							messages={messages}
							historyPending={historyPending}
							size="lg"
							conversation
							arrowRoom
							className="mx-auto max-w-[calc(48rem*var(--chat-scale,1))]"
							onCardAction={onCardAction}
							marks={marks}
							stickKey={stickKey}
							revealLatest={revealLatest}
						/>
					</div>
					<div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-chat-surface to-transparent" />
				</div>
				{/* The keyboard covers the space kept for the thumb and home indicator;
				    when down, avoid doubling the outer shell's p-safe bottom inset. */}
				<div
					className={empty ? 'relative w-full max-w-[calc(48rem*var(--chat-scale,1))]' : `relative px-4 ${keyboard.up ? 'pb-2' : 'pb-after-safe-6'}`}
				>
					{/* Remount the measured slot when it moves (pitfall 386), keeping the composer's draft. */}
					{composerSlot && (
						<span key={empty ? 'centre' : 'edge'} aria-hidden className="pointer-events-none absolute inset-0" ref={composerSlot} />
					)}
					<div className={empty ? undefined : 'mx-auto w-full max-w-[calc(48rem*var(--chat-scale,1))]'}>
						{footer}
						{composerRow(empty ? placeholder : t('chat.call.reply'))}
						{empty && intents && intents.length > 0 && (
							<IntentChips intents={intents} onPick={onSend} className="mt-3 justify-center" />
						)}
						{empty && emptyNote && (
							<p className="m-0 mt-3 text-center text-xs text-neutral-400">{emptyNote}</p>
						)}
					</div>
				</div>
			</div>
		</Scope>
	);
}
