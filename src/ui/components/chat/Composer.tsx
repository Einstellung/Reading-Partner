// The chat composer for the call UI (CallBubble, CallView). Tailwind-only.
//
// The pill form sizes its field off `--chat-scale`, read as a variable with a
// default so nothing here imports the zoom; the small form is the corner bubble
// and does not zoom.

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { IconClose, IconKeyboard, IconMic, IconSend, IconStop } from '../base/icons';
import { MicButton } from './voice/MicButton';
import { HoldToTalk } from './voice/HoldToTalk';
import type { PendingImage } from './types';
import { loadSettings, type DictationLocale } from '../../../platform/app/settings';
import { dictationControl } from '../../../platform/app/platform';
import { subscribeVoiceCapability } from '../../../platform/app/voice-capability';
import { supportsFrontAudio } from '../../../soul/voice/front/model';
import { opensInVoice, resolveComposerVoice, type ComposerVoice } from './composer-voice';
import { useT } from '../../../i18n';

// What the composer's voice input reads from settings, so any composer has
// working voice input without the caller wiring it. The locale is which language
// the device listens for (docs/15); a hold that begins before it loads falls
// back to the device's own preferred language for that one hold rather than
// blocking the press.
function useDictationLocale(): DictationLocale | undefined {
	const [dictationLocale, setDictationLocale] = useState<DictationLocale | undefined>(undefined);
	useEffect(() => {
		let alive = true;
		loadSettings()
			.then((s) => {
				if (!alive) return;
				setDictationLocale(s.dictationLocale);
			})
			.catch(() => {});
		return () => {
			alive = false;
		};
	}, []);
	return dictationLocale;
}

async function chatAcceptsDictationAudio(): Promise<boolean> {
	try {
		const { defaultProviderId, defaultModelId } = await loadSettings();
		return supportsFrontAudio(defaultProviderId ?? '', defaultModelId ?? '');
	} catch {
		return false;
	}
}

// Staged images: a placeholder while the paste compresses, then a thumbnail
// with its own remove button.
function StagingCards({ images, onRemove, size, conversation }: { images: PendingImage[]; onRemove?: (id: string) => void; size: number; conversation: boolean }) {
	const t = useT();
	return (
		<div className="flex flex-wrap gap-2">
			{images.map((img) => (
				<div key={img.id} className="relative shrink-0" style={{ width: size, height: size }}>
					{img.status === 'loading' ? (
						<div className="flex h-full w-full items-center justify-center rounded-lg bg-black/[0.06]">
							<span className="h-5 w-5 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-500" />
						</div>
					) : (
						<img
							src={`data:${img.mediaType};base64,${img.data}`}
							alt={t('chat.list.attachment')}
							className="h-full w-full rounded-lg object-cover"
						/>
					)}
					<Button
						type="button"
						variant="ghost"
						size="badge"
						aria-label={t('chat.composer.removeImage')}
						onClick={() => onRemove?.(img.id)}
						className={cn(
							'absolute -right-1.5 -top-1.5 shadow-xs',
							conversation
								? 'bg-background text-muted-foreground'
								: 'h-5 w-5 bg-black text-[10px] leading-none text-white can-hover:hover:bg-black',
						)}
					>
						{conversation ? <IconClose size={16} /> : '✕'}
					</Button>
				</div>
			))}
		</div>
	);
}

export interface ComposerSendExtra {
	dictationAudio?: string;
}

