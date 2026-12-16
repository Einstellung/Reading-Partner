// The message list for the call UI (CallBubble, CallView).
//
// Opening places the list on its newest message or at a remembered position.
// While pinned to the bottom, streaming replies and new live call turns follow
// automatically until the reader scrolls or drags upward; scrolling back down,
// tapping the down-arrow, or sending a new message re-pins the list.
//
// The `lg` size sets its type and the space around it off `--chat-scale`, read
// as a variable with a default so nothing here imports the zoom; `sm` is the
// corner bubble and does not zoom. The scaled values are unitless or an
// expression: a rem line height or gap is measured against the root font size
// and would sit still while the type grew.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { IconArrowDown, IconCheck, IconCopy } from '../base/icons';
import { Markdown } from '../markdown/Markdown';
import { useFlickerProbe } from '../common/useFlickerProbe';
import { scrollMemory } from '../common/scroll-memory';
import { jumpToLatest, releaseOpening, stickToBottom } from '../common/stick-to-bottom';
import { conversationChanged, userSentMessage, type ListSnapshot } from './list-change';
import { copyText } from '../common/clipboard';
import type { ThreadMessage } from './types';
import type { CompressedImage } from '../../../ai/image-utils';
import { doneTraceLabels, visibleTrace, type ToolStatus } from '../../../ai/turn-view/tool-status';
import { QUEUED_NOTE, type TurnPhase } from '../../../ai/turn-view/turn-rows';
import { phaseLabel } from './phase-line';
import { mayMarkReply } from '../../../reading/chat-marks';
import { ChatMarkLayer, ChatMarksContext, usePenStrokes, type ChatMarkHost } from './ChatMarkLayer';
import { messageToParts, type CardActionHandler, type CardSurface } from './chatParts';
import { messageRowLayout } from './message-row';
import { DispatchPart } from './DispatchPart';
import { PicturePart } from './PicturePart';
import VisualPart from './VisualPart';
import { ReceiptPart } from './ReceiptPart';
import { DeliveredRunsContext, deliveredRunIds, type DeliveredRuns } from './deliveredRuns';
import { useCardRegistry } from './cardRegistryContext';
import { useT } from '../../../i18n';
import { splitQuotedQuestion } from './quoted-question';
import ReadingHereQuote from './ReadingHereQuote';
import { VoiceWords } from './VoiceWords';
import { spokenReplyText } from './transcript-reveal';
import { isVoiceCorrection } from '../../../platform/app/voice-correction';
import { animateCorrectionInk } from './correction-ink';

