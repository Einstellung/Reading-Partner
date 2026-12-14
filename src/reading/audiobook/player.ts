import { AbortError, throwIfAborted } from "../../platform/app/abort";
import { hasNativeSpeech } from "../../platform/app/platform";
import {
  createNativeSpeakSentence,
  prepareTextForSpeech,
  type NativeTtsBridge,
} from "./native-tts";
import type { AudiobookCursor, AudiobookLecture } from "./types";

export type AudiobookPlaybackRate = 1 | 1.2 | 1.5;
export type SpeakSentence = (text: string, rate: AudiobookPlaybackRate, signal: AbortSignal) => Promise<void>;

interface SpeakerOptions {
  nativeSpeakSentence?: SpeakSentence;
  nativeBridge?: NativeTtsBridge;
  hasNativeSpeech?: () => boolean;
  silent?: boolean;
}

export interface AudiobookPlayerOptions extends SpeakerOptions {
  lecture?: AudiobookLecture;
  rate?: AudiobookPlaybackRate;
  speakSentence?: SpeakSentence;
}

export interface AudiobookPlayerSnapshot {
  readonly lecture: AudiobookLecture | null;
  readonly cursor: Readonly<AudiobookCursor>;
  readonly rate: AudiobookPlaybackRate;
  /** Waiting keeps the intent to play while the current act is being prepared. */
  readonly status: "idle" | "playing" | "paused" | "waiting" | "finished" | "error";
  readonly isNarrating: boolean;
  readonly error: string | null;
}

type PlaybackState = Omit<AudiobookPlayerSnapshot, "isNarrating">;

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

export function estimateSpeechDurationMs(text: string, rate: AudiobookPlaybackRate = 1): number {
  const characters = text.match(CJK)?.length ?? 0;
  const words = text.replace(CJK, " ").match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
  return Math.round(Math.max(350, characters * 240 + words * 330) / rate);
}

export function createCadenceSpeaker(): SpeakSentence {
  return (text, rate, signal) =>
    new Promise<void>((resolve, reject) => {
      throwIfAborted(signal);
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, estimateSpeechDurationMs(text, rate));
      function abort(): void {
        clearTimeout(timer);
        reject(new AbortError());
      }
      signal.addEventListener("abort", abort, { once: true });
    });
}

