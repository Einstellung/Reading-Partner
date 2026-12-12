// Push-to-talk voice input on macOS 26+ (docs/15, docs/1021). Hold to dictate
// on device via SpeechAnalyzer, release to insert the raw transcript into the
// composer for review (never auto-sent, no cloud STT or LLM cleanup).
//
// Gesture: pointerdown starts, releasing anywhere stops. If the pointer leaves
// the button first, releasing cancels (a slide-off "never mind"); Escape cancels
// too. No pointer capture — a window pointerup catches releases outside the
// button, which keeps the leave/enter cancel gesture working.
//
// The gesture's states and its races live in ai/voice/press-machine.ts; what is
// left here is pointer binding, the elapsed timer and JSX.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { IconMic } from '../../base/icons';
import {
	INITIAL_PRESS_STATE,
	beginPress,
	errMsg,
	nativeDictation,
	pressReducer,
	releaseDictationMicrophone,
	releasesOnUnmount,
	type PressEffect,
	type PressEvent,
	type PressState,
} from '../../../../ai/voice';
import type { DictationLocale } from '../../../../platform/app/settings';

export function MicButton({
	onInsert,
	glossary,
	locale,
	captureAudio,
	dictationAudioThread,
	onHint,
	size = 'lg',
	conversation = false,
	disabled = false,
}: {
	onInsert(text: string, audioWavBase64?: string): void;
	glossary: string;
	locale?: DictationLocale;
	captureAudio?(): Promise<boolean>;
	dictationAudioThread?: string;
	// Surface a one-line hint/error to the composer (amber row); null clears it.
	onHint(message: string | null): void;
	size?: 'sm' | 'lg';
	// The conversation page's composer (Composer `conversation`): soft round
	// keys on a borderless field, so the mic takes the same quiet ink and soft
	// fills as the keys beside it instead of the bordered composer's greys.
	conversation?: boolean;
	disabled?: boolean;
}) {
	const [state, setState] = useState<PressState>(INITIAL_PRESS_STATE);
	const [elapsed, setElapsed] = useState(0);

	// The machine's state as the async steps see it, and a dispatch the window
	// listeners and the unmount cleanup can reach with today's callbacks.
	const stateRef = useRef(state);
	const dispatchRef = useRef<(event: PressEvent, audioWavBase64?: string) => void>(() => {});
	const sourceRef = useRef<ReturnType<typeof nativeDictation>>(null);
	const audioAllowed = useRef(false);
	const heldRef = useRef(false);

	const dispatch = (event: PressEvent, audioWavBase64?: string) => {
		if (event.type === 'unmount' && stateRef.current.status === 'transcribing') sourceRef.current = null;
		const { effects, ...next } = pressReducer(stateRef.current, event);
		stateRef.current = next;
		setState(next);
		for (const effect of effects) runEffect(effect, audioWavBase64);
	};
	dispatchRef.current = dispatch;

	function runEffect(effect: PressEffect, audioWavBase64?: string) {
		switch (effect.type) {
			case 'hint':
				onHint(effect.message);
				return;
			case 'insert':
				if (audioWavBase64 && captureAudio) onInsert(effect.text, audioWavBase64);
				else onInsert(effect.text);
				return;
			case 'cancel':
				void sourceRef.current?.cancel().catch(() => {});
				sourceRef.current = null;
				return;
			case 'begin':
				void arm();
				return;
			case 'transcribe':
				void collect();
				return;
		}
	}

	async function arm() {
		heldRef.current = true;
		audioAllowed.current = !!captureAudio;
		const contextualStrings = glossary
			? glossary
					.split(/[;\n]+/)
					.map((s) => s.trim())
					.filter(Boolean)
			: undefined;
		const source = nativeDictation({
			locale,
			captureAudio: captureAudio?.(),
			contextualStrings: contextualStrings && contextualStrings.length > 0 ? contextualStrings : undefined,
		});
		if (!source) {
			dispatch({ type: 'failed', message: 'This device cannot dictate.' });
			return;
		}
		sourceRef.current = source;

		const outcome = await beginPress({
			aborted: () => stateRef.current.status === 'aborting',
			startRecording: () => source.start(() => {}),
		});
		if (sourceRef.current !== source) return;
		if (outcome.type === 'failed') {
			sourceRef.current = null;
			dispatchRef.current(outcome);
			return;
		}
		dispatchRef.current({ type: 'started' });
	}

	async function collect() {
		const source = sourceRef.current;
		if (!source) {
			dispatch({ type: 'failed', message: null });
			return;
		}
		try {
			const result = await source.stopWithAudio();
			if (sourceRef.current !== source) return;
			sourceRef.current = null;
			dispatchRef.current(
				{ type: 'transcribed', text: result.transcript },
				audioAllowed.current ? result.audioWavBase64 : undefined,
			);
		} catch (e) {
			if (sourceRef.current !== source) return;
			sourceRef.current = null;
			dispatchRef.current({ type: 'failed', message: errMsg(e) });
		}
	}

	// A change in the draft, attachments or thread during a press
	// invalidates the audio even if the context then switches back.
	useLayoutEffect(() => {
		audioAllowed.current = false;
	}, [captureAudio, dictationAudioThread]);

	// Cancel a live recording if the component unmounts mid-press, and release the
	// microphone if a hold ever opened it.
	useEffect(
		() => () => {
			dispatchRef.current({ type: 'unmount' });
			if (releasesOnUnmount(heldRef.current)) void releaseDictationMicrophone();
		},
		[],
	);

	// While arming or recording, a release anywhere or Escape ends the gesture.
	useEffect(() => {
		if (state.status !== 'arming' && state.status !== 'recording') return;
		const onUp = () => dispatchRef.current({ type: 'up' });
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') dispatchRef.current({ type: 'escape' });
		};
		window.addEventListener('pointerup', onUp);
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('keydown', onKey);
		};
	}, [state.status]);

	// Elapsed seconds, restarted by each recording.
	useEffect(() => {
		if (state.status !== 'recording') return;
		const startedAt = Date.now();
		setElapsed(0);
		const timer = window.setInterval(() => setElapsed(Date.now() - startedAt), 200);
		return () => window.clearInterval(timer);
	}, [state.status]);

	function onPointerDown(e: React.PointerEvent) {
		if (disabled || stateRef.current.status !== 'idle') return;
		e.preventDefault(); // keep composer focus; don't start a text selection
		dispatch({ type: 'down' });
	}

	const { status, cancelArmed } = state;
	const dim = (size === 'lg' ? 'h-9 w-9' : 'h-7 w-7') + ' coarse:h-11 coarse:w-11';
	const seconds = Math.floor(elapsed / 1000);

	const btnClass = cn(
		'flex shrink-0 items-center justify-center rounded-full transition-colors',
		dim,
		conversation
			? status === 'recording'
				? cancelArmed
					? 'bg-muted text-muted-foreground'
					: 'bg-red-500/10 text-red-600'
				: 'text-muted-foreground can-hover:hover:bg-foreground/5 disabled:opacity-40'
			: status === 'recording'
				? cancelArmed
					? 'bg-muted-strong text-neutral-500'
					: 'bg-red-50 text-red-600'
				: 'text-neutral-400 can-hover:hover:bg-accent can-hover:hover:text-neutral-600 disabled:opacity-40',
	);
	const quiet = conversation ? 'text-faint-foreground' : 'text-neutral-400';

	return (
		<>
			{status === 'recording' && (
				<span
					className={cn('shrink-0 select-none text-xs tabular-nums', cancelArmed ? quiet : 'text-red-600')}
				>
					{cancelArmed ? 'Release to cancel' : `${seconds}s`}
				</span>
			)}
			{status === 'transcribing' && (
				<span className={cn('shrink-0 select-none text-xs', quiet)}>Transcribing…</span>
			)}
			<button
				type="button"
				aria-label={status === 'recording' ? 'Recording — release to send' : 'Hold to talk'}
				title="Hold to talk"
				disabled={disabled || status === 'transcribing'}
				onPointerDown={onPointerDown}
				onPointerUp={() => dispatch({ type: 'up' })}
				onPointerLeave={() => dispatch({ type: 'leave' })}
				onPointerEnter={() => dispatch({ type: 'enter' })}
				onContextMenu={(e) => e.preventDefault()}
				className={btnClass}
			>
				{status === 'recording' ? (
					<span
						className={
							'block rounded-full ' +
							(size === 'lg' ? 'h-2.5 w-2.5' : 'h-2 w-2') +
							(cancelArmed ? ' bg-neutral-400' : ' animate-pulse bg-red-500')
						}
					/>
				) : status === 'transcribing' ? (
					<span
						className={
							'animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-500 ' +
							(size === 'lg' ? 'h-4 w-4' : 'h-3.5 w-3.5')
						}
					/>
				) : (
					<IconMic size={size === 'lg' ? 17 : 15} />
				)}
			</button>
		</>
	);
}