// Copy the reply's Markdown source. Hidden until the row is hovered or the
// button itself is focused; confirms for a moment, then returns.
function CopyButton({ text }: { text: string }) {
	const t = useT();
	const [copied, setCopied] = useState(false);
	const timer = useRef<number | null>(null);
	useEffect(() => () => window.clearTimeout(timer.current ?? undefined), []);

	async function copy() {
		if (!(await copyText(text))) return;
		setCopied(true);
		window.clearTimeout(timer.current ?? undefined);
		timer.current = window.setTimeout(() => setCopied(false), 1500);
	}

	const copiedLabel = t('chat.list.copied');
	return (
		<Button
			type="button"
			variant="ghost"
			size={null}
			aria-label={copied ? copiedLabel : t('chat.list.copy')}
			onClick={copy}
			className="w-fit gap-1 rounded-md px-1.5 py-1 text-[12px] leading-none text-neutral-400 can-hover:opacity-0 transition-opacity can-hover:hover:text-neutral-600 focus-visible:opacity-100 group-hover:opacity-100 coarse:px-2.5 coarse:py-2"
		>
			{copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
			{copied && copiedLabel}
		</Button>
	);
}

// Attached images, right-aligned above a user message. Constrained height so a
// tall screenshot doesn't blow out the column; no lightbox in v1 (docs:
// original-size, bounded).
function MessageImages({ images }: { images: CompressedImage[] }) {
	const t = useT();
	return (
		<div className="flex flex-wrap justify-end gap-1.5">
			{images.map((img, i) => (
				<img
					key={i}
					src={`data:${img.mediaType};base64,${img.data}`}
					alt={t('chat.list.attachment')}
					className="max-h-52 max-w-full rounded-xl object-contain"
				/>
			))}
		</div>
	);
}

// An arbitrary font size brings no line height of its own, where text-sm did.
function traceText(size: 'sm' | 'lg') {
	return size === 'lg' ? 'text-[calc(0.875rem*var(--chat-scale,1))] leading-[1.43]' : 'text-xs';
}

// What a turn is doing before it has written anything, as one subdued line where
// the reply will appear — the same line a running tool draws, because extended
// thinking is the same wait with nothing to show for it. The thinking itself is
// never rendered. Nothing is drawn once the reply is arriving, and nothing while
// a tool runs: ToolTrace is already saying it.
function PhaseLine({ phase, size }: { phase?: TurnPhase; size: 'sm' | 'lg' }) {
	const label = phaseLabel(phase);
	if (!label) return null;
	return (
		<div className={'text-neutral-400 ' + traceText(size)} aria-label={label}>
			{label}…
		</div>
	);
}

// Tool-call trace under what a streaming AI reply has written so far (M6): a
// running tool is a subdued line ending in an ellipsis; a failed one takes
// --destructive, the app's one red. The reply resumes under it in the next round
// (docs/pitfall/291), and a successful call's line is gone by then.
function ToolTrace({ tools, size }: { tools: ToolStatus[]; size: 'sm' | 'lg' }) {
	const t = useT();
	const text = traceText(size);
	// The calls that finished collapse into one grey line under the answer, in the
	// order they ran, less the ones whose receipt is drawn instead; a running call
	// keeps its own line with the ellipsis, and a failure keeps its own line in
	// red with the sentence the tool threw. Quiet calls are not here at all
	// (ai/turn-view/tool-status.ts) unless they failed.
	const shown = visibleTrace(tools);
	const done = doneTraceLabels(tools);
	return (
		<div className="flex flex-col gap-0.5">
			{shown.map((tool, i) =>
				tool.state === 'error' ? (
					<div key={i} className={'text-destructive ' + text}>
						{tool.label} — {tool.error || t('chat.list.toolFailed')}
					</div>
				) : tool.state === 'running' ? (
					<div key={i} className={'text-neutral-400 ' + text}>
						{tool.label}…
					</div>
				) : null,
			)}
			{done.length > 0 && (
				<div className={'text-neutral-400 ' + text}>{done.join(' · ')}</div>
			)}
		</div>
	);
}

// The line under a reply that names what the turn left out to fit the context
// window. Deliberately not a toast and not an error color: nothing failed, the
// answer above is real, and this only says what it was formed from. One line,
// low contrast, sitting where a footnote would.
function BudgetNotice({ text, size }: { text: string; size: 'sm' | 'lg' }) {
	return (
		<div
			className={
				'text-neutral-400 ' +
				(size === 'lg'
					? 'text-[calc(13px*var(--chat-scale,1))] leading-[1.85]'
					: 'text-[11px] leading-relaxed')
			}
		>
			{text}
		</div>
	);
}

// Render a single card part through the registry the host provided
// (cardRegistryContext), dispatching its actions to the host's onCardAction with
// the card's stable id. The registry lookup is by kind, so the payload cast is
// safe (a card kind's component always accepts its own payload); the union
// widening is what the cast erases.
function CardPartView({
	part,
	surface,
	onCardAction,
}: {
	part: Extract<ReturnType<typeof messageToParts>[number], { type: 'card' }>;
	surface: CardSurface;
	onCardAction?: CardActionHandler;
}) {
	const registry = useCardRegistry();
	const Comp = registry?.[part.card.kind] as
		| React.FC<{
				payload: typeof part.card;
				state?: Record<string, unknown>;
				surface: CardSurface;
				dispatch: (action: Parameters<CardActionHandler>[1]) => void;
		  }>
		| undefined;
	// No provider above this chat means no cards were wired into it at all.
	if (!Comp) return null;
	return (
		<Comp
			payload={part.card}
			state={part.state}
			surface={surface}
			dispatch={(action) => onCardAction?.(part.id, action)}
		/>
	);
}

function UserMessageText({ message, text, stickKey, historyPending }: {
	message: ThreadMessage;
	text: string;
	stickKey?: string | number;
	historyPending: boolean;
}) {
	const node = useRef<HTMLSpanElement>(null);
	const settled = !message.voicePreview && !historyPending;
	const { id, ts, text: source } = message;
	const previous = useRef<{ id?: string; ts: number; stickKey: typeof stickKey; source: string; text: string }>();
	useLayoutEffect(() => {
		const before = previous.current;
		previous.current = settled ? { id, ts, stickKey, source, text } : undefined;
		if (settled && node.current && before && before.stickKey === stickKey
			&& (id && before.id ? before.id === id : before.ts === ts)
			&& isVoiceCorrection(before.source, source)) {
			return animateCorrectionInk(node.current, before.text, text);
		}
	}, [id, ts, stickKey, settled, source, text]);
	return message.voicePreview ? <VoiceWords text={text} /> : <span ref={node}>{text}</span>;
}

// One message row, ChatGPT-style: the AI reply is plain body text set right on
// the background (no bubble), carried by the Markdown typography; the user's
// message is a compact light pill, right-aligned, with any images above it. The
// row reads only its parts; role, images, streaming, and failure stay on the
// message. Memoizing it keeps streaming deltas from re-parsing the rest of the
// transcript.
const MessageBubble = memo(function MessageBubble({
	message,
	size,
	surface,
	onCardAction,
	onAskVisualStep,
	stickKey,
	historyPending,
}: {
	message: ThreadMessage;
	size: 'sm' | 'lg';
	surface: CardSurface;
	onCardAction?: CardActionHandler;
	onAskVisualStep?: (question: string) => void;
	stickKey?: string | number;
	historyPending: boolean;
}) {
	const { role, images, streaming } = message;
	const lg = size === 'lg';
	// Opt-in dev diagnostic for the streaming gray-line glitch.
	const rowRef = useRef<HTMLDivElement>(null);
	useFlickerProbe(rowRef, role, streaming);

	if (role === 'user') {
		// The bubble fill comes from the enclosing surface (--chat-bubble-bg): this
		// row also renders in the corner bubble and in RetellView, both on white.
		const hasImages = !!images && images.length > 0;
		// A question about a passage draws the passage above it (quoted-question.ts).
		const { quote, question } = message.voice ? { quote: null, question: message.text } : splitQuotedQuestion(message.text);
		// A passage brought in from the page draws as itself; its text is the model's.
		if (message.readingHere) {
			return (
				<div className="flex flex-col items-end gap-1.5">
					<ReadingHereQuote here={message.readingHere} lg={lg} />
				</div>
			);
		}
		return (
			<div className="flex flex-col items-end gap-1.5">
				{hasImages && <MessageImages images={images!} />}
				{message.text && (
					<div
						className={cn(
							'box-border max-w-[75%] whitespace-pre-wrap break-words rounded-2xl bg-[var(--chat-bubble-bg,var(--color-muted-soft))] text-neutral-900',
							lg
								? 'px-4 py-2.5 text-[calc(1rem*var(--chat-scale,1))] leading-[1.75]'
								: 'px-3 py-1.5 text-[13px] leading-relaxed',
						)}
					>
						{quote !== null && (
							<span className="mb-1 block border-l-2 border-border pl-2 italic text-neutral-500 line-clamp-4">
								{quote}
							</span>
						)}
						<UserMessageText message={message} text={question} stickKey={stickKey} historyPending={historyPending} />
					</div>
				)}
				{message.queued && (
					<div className="px-1 text-[11px] leading-none text-neutral-400">{QUEUED_NOTE}</div>
				)}
			</div>
		);
	}

	const layout = messageRowLayout(messageToParts(message), message);

	// An aside receipt is a footnote on the message above it rather than a turn
	// of its own, so its row pulls back over the list's gap and keeps a few
	// pixels of it. The pull is per list spacing (lg / sm) and is applied to no
	// other kind of card.
	if (layout.kind === 'cards') {
		return (
			<div
				className={
					layout.footnote
						? lg
							? 'mt-[calc(0.625rem_-_1.5rem*var(--chat-scale,1))] flex flex-col'
							: '-mt-1.5 flex flex-col'
						: 'my-1 flex flex-col gap-2'
				}
			>
				{layout.cards.map((p) => (
					<CardPartView key={p.id} part={p} surface={surface} onCardAction={onCardAction} />
				))}
			</div>
		);
	}

	// Because a row is cheap to hand-build and render, which rows land here is
	// checked by a test rather than argued about (budget-notice.test.tsx).
	if (layout.kind === 'failed') {
		return (
			<div
				className={
					'text-destructive ' +
					(lg
						? 'text-[calc(15px*var(--chat-scale,1))] leading-[1.87]'
						: 'text-[13px] leading-relaxed')
				}
			>
				{message.text}
			</div>
		);
	}
	if (layout.kind === 'phase') return <PhaseLine phase={message.phase} size={size} />;
	if (layout.kind === 'empty') return null;

	const trace = layout.tools ? <ToolTrace tools={layout.tools} size={size} /> : null;
	if (layout.kind === 'trace') return trace;
	const tickets = layout.tickets.length ? (
		<div className="flex flex-col gap-1.5">
			{layout.tickets.map((p, i) =>
				p.type === 'dispatch' ? (
					<DispatchPart key={i} runId={p.runId} receipt={p.receipt} size={size} />
				) : p.type === 'picture' ? (
					<PicturePart key={p.pictureId} pictureId={p.pictureId} caption={p.caption} size={size} />
				) : p.type === 'visual' ? (
					p.body ? <VisualPart key={p.id} body={p.body} onAskStep={onAskVisualStep} /> : <p key={p.id} className="text-sm text-muted-foreground">{p.summary}</p>
				) : (
					<ReceiptPart
						key={i}
						receipt={p.receipt}
						size={size}
						{...(p.receipt.link?.kind === 'book'
							? {
									onOpen: () =>
										onCardAction?.(`receipt-${message.ts}-${i}`, {
											kind: 'navigate',
											to: 'book',
											arg: (p.receipt.link as { kind: 'book'; id: string }).id,
										}),
								}
							: {})}
					/>
				),
			)}
		</div>
	) : null;
	if (layout.kind === 'stack') {
		return (
			<div className="flex flex-col gap-2">
				{tickets}
				{trace}
				{layout.notice && <BudgetNotice text={layout.notice} size={size} />}
			</div>
		);
	}
	const { textPart } = layout;
	const reply = message.voice ? spokenReplyText(textPart.text) : textPart.text;
	const markable = !message.voicePreview && mayMarkReply(message);
	return (
		<div
			ref={rowRef}
			className="group flex flex-col gap-2"
			// Which handed-off run this row answers, where it answers one: it is how
			// the dispatch ticket further up finds the reply to scroll to.
			data-origin-run={message.origin?.runId}
		>
			{/* data-reply-ts is the marker a pen stroke resolves against — the
			    predicate (mayMarkReply), written where it can be read back off the
			    DOM. On the prose element and not on the row: the row also holds the
			    tool trace kept for a failed call and the budget notice, which are
			    the app's words about the turn, and a selection that started in the
			    reply and overshot into one of them has its common ancestor on the
			    row. Marked there it would be accepted, and the app's sentence about
			    the turn would end up marked as if the model had written it.

			    `isolate` so the mark layer's negative z-index lands behind these
			    words and not behind the surface they are drawn on. */}
			<div
				data-reply-ts={markable ? message.ts : undefined}
				className={cn(
					'relative isolate text-neutral-800',
					lg ? 'text-[calc(1rem*var(--chat-scale,1))]' : 'text-[13px]',
				)}
			>
				<ChatMarkLayer messageTs={message.ts} markable={markable}>
					{message.voicePreview
						? <div className="whitespace-pre-wrap leading-[1.75]"><VoiceWords text={reply} /></div>
						: <Markdown text={reply} />}
				</ChatMarkLayer>
			</div>
			{tickets}
			{/* Under the words, not above them: what the round wrote before calling a
			    tool stays where the reader read it, and the next round continues
			    below this line (docs/pitfall/291). */}
			{trace}
			{/* After the answer, before the copy affordance: the notice belongs to the
			    reply, but Copy takes the model's words only. */}
			{layout.notice && <BudgetNotice text={layout.notice} size={size} />}
			{layout.copy && !message.voicePreview && <CopyButton text={reply} />}
		</div>
	);
});

// A negative top margin the size of the list's gap, for a child that should add
// no space of its own.
function gapPull(size: 'sm' | 'lg') {
	return size === 'lg' ? '-mt-[calc(1.5rem*var(--chat-scale,1))]' : '-mt-3';
}

export function MessageList({
	messages,
	size = 'sm',
	conversation = false,
	className = '',
	surface = 'call',
	onCardAction,
	onAskVisualStep,
	stickKey,
	historyPending = false,
	revealLatest,
	marks,
	arrowRoom = false,
}: {
	messages: ThreadMessage[];
	size?: 'sm' | 'lg';
	conversation?: boolean;
	className?: string;
	// The surface passed to any card component. Defaults to the call window; the
	// reading bubble passes 'bubble'.
	surface?: CardSurface;
	// The card action dispatcher. Absent on chats with no cards (the reader).
	onCardAction?: CardActionHandler;
	// Optional handler when a reader taps "问这一步" on an interactive visual.
	onAskVisualStep?: (question: string) => void;
	// Identifies the conversation on display. Changing it pins the list back to
	// the bottom, so switching threads starts at the newest message rather than
	// wherever the previous one had been scrolled to. A keyed list is also
	// remembered (common/scroll-memory.ts): leaving it and coming back lands where
	// the reader was rather than at the newest.
	stickKey?: string | number;
	// Wait for the conversation's saved rows before its initial scroll placement.
	historyPending?: boolean;
	revealLatest?: object;
	// The two pens on these replies (docs/09). Absent on every chat that is not
	// the open book's — the info chat, the retell — where a reply is not the book
	// continued and nothing is drawn on it.
	marks?: ChatMarkHost | null;
	// Room at the end of the list for the arrow, so near the bottom it floats
	// below the newest row instead of on it. The host then gives the list no
	// bottom padding of its own: the arrow's holder has to be the last thing in
	// the scroll for it to sit on the viewport's bottom edge.
	arrowRoom?: boolean;
}) {
	const t = useT();
	const listRef = useRef<HTMLDivElement>(null);
	// Card handlers close over the host's current conversation. Keep that
	// closure current without passing a fresh callback to every row per delta.
	const cardAction = useRef(onCardAction);
	useLayoutEffect(() => { cardAction.current = onCardAction; }, [onCardAction]);
	const dispatchCardAction = useCallback<CardActionHandler>(
		(id, action) => cardAction.current?.(id, action),
		[],
	);
	const askVisualStepRef = useRef(onAskVisualStep);
	useLayoutEffect(() => { askVisualStepRef.current = onAskVisualStep; }, [onAskVisualStep]);
	const dispatchAskVisualStep = useCallback(
		(question: string) => askVisualStepRef.current?.(question),
		[],
	);
	// Whether there is new content below what the reader can see: the arrow.
	const [below, setBelow] = useState(false);
	useLayoutEffect(() => {
		const list = listRef.current;
		if (!list || historyPending) return undefined;
		setBelow(false);
		return stickToBottom(list, {
			...scrollMemory(stickKey),
			onBelow: setBelow,
		});
	}, [stickKey, historyPending]);

	// Sending a message snaps back to the bottom and re-pins to follow the
	// incoming reply; other changes release any initial row hold while keeping
	// sticky follow active if already at the bottom.
	const seen = useRef<ListSnapshot | null>(null);
	useLayoutEffect(() => {
		const list = listRef.current;
		if (list && !historyPending) {
			if (userSentMessage(seen.current, stickKey, messages)) {
				jumpToLatest(list, false);
			} else if (conversationChanged(seen.current, stickKey, messages)) {
				releaseOpening(list);
			}
		}
		seen.current = historyPending ? null : { key: stickKey, rows: messages };
	}, [messages, stickKey, historyPending]);
	useLayoutEffect(() => {
		if (revealLatest && listRef.current) jumpToLatest(listRef.current, false);
	}, [revealLatest]);

	const host = marks ?? null;
	usePenStrokes(listRef, host);

	// Which handed-off runs this thread already holds the answer to, and the way
	// down to one. Only this component knows both: a ticket is drawn from the row
	// that sent the work off, and the reply is somewhere else in the list.
	const answered = useMemo(() => deliveredRunIds(messages), [messages]);
	const delivered = useMemo<DeliveredRuns>(
		() => ({
			has: (runId) => answered.has(runId),
			scrollTo(runId) {
				const row = listRef.current?.querySelector(
					`[data-origin-run="${CSS.escape(runId)}"]`,
				);
				row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
			},
		}),
		[answered],
	);

	return (
		<DeliveredRunsContext.Provider value={delivered}>
		<ChatMarksContext.Provider value={host}>
			<div
				ref={listRef}
				className={
					'flex flex-col [overflow-anchor:none] ' +
					// Only the capped corner bubble's list scrolls itself. A big list is
					// scrolled by its host, and an overflow of its own would make it the
					// box the arrow below sticks to, which never scrolls.
					(size === 'lg' ? 'gap-[calc(1.5rem*var(--chat-scale,1))] ' : 'gap-3 ') +
					(size === 'lg' ? '' : 'overflow-y-auto ') +
					className
				}
			>
				{/* Keyed by position, not by ts: a reader's message and the reply to it
				    are written in the same millisecond often enough that the reducer
				    already has to disambiguate them by role (reading/call-state.ts), so
				    ts is not unique and a duplicate key corrupts silently. What position
				    costs is that a row added or dropped above another re-keys it, and
				    both of those happen at the end of the list — a card goes in before
				    the row a turn is writing, and a turn starting drops the rows that
				    hold no answer, which is the last turn's failure. A settled reply
				    further up keeps its key, its memoized component and its DOM, so a
				    Range into it survives. */}
				{messages.map((m, i) => (
					<MessageBubble
						key={m.voice ? m.id : i}
						message={m}
						size={size}
						surface={surface}
						onCardAction={onCardAction ? dispatchCardAction : undefined}
						onAskVisualStep={onAskVisualStep ? dispatchAskVisualStep : undefined}
						stickKey={m.role === 'user' ? stickKey : undefined}
						historyPending={m.role === 'user' && historyPending}
					/>
				))}
				{/* The arrow, stuck to the bottom of whatever scrolls the list — the
				    transcript's own scroller, above the composer and moving with the
				    keyboard shell — and centred on the column. It pulls back over
				    the list's gap so it adds no space of its own. */}
				{arrowRoom && <div aria-hidden className="h-2 shrink-0" />}
				<div className={'pointer-events-none sticky bottom-0 z-10 h-0 shrink-0 ' + gapPull(size)}>
					{below && (
						<Button
							type="button"
							variant={conversation ? 'ghost' : 'outline'}
							size="float"
							aria-label={t('chat.list.jumpToLatest')}
							title={t('chat.list.jumpToLatest')}
							onClick={() => {
								if (listRef.current) jumpToLatest(listRef.current);
							}}
							className={cn(
								'pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2',
								conversation
									? 'bg-background text-muted-foreground shadow-[0_2px_12px_rgb(0_0_0/0.05)]'
									: 'text-neutral-600 shadow-md',
							)}
						>
							<IconArrowDown size={18} />
						</Button>
					)}
				</div>
			</div>
		</ChatMarksContext.Provider>
		</DeliveredRunsContext.Provider>
	);
}