function speakWithSynthesis(
  synthesis: SpeechSynthesis,
  utterance: SpeechSynthesisUtterance,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    function cleanup(): void {
      signal.removeEventListener("abort", abort);
      utterance.onend = null;
      utterance.onerror = null;
    }
    function abort(): void {
      cleanup();
      reject(new AbortError());
      synthesis.cancel();
    }
    utterance.onend = () => {
      cleanup();
      resolve();
    };
    utterance.onerror = (event) => {
      cleanup();
      reject(new Error(event.error));
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      synthesis.speak(utterance);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export function createDefaultSpeakSentence(options: SpeakerOptions = {}): SpeakSentence {
  const cadence = createCadenceSpeaker();
  if (options.silent || import.meta.env?.VITE_DEMO === "1") return cadence;
  if (options.nativeSpeakSentence) return options.nativeSpeakSentence;

  const checkNative = options.hasNativeSpeech ?? hasNativeSpeech;
  let nativeSpeak: SpeakSentence | null = null;

  return async (text, rate, signal) => {
    throwIfAborted(signal);
    if (checkNative()) {
      nativeSpeak ??= createNativeSpeakSentence(
        options.nativeBridge ? { bridge: options.nativeBridge } : {},
      );
      await nativeSpeak(text, rate, signal);
      return;
    }

    const prepared = prepareTextForSpeech(text);
    if (!prepared) return;

    const synthesis = globalThis.speechSynthesis;
    const Utterance = globalThis.SpeechSynthesisUtterance;
    if (synthesis && typeof Utterance === "function") {
      try {
        const utterance = new Utterance(prepared);
        utterance.rate = rate;
        await speakWithSynthesis(synthesis, utterance, signal);
        return;
      } catch {
        throwIfAborted(signal);
      }
    }
    await cadence(prepared, rate, signal);
  };
}

function boundedIndex(index: number, length: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(Math.floor(index), length - 1));
}

function fitCursor(lecture: AudiobookLecture | null, cursor: Readonly<AudiobookCursor>): AudiobookCursor {
  const actIndex = boundedIndex(cursor.actIndex, lecture?.acts.length ?? 0);
  return {
    actIndex,
    sentenceIndex: boundedIndex(cursor.sentenceIndex, lecture?.acts[actIndex]?.sentences.length ?? 0),
    updatedAt: cursor.updatedAt,
  };
}

interface ActiveSpeech {
  controller: AbortController;
  sentenceId: string;
  text: string;
}

export class AudiobookPlayer {
  private snapshot: AudiobookPlayerSnapshot;
  private readonly speakSentence: SpeakSentence;
  private readonly listeners = new Set<(snapshot: AudiobookPlayerSnapshot) => void>();
  private activeSpeech?: ActiveSpeech;
  private resumeAt?: AudiobookCursor;
  private disposed = false;

  constructor(options: AudiobookPlayerOptions = {}) {
    const lecture = options.lecture ?? null;
    this.speakSentence = options.speakSentence ?? createDefaultSpeakSentence(options);
    this.snapshot = {
      lecture,
      cursor: fitCursor(lecture, lecture?.cursor ?? { actIndex: 0, sentenceIndex: 0, updatedAt: 0 }),
      rate: options.rate ?? 1,
      status: "idle",
      isNarrating: false,
      error: null,
    };
  }

  get isNarrating(): boolean {
    return this.snapshot.isNarrating;
  }

  getSnapshot = (): AudiobookPlayerSnapshot => this.snapshot;

  subscribe = (fn: (snapshot: AudiobookPlayerSnapshot) => void): (() => void) => {
    if (this.disposed) return () => {};
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  subscribeNarrating = (fn: (isNarrating: boolean) => void): (() => void) => {
    let previous = this.isNarrating;
    return this.subscribe(({ isNarrating: current }) => {
      if (current === previous) return;
      previous = current;
      fn(current);
    });
  };

  play(): void {
    if (this.disposed || this.isNarrating) return;
    const cursor = this.snapshot.status === "finished"
      ? { actIndex: 0, sentenceIndex: 0, updatedAt: Date.now() }
      : this.snapshot.cursor;
    this.playCurrent({ ...this.snapshot, cursor });
  }

  pause(): void {
    if (this.disposed || this.snapshot.status === "paused") return;
    this.cancelSpeech();
    this.publish({ ...this.snapshot, status: "paused", error: null });
  }

  seekToSentence(actIndex: number, sentenceIndex: number): void {
    if (this.disposed) return;
    const cursor = fitCursor(this.snapshot.lecture, { actIndex, sentenceIndex, updatedAt: Date.now() });
    const next = { ...this.snapshot, cursor };
    if (this.wantsPlayback()) {
      this.playCurrent(next);
    } else {
      this.publish({ ...next, status: "paused", error: null });
    }
  }

  seekToAct(actIndex: number): void {
    this.seekToSentence(actIndex, 0);
  }

  setRate(rate: AudiobookPlaybackRate): void {
    if (this.disposed || this.snapshot.rate === rate) return;
    const next = { ...this.snapshot, rate };
    if (this.isNarrating) {
      this.playCurrent(next);
    } else {
      this.publish(next);
    }
  }

  interruptForQa(): AudiobookCursor {
    const cursor = { ...this.snapshot.cursor };
    if (!this.disposed) {
      this.resumeAt = cursor;
      this.pause();
    }
    return { ...cursor };
  }

  resumeAfterQa(): void {
    if (this.disposed || !this.resumeAt) return;
    const cursor = this.resumeAt;
    this.resumeAt = undefined;
    this.playCurrent({ ...this.snapshot, cursor });
  }

  setLecture(lecture: AudiobookLecture): void {
    if (this.disposed) return;
    const previous = this.snapshot.lecture;
    const sameBook = previous?.bookId === lecture.bookId;
    const cursor = sameBook ? this.snapshot.cursor : fitCursor(lecture, lecture.cursor);
    const next = { ...this.snapshot, lecture, cursor };
    if (previous && !sameBook) {
      this.cancelSpeech();
      this.resumeAt = undefined;
      this.publish({ ...next, status: "idle", error: null });
    } else if (this.wantsPlayback()) {
      this.playCurrent(next);
    } else {
      this.publish(next);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resumeAt = undefined;
    this.cancelSpeech();
    this.publish({ ...this.snapshot, status: "paused", error: null });
    this.listeners.clear();
  }

  private wantsPlayback(): boolean {
    return this.isNarrating || this.snapshot.status === "waiting";
  }

  private publish(state: PlaybackState): void {
    const next = { ...state, isNarrating: state.status === "playing" };
    this.snapshot = next;
    for (const listener of [...this.listeners]) {
      if (this.snapshot !== next) break;
      listener(next);
    }
  }

  private cancelSpeech(): void {
    const speech = this.activeSpeech;
    this.activeSpeech = undefined;
    speech?.controller.abort();
  }

  private playCurrent(state: PlaybackState): void {
    const { actIndex, sentenceIndex } = state.cursor;
    const act = state.lecture?.acts[actIndex];
    if (act?.status === "error") {
      this.cancelSpeech();
      this.publish({ ...state, status: "error", error: `Could not prepare "${act.title}".` });
      return;
    }

    const sentence = act?.status === "ready" ? act.sentences[sentenceIndex] : undefined;
    if (!sentence) {
      this.cancelSpeech();
      this.publish({ ...state, status: "waiting", error: null });
      return;
    }

    const playing = { ...state, status: "playing" as const, error: null };
    if (
      this.activeSpeech?.sentenceId === sentence.id &&
      this.activeSpeech.text === sentence.text &&
      this.snapshot.cursor.actIndex === actIndex &&
      this.snapshot.cursor.sentenceIndex === sentenceIndex &&
      this.snapshot.rate === state.rate
    ) {
      this.publish(playing);
      return;
    }

    this.cancelSpeech();
    const speech = { controller: new AbortController(), sentenceId: sentence.id, text: sentence.text };
    this.activeSpeech = speech;
    this.publish(playing);
    if (this.activeSpeech === speech) void this.speak(speech, state.rate);
  }

  private async speak(speech: ActiveSpeech, rate: AudiobookPlaybackRate): Promise<void> {
    try {
      await this.speakSentence(speech.text, rate, speech.controller.signal);
    } catch (error) {
      if (this.activeSpeech !== speech) return;
      this.activeSpeech = undefined;
      this.publish({
        ...this.snapshot,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    // A speaker can settle after cancellation. Only the active sentence can advance the cursor.
    if (this.activeSpeech !== speech) return;
    this.activeSpeech = undefined;
    const { lecture, cursor } = this.snapshot;
    const { actIndex, sentenceIndex } = cursor;
    if (lecture?.acts[actIndex]?.sentences[sentenceIndex + 1]) {
      this.playCurrent({ ...this.snapshot, cursor: { actIndex, sentenceIndex: sentenceIndex + 1, updatedAt: Date.now() } });
    } else if (lecture?.acts[actIndex + 1]) {
      this.playCurrent({ ...this.snapshot, cursor: { actIndex: actIndex + 1, sentenceIndex: 0, updatedAt: Date.now() } });
    } else {
      this.publish({ ...this.snapshot, status: "finished" });
    }
  }
}
