import { AbortError, throwIfAborted } from "../../platform/app/abort";
import { hasNativeSpeech } from "../../platform/app/platform";
import {
  createLongSpeechSession,
  type LongSpeechBridge,
  type LongSpeechClock,
  type LongSpeechSession,
  type PlayheadSnapshot,
  type QueuedSpeechSegment,
} from "../../voice/long-speech";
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
  useLongSpeech?: boolean;
  longSpeechBridge?: LongSpeechBridge;
  longSpeechClock?: LongSpeechClock;
  canRemoteControl?: () => boolean;
}

export interface AudiobookPlayerSnapshot {
  readonly lecture: AudiobookLecture | null;
  readonly cursor: Readonly<AudiobookCursor>;
  readonly rate: AudiobookPlaybackRate;
  /** Waiting keeps the intent to play while the current act is being prepared. */
  readonly status: "idle" | "playing" | "paused" | "waiting" | "finished" | "error";
  readonly isNarrating: boolean;
  readonly error: string | null;
  readonly playhead: PlayheadSnapshot | null;
}

type PlaybackState = Omit<AudiobookPlayerSnapshot, "isNarrating">;

interface CursorBatchEntry {
  actIndex: number;
  sentenceIndex: number;
  actTitle: string;
}

function collectReadyBatch(
  lecture: AudiobookLecture | null,
  startActIndex = 0,
): {
  segments: QueuedSpeechSegment[];
  entries: CursorBatchEntry[];
  closed: boolean;
} {
  if (!lecture) return { segments: [], entries: [], closed: false };
  const segments: QueuedSpeechSegment[] = [];
  const entries: CursorBatchEntry[] = [];
  const boundedStart = Math.max(0, startActIndex);
  let closed = lecture.acts.length > 0 && boundedStart < lecture.acts.length;
  for (let actIndex = boundedStart; actIndex < lecture.acts.length; actIndex += 1) {
    const act = lecture.acts[actIndex]!;
    if (act.status !== "ready") {
      closed = false;
      break;
    }
    for (const [sentenceIndex, sentence] of act.sentences.entries()) {
      segments.push({
        id: `${act.id}:${sentence.id}`,
        spokenText: sentence.text,
      });
      entries.push({ actIndex, sentenceIndex, actTitle: act.title });
    }
  }
  return { segments, entries, closed };
}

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
  private readonly longSpeech: LongSpeechSession | null;
  private readonly listeners = new Set<(snapshot: AudiobookPlayerSnapshot) => void>();
  private activeSpeech?: ActiveSpeech;
  private resumeAt?: AudiobookCursor;
  private batchEntries: CursorBatchEntry[] = [];
  private batchOriginActIndex = 0;
  private batchClosed = false;
  private longSpeechUnsub?: () => void;
  private disposed = false;

  constructor(options: AudiobookPlayerOptions = {}) {
    const lecture = options.lecture ?? null;
    this.speakSentence = options.speakSentence ?? createDefaultSpeakSentence(options);
    const canRemote = options.canRemoteControl;
    const useLong = Boolean(options.useLongSpeech || options.longSpeechBridge);
    this.longSpeech = useLong
      ? createLongSpeechSession({
          bridge: options.longSpeechBridge,
          clock: options.longSpeechClock,
          onSegmentStart: (logicalIdx) => {
            if (this.disposed) return;
            const entry = this.batchEntries[logicalIdx];
            if (!entry) return;
            const cursor = {
              actIndex: entry.actIndex,
              sentenceIndex: entry.sentenceIndex,
              updatedAt: Date.now(),
            };
            this.publish({
              ...this.snapshot,
              cursor,
              status: "playing",
              error: null,
              playhead: this.longSpeech!.getSnapshot(),
            });
            this.syncNowPlaying(true, entry.actTitle);
          },
          onWaiting: () => {
            if (this.disposed) return;
            const lastEntry = this.batchEntries[this.batchEntries.length - 1];
            const totalActs = this.snapshot.lecture?.acts.length ?? 0;
            const nextCursor =
              lastEntry && lastEntry.actIndex + 1 < totalActs
                ? { actIndex: lastEntry.actIndex + 1, sentenceIndex: 0, updatedAt: Date.now() }
                : this.snapshot.cursor;
            this.publish({
              ...this.snapshot,
              cursor: nextCursor,
              status: "waiting",
              error: null,
              playhead: this.longSpeech!.getSnapshot(),
            });
            this.syncNowPlaying(false);
          },
          onFinished: () => {
            if (this.disposed) return;
            this.publish({
              ...this.snapshot,
              status: "finished",
              error: null,
              playhead: this.longSpeech!.getSnapshot(),
            });
            this.syncNowPlaying(false);
          },
          onRemote: (action) => {
            if (this.disposed) return;
            if (canRemote && !canRemote()) return;
            switch (action) {
              case "play":
                this.play();
                return;
              case "pause":
                this.pause();
                return;
              case "toggle":
                if (this.isNarrating) this.pause();
                else this.play();
                return;
              case "next": {
                const { lecture: current, cursor } = this.snapshot;
                if (!current) return;
                const curAct = current.acts[cursor.actIndex];
                if (curAct && cursor.sentenceIndex + 1 < curAct.sentences.length) {
                  this.seekToSentence(cursor.actIndex, cursor.sentenceIndex + 1);
                  return;
                }
                const nextAct = current.acts.findIndex(
                  (a, idx) => idx > cursor.actIndex && a.status === "ready" && a.sentences.length > 0,
                );
                if (nextAct >= 0) {
                  this.seekToAct(nextAct);
                }
                return;
              }
              case "previous": {
                const { lecture: current, cursor } = this.snapshot;
                if (!current) return;
                if (cursor.sentenceIndex > 0) {
                  this.seekToSentence(cursor.actIndex, cursor.sentenceIndex - 1);
                  return;
                }
                for (let idx = cursor.actIndex - 1; idx >= 0; idx -= 1) {
                  const act = current.acts[idx];
                  if (act && act.status === "ready" && act.sentences.length > 0) {
                    this.seekToSentence(idx, act.sentences.length - 1);
                    return;
                  }
                }
                return;
              }
            }
          },
          onInterruption: (state, shouldResume) => {
            if (this.disposed) return;
            if (state === "began") {
              this.publish({
                ...this.snapshot,
                status: "paused",
                error: null,
                playhead: this.longSpeech!.getSnapshot(),
              });
              this.syncNowPlaying(false);
            } else if (state === "ended" && shouldResume) {
              this.play();
            }
          },
          onRoutePause: () => {
            if (this.disposed) return;
            this.publish({
              ...this.snapshot,
              status: "paused",
              error: null,
              playhead: this.longSpeech!.getSnapshot(),
            });
            this.syncNowPlaying(false);
          },
        })
      : null;

    this.snapshot = {
      lecture,
      cursor: fitCursor(lecture, lecture?.cursor ?? { actIndex: 0, sentenceIndex: 0, updatedAt: 0 }),
      rate: options.rate ?? 1,
      status: "idle",
      isNarrating: false,
      error: null,
      playhead: this.longSpeech ? this.longSpeech.getSnapshot() : null,
    };

    if (this.longSpeech) {
      this.longSpeechUnsub = this.longSpeech.subscribe(() => {
        if (this.disposed || !this.longSpeech) return;
        const nextPlayhead = this.longSpeech.getSnapshot();
        if (nextPlayhead.status === "error" && this.snapshot.status !== "error") {
          this.publish({
            ...this.snapshot,
            status: "error",
            error: nextPlayhead.error,
            playhead: nextPlayhead,
          });
          this.syncNowPlaying(false);
          return;
        }
        if (nextPlayhead !== this.snapshot.playhead) {
          const prevDur = this.snapshot.playhead?.durationMs;
          this.publish({ ...this.snapshot, playhead: nextPlayhead });
          if (
            nextPlayhead.status === "playing" &&
            nextPlayhead.durationMs !== null &&
            nextPlayhead.durationMs !== prevDur
          ) {
            this.syncNowPlaying(true);
          }
        }
      });
    }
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
    this.pauseInternal(false);
  }

  private pauseInternal(hardStop: boolean): void {
    if (this.disposed || (!hardStop && this.snapshot.status === "paused")) return;
    this.cancelSpeech();
    if (this.longSpeech) {
      void this.longSpeech.pause(hardStop ? { hardStop: true } : undefined);
    }
    this.publish({ ...this.snapshot, status: "paused", error: null });
    this.syncNowPlaying(false);
  }

  async syncFromNative(): Promise<void> {
    if (this.disposed || !this.longSpeech) return;
    await this.longSpeech.syncFromNative();
  }

  clearNowPlaying(): void {
    if (this.disposed || !this.longSpeech) return;
    void this.longSpeech.updateNowPlaying({
      title: null,
      playing: false,
      rate: this.snapshot.rate,
    });
  }

  seekToSentence(actIndex: number, sentenceIndex: number): void {
    if (this.disposed) return;
    const cursor = fitCursor(this.snapshot.lecture, { actIndex, sentenceIndex, updatedAt: Date.now() });
    const next = { ...this.snapshot, cursor };
    if (this.wantsPlayback()) {
      this.playCurrent(next);
    } else {
      this.publish({ ...next, status: "paused", error: null });
      this.syncNowPlaying(false);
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
      this.pauseInternal(true);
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
      if (this.longSpeech) {
        void this.longSpeech.pause();
      }
      this.resumeAt = undefined;
      this.publish({ ...next, status: "idle", error: null });
    } else if (sameBook && this.longSpeech && this.isNarrating) {
      const batch = collectReadyBatch(lecture, this.batchOriginActIndex);
      const prefixMatches = this.batchEntries.every(
        (prev, i) =>
          batch.entries[i]?.actIndex === prev.actIndex &&
          batch.entries[i]?.sentenceIndex === prev.sentenceIndex,
      );
      if (!prefixMatches) {
        this.playCurrent(next);
        return;
      }
      const grew =
        batch.segments.length > this.batchEntries.length ||
        (!this.batchClosed && batch.closed);
      this.batchEntries = batch.entries;
      this.batchClosed = batch.closed;
      this.publish(next);
      if (grew) {
        void this.longSpeech.append(batch.segments, { closed: batch.closed }).catch(() => {});
      }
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
    this.longSpeechUnsub?.();
    this.longSpeechUnsub = undefined;
    void this.longSpeech?.dispose();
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

  private syncNowPlaying(playing: boolean, subtitleOverride?: string): void {
    if (!this.longSpeech || this.disposed) return;
    const { lecture, cursor, rate, playhead } = this.snapshot;
    if (!lecture) {
      void this.longSpeech.updateNowPlaying({ title: null, playing: false, rate });
      return;
    }
    const actTitle = subtitleOverride ?? lecture.acts[cursor.actIndex]?.title ?? null;
    void this.longSpeech.updateNowPlaying({
      title: lecture.bookTitle,
      subtitle: actTitle,
      playing,
      rate,
      ...(playhead?.durationMs ? { durationMs: playhead.durationMs } : {}),
    });
  }

  private playCurrent(state: PlaybackState): void {
    const { actIndex, sentenceIndex } = state.cursor;
    const act = state.lecture?.acts[actIndex];
    if (act?.status === "error") {
      this.cancelSpeech();
      void this.longSpeech?.pause();
      this.publish({ ...state, status: "error", error: `Could not prepare "${act.title}".` });
      this.syncNowPlaying(false);
      return;
    }

    const sentence = act?.status === "ready" ? act.sentences[sentenceIndex] : undefined;
    if (!sentence) {
      this.cancelSpeech();
      void this.longSpeech?.pause();
      this.publish({ ...state, status: "waiting", error: null });
      this.syncNowPlaying(false);
      return;
    }

    if (this.longSpeech) {
      const batch = collectReadyBatch(state.lecture, actIndex);
      const startIdx = batch.entries.findIndex(
        (entry) => entry.actIndex === actIndex && entry.sentenceIndex === sentenceIndex,
      );
      if (startIdx < 0) {
        void this.longSpeech.pause();
        this.publish({ ...state, status: "waiting", error: null });
        this.syncNowPlaying(false);
        return;
      }
      this.batchOriginActIndex = actIndex;
      this.batchEntries = batch.entries;
      this.batchClosed = batch.closed;
      this.publish({ ...state, status: "playing", error: null });
      this.syncNowPlaying(true, batch.entries[startIdx]?.actTitle);
      void this.longSpeech
        .start(batch.segments, startIdx, state.rate, { closed: batch.closed })
        .catch(() => {});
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