// Presentational composer. Paste is handled globally by the host (a single
// document-level listener), so this only renders the staged images (inside the
// input container) + an optional hint, and reports sends.
export function Composer({
	onSend,
	placeholder,
	pill = false,
	conversation = false,
	pendingImages = [],
	onRemoveImage,
	hint,
	streaming = false,
	onStop,
	voice,
	allowDictationAudio = false,
	dictationAudioThread,
	focusRef,
}: {
	onSend(text: string, extra?: ComposerSendExtra): void;
	placeholder: string;
	pill?: boolean;
	conversation?: boolean;
	pendingImages?: PendingImage[];
	onRemoveImage?(id: string): void;
	hint?: string;
	streaming?: boolean;
	onStop?(): void;
	// Voice input is on by default. Pass an enrichment object to add a glossary,
	// or `voice={false}` to explicitly opt a surface out of the mic.
	voice?: ComposerVoice | false;
	// The caller can forward a recording to the chat model for this turn.
	allowDictationAudio?: boolean;
	// The active thread when this composer stays mounted across conversations.
	dictationAudioThread?: string;
	focusRef?: Ref<() => void>;
}) {
	const t = useT();
	const [value, setValue] = useState('');
	const [voiceHint, setVoiceHint] = useState<string | null>(null);
	const taRef = useRef<HTMLTextAreaElement>(null);
	const dictatedAudio = useRef<{ text: string; wav: string } | null>(null);
	// On-device dictation in two forms (docs/15, docs/1021): the hold-to-talk bar
	// on iOS and the keyboard mic button on macOS 26+. Unsupported hosts render
	// neither.
	const control = useSyncExternalStore(subscribeVoiceCapability, dictationControl, dictationControl);
	const bar = resolveComposerVoice(voice, control === 'bar');
	const button = resolveComposerVoice(voice, control === 'button');
	// Which half of the composer is showing on a bar-dictating host. Voice first
	// (docs/15): every mount opens on the hold bar, and a switch to the keyboard
	// holds until the composer unmounts. Showing the bar opens nothing; the
	// microphone starts on the first hold.
	const [wantsVoice, setWantsVoice] = useState(() => opensInVoice({ text: '', images: pendingImages.length }));
	const voiceMode = bar !== null && wantsVoice;
	const dictationLocale = useDictationLocale();
	useImperativeHandle(focusRef, () => () => {
		// iOS needs the focus to happen during the tap to open its keyboard. With
		// the bar hidden by a call, the keyboard is still the choice after it.
		if (voiceMode) flushSync(() => setWantsVoice(false));
		else setWantsVoice(false);
		taRef.current?.focus({ preventScroll: true });
	}, [voiceMode]);

	// Drop a cleaned voice transcript into the composer for review (never
	// auto-sent), appended after any text the user already typed.
	function insertVoiceText(text: string, audioWavBase64?: string) {
		dictatedAudio.current = captureAudio && audioWavBase64 ? { text, wav: audioWavBase64 } : null;
		setValue((v) => (v.trim() ? v.replace(/\s+$/, '') + ' ' + text : text));
		requestAnimationFrame(() => taRef.current?.focus());
	}

	// A hold released over Edit: the same drop, plus the keyboard back, because
	// asking to edit is asking for the thing you edit with.
	function editVoiceText(text: string) {
		setWantsVoice(false);
		insertVoiceText(text);
	}

	// Auto-grow: collapse to one row, then take the content height up to the cap
	// (past it the textarea scrolls). The cap is a CSS max-height and is measured
	// rather than held here — it follows the chat zoom, which this component is
	// not allowed to know about.
	const grow = useCallback(() => {
		const el = taRef.current;
		if (!el) return;
		el.style.height = 'auto';
		const cap = Number.parseFloat(getComputedStyle(el).maxHeight);
		el.style.height = `${Number.isFinite(cap) ? Math.min(el.scrollHeight, cap) : el.scrollHeight}px`;
	}, []);
	useLayoutEffect(grow, [value, voiceMode, grow]);

	// A zoom changes the cap without re-rendering this component (the scope's
	// children are the same elements), so the column's new width is the signal.
	// Width only: the height this sets is the observed box, and reacting to it
	// would be a loop.
	const lastWidth = useRef(0);
	useEffect(() => {
		const el = taRef.current;
		if (!el || typeof ResizeObserver === 'undefined') return;
		const ro = new ResizeObserver((entries) => {
			const width = entries[0]?.contentRect.width ?? 0;
			if (width === lastWidth.current) return;
			lastWidth.current = width;
			grow();
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, [grow, voiceMode]);

	const hasImages = pendingImages.length > 0;
	const audioEnabled = allowDictationAudio && voice !== false;
	const captureAudio = audioEnabled && !hasImages && value === '' ? chatAcceptsDictationAudio : undefined;
	useLayoutEffect(() => {
		dictatedAudio.current = null;
	}, [audioEnabled, hasImages, dictationAudioThread]);
	// A staged image is something to send, and only the keyboard row has Send.
	useEffect(() => {
		if (hasImages) setWantsVoice(false);
	}, [hasImages]);
	const hasLoading = pendingImages.some((p) => p.status === 'loading');
	const hasReady = pendingImages.some((p) => p.status === 'ready');
	const canSend = (!!value.trim() || hasReady) && !hasLoading;

	function submit(text: string, audioWavBase64?: string) {
		if (audioEnabled && !hasImages && audioWavBase64) onSend(text, { dictationAudio: audioWavBase64 });
		else onSend(text);
	}

	function send() {
		if (!canSend) return;
		const text = value.trim();
		const original = dictatedAudio.current;
		dictatedAudio.current = null;
		submit(text, original?.text === text ? original.wav : undefined);
		setValue('');
	}
	function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
		// An Enter that commits an IME composition must not send (keyCode 229 is
		// the pre-standard signal some engines still use).
		if (e.nativeEvent.isComposing || e.keyCode === 229) return;
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
	}

	const cardSize = pill ? 96 : 72;
	const container = conversation
		? 'box-border rounded-[1.625rem] bg-background px-1.5 py-1 shadow-[0_2px_16px_rgb(0_0_0/0.07)] focus-within:ring-1 focus-within:ring-ring/35'
		: pill
			? 'box-border rounded-3xl border border-black/10 bg-background px-2 py-2 shadow-sm'
			: 'box-border rounded-xl border border-black/10 bg-background p-2 focus-within:border-accent-line';
	// box-border: the auto-grow sets height from scrollHeight, which includes the
	// padding. Hidden scrollbar: an appearing gutter would reflow the text mid-typing.
	// 16px floor: WKWebView zooms the whole page in when a field smaller than that
	// takes focus, and the reader needs pinch-zoom left on. The big composer keeps
	// the floor inside its own size instead of as a coarse-pointer override — that
	// override would outrank the scaled size and pin the field at 16px on a tablet.
	const field =
		'box-border min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent outline-none placeholder:text-neutral-400 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ' +
		(pill
			? 'max-h-[calc(10rem*var(--chat-scale,1))] py-1.5 text-[max(16px,calc(1rem*var(--chat-scale,1)))] leading-[1.5] text-neutral-800'
			: 'max-h-[100px] px-1 py-1 text-[13px] leading-5 coarse:text-[16px] coarse:leading-6 text-neutral-800');
	const stopInk = 'shrink-0 bg-neutral-800 text-white can-hover:hover:bg-neutral-700';
	const softKey = 'shrink-0 bg-muted text-foreground active:bg-muted-strong can-hover:hover:bg-muted-strong';
	const voiceToggle = bar && (
		<Button
			type="button"
			variant="ghost"
			size={conversation ? 'composer' : 'icon'}
			aria-label={voiceMode ? t('chat.composer.switchToKeyboard') : t('chat.composer.switchToVoice')}
			onClick={() => setWantsVoice((on) => !on)}
			className={cn('shrink-0 rounded-full', conversation ? 'text-muted-foreground' : 'text-neutral-400')}
		>
			{voiceMode ? <IconKeyboard size={18} /> : <IconMic size={17} />}
		</Button>
	);
	const mic = button && !streaming && (
		<MicButton
			onInsert={insertVoiceText}
			glossary={button.glossary}
			locale={dictationLocale}
			captureAudio={captureAudio}
			dictationAudioThread={dictationAudioThread}
			onHint={setVoiceHint}
			size={pill ? 'lg' : 'sm'}
			conversation={conversation}
		/>
	);
	const showPillKeys = pill && !(voiceMode && !streaming) && (!conversation || streaming || canSend);

	return (
		<div className="flex flex-col gap-2">
			<div className={container}>
				{hasImages && (
					<div className="mb-2 px-1">
						<StagingCards images={pendingImages} onRemove={onRemoveImage} size={cardSize} conversation={conversation} />
					</div>
				)}
				<div className={cn('flex items-end gap-2', conversation ? cn('min-h-9 items-center', !voiceMode && 'pl-3.5') : pill && !bar && 'pl-3')}>
					{!conversation && voiceToggle}
					{bar && voiceMode ? (
						<HoldToTalk
							onSend={submit}
							onInsert={editVoiceText}
							onHint={setVoiceHint}
							glossary={bar.glossary}
							locale={dictationLocale}
							captureAudio={captureAudio}
							dictationAudioThread={dictationAudioThread}
							disabled={streaming}
							round={conversation}
						/>
					) : (
						<textarea
							ref={taRef}
							rows={1}
							className={cn(field, conversation && 'placeholder:text-faint-foreground')}
							placeholder={placeholder}
							value={value}
							onChange={(e) => {
								dictatedAudio.current = null;
								setValue(e.target.value);
							}}
							onKeyDown={onKeyDown}
						/>
					)}
					{conversation && voiceToggle}
					{mic}
					{/* Both keys are up while the reply streams (docs/72): Stop cuts it
					    off, Send says the next thing into it without cutting anything
					    off. Neither stands in for the other, so neither replaces the
					    other on the row. */}
					{showPillKeys && (
						<>
							{streaming && (
								<Button variant="ghost" size="composer" aria-label={t('chat.composer.stop')} onClick={onStop} className={conversation ? softKey : stopInk}>
									<IconStop size={16} />
								</Button>
							)}
							<Button variant={conversation ? 'ghost' : undefined} size="composer" aria-label={t('chat.composer.send')} onClick={send} disabled={!canSend} className={conversation ? softKey : 'shrink-0'}>
								<IconSend size={17} />
							</Button>
						</>
					)}
					{!pill && streaming && (
						<>
							<Button
								variant="ghost"
								size="composer-sm"
								aria-label={t('chat.composer.stop')}
								onClick={onStop}
								className={`${stopInk} mb-0.5`}
							>
								<IconStop size={12} />
							</Button>
							<Button
								size="composer-sm"
								aria-label={t('chat.composer.send')}
								onClick={send}
								disabled={!canSend}
								className="mb-0.5 shrink-0"
							>
								<IconSend size={12} />
							</Button>
						</>
					)}
				</div>
			</div>
			{hint && <div className="px-1 text-[12px] leading-snug text-amber-600">{hint}</div>}
			{voiceHint && <div className="px-1 text-[12px] leading-snug text-amber-600">{voiceHint}</div>}
		</div>
	);
}
