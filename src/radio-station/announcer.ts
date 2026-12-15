import { AbortError } from "../platform/app/abort";
import { hasPlayheadLongSpeech } from "../platform/app/platform";
import { voiceArbiter, type VoiceArbiter, type VoiceLease } from "../voice/arbiter";
import {
  createLongSpeechSession,
  type LongSpeechBridge,
  type LongSpeechClock,
  type LongSpeechSession,
  type PlayheadSnapshot,
  type QueuedSpeechSegment,
} from "../voice/long-speech";
import {
  createNativeSpeakSentence,
  type NativeTtsBridge,
  type PlaybackRate,
  type SpeakSentenceFn,
} from "../voice/playback";
import type {
  AnnouncerEvent,
  AnnouncerStatus,
  Program,
  StationSnapshot,
  UtteranceOutcome,
} from "./types";

export interface AnnouncerOptions {
  arbiter?: VoiceArbiter;
  speakSentence?: SpeakSentenceFn;
  bridge?: NativeTtsBridge;
  longSpeechBridge?: LongSpeechBridge;
  longSpeechClock?: LongSpeechClock;
  useLongSpeech?: boolean;
  syncNowPlaying?: boolean;
  startupTimeoutMs?: number;
  onEvent?: (event: AnnouncerEvent) => void;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function buildSnapshot(
  program: Program | null,
  status: AnnouncerStatus,
  index: number,
  rate: PlaybackRate,
  duplex: boolean,
  error: string | null,
  playhead: PlayheadSnapshot | null,
): StationSnapshot {
  const currentSegment = program ? program.segmentAt(index) : null;
  const totalSegments = program ? program.totalSegments() : null;
  const playing = status === "playing";
  return {
    programId: program?.id ?? null,
    title: program?.title ?? null,
    subtitle: program?.subtitle ?? null,
    roleKind: program?.role.kind ?? null,
    status,
    playing,
    duplex,
    rate,
    segmentIndex: index,
    totalSegments,
    currentSegment,
    error,
    playhead,
    nowPlaying: program
      ? {
          programId: program.id,
          title: program.title,
          ...(program.subtitle ? { subtitle: program.subtitle } : {}),
          playing,
          rate,
          segmentIndex: index,
          totalSegments,
        }
      : null,
  };
}

function collectProgramSegments(program: Program): {
  segments: QueuedSpeechSegment[];
  closed: boolean;
} {
  const segments: QueuedSpeechSegment[] = [];
  for (let i = 0; ; i += 1) {
    const seg = program.segmentAt(i);
    if (!seg) break;
    segments.push({ id: seg.id, spokenText: seg.text });
  }
  return { segments, closed: program.totalSegments() !== null };
}

/**
 * Drives one loaded `Program` through `VoiceArbiter` and either `LongSpeechSession`
 * (native batch pipeline with lock-screen & playhead timing) or `SpeakSentenceFn`,
 * tracking cursor state, streaming availability, and call-in interruptions.
 */
export class Announcer {
  private readonly arbiter: VoiceArbiter;
  private readonly speakSentence: SpeakSentenceFn;
  private readonly longSpeech: LongSpeechSession | null;
  private readonly syncNowPlaying: boolean;
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(event: AnnouncerEvent) => void>();

  private program: Program | null = null;
  private status: AnnouncerStatus = "idle";
  private index = 0;
  private rate: PlaybackRate = 1;
  private duplex = false;
  private error: string | null = null;
  private playhead: PlayheadSnapshot | null = null;
  private lease: VoiceLease | null = null;
  private resumeIndex: number | null = null;
  private activeAbort: AbortController | null = null;
  private activeUtteranceAbort: AbortController | null = null;
  private programUnsub: (() => void) | null = null;
  private longSpeechUnsub: (() => void) | null = null;
  private runToken = 0;
  private utteranceToken = 0;
  private disposed = false;
  private snapshot: StationSnapshot;

  constructor(options: AnnouncerOptions = {}) {
    this.arbiter = options.arbiter ?? voiceArbiter;
    this.syncNowPlaying = options.syncNowPlaying ?? true;
    this.speakSentence =
      options.speakSentence ??
      createNativeSpeakSentence({
        bridge: options.bridge,
        startupTimeoutMs: options.startupTimeoutMs,
      });

    const enableLongSpeech =
      options.useLongSpeech ??
      (Boolean(options.longSpeechBridge) || (!options.speakSentence && !options.bridge && hasPlayheadLongSpeech()));

    if (enableLongSpeech) {
      this.longSpeech = createLongSpeechSession({
        bridge: options.longSpeechBridge,
        clock: options.longSpeechClock,
        startupTimeoutMs: options.startupTimeoutMs,
        onSegmentStart: (idx) => {
          if (this.disposed || !this.program) return;
          this.index = idx;
          this.status = "playing";
          this.error = null;
          this.playhead = this.longSpeech!.getSnapshot();
          this.publish();
          const segment = this.program.segmentAt(idx);
          if (segment) {
            this.emitEvent({
              kind: "segment-start",
              programId: this.program.id,
              index: idx,
              segment,
            });
          }
          this.pushNowPlayingMeta();
        },
        onSegmentEnd: (idx) => {
          if (this.disposed || !this.program) return;
          const segment = this.program.segmentAt(idx);
          if (segment) {
            this.emitEvent({
              kind: "segment-end",
              programId: this.program.id,
              index: idx,
              segment,
            });
          }
        },
        onWaiting: (nextIdx) => {
          if (this.disposed || !this.program) return;
          this.index = nextIdx;
          this.status = "waiting";
          this.error = null;
          this.playhead = this.longSpeech!.getSnapshot();
          this.publish();
          this.pushNowPlayingMeta();
        },
        onFinished: () => {
          if (this.disposed || !this.program) return;
          this.index = this.program.totalSegments() ?? this.index;
          this.status = "finished";
          this.error = null;
          this.playhead = this.longSpeech!.getSnapshot();
          this.releaseLease();
          this.publish();
          this.pushNowPlayingMeta();
        },
        onRemote: (action) => {
          if (this.disposed || !this.program) return;
          switch (action) {
            case "play":
              void this.play();
              return;
            case "pause":
              void this.pause();
              return;
            case "toggle":
              void (this.status === "playing" ? this.pause() : this.play());
              return;
            case "next":
              void this.seek(this.index + 1);
              return;
            case "previous":
              void this.seek(Math.max(0, this.index - 1));
              return;
          }
        },
        onInterruption: (state, shouldResume) => {
          if (this.disposed || !this.program) return;
          if (state === "began") {
            this.runToken += 1;
            const programId = this.program.id;
            const at = this.index;
            this.status = "paused";
            this.error = null;
            this.playhead = this.longSpeech!.getSnapshot();
            this.releaseLease();
            this.publish();
            this.emitEvent({
              kind: "interrupted",
              programId,
              index: at,
              reason: "preempted",
            });
            this.pushNowPlayingMeta();
          } else if (state === "ended" && shouldResume) {
            void this.play();
          }
        },
        onRoutePause: () => {
          if (this.disposed || !this.program) return;
          this.runToken += 1;
          this.status = "paused";
          this.error = null;
          this.playhead = this.longSpeech!.getSnapshot();
          this.releaseLease();
          this.publish();
          this.pushNowPlayingMeta();
        },
      });
      this.longSpeechUnsub = this.longSpeech.subscribe(() => {
        if (this.disposed) return;
        const snap = this.longSpeech!.getSnapshot();
        const prevDur = this.playhead?.durationMs;
        this.playhead = snap;
        if (snap.status === "error" && this.status !== "error") {
          this.status = "error";
          this.error = snap.error;
          this.releaseLease();
          this.pushNowPlayingMeta();
        } else if (snap.status === "playing" && snap.durationMs !== null && snap.durationMs !== prevDur) {
          this.pushNowPlayingMeta();
        }
        this.publish();
      });
    } else {
      this.longSpeech = null;
    }

    if (options.onEvent) this.eventListeners.add(options.onEvent);
    this.snapshot = buildSnapshot(null, "idle", 0, 1, false, null, null);
  }

  getSnapshot = (): StationSnapshot => this.snapshot;

  subscribe = (fn: () => void): (() => void) => {
    if (this.disposed) return () => {};
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  subscribeEvents = (fn: (event: AnnouncerEvent) => void): (() => void) => {
    if (this.disposed) return () => {};
    this.eventListeners.add(fn);
    return () => {
      this.eventListeners.delete(fn);
    };
  };

  load(program: Program, startIndex = 0): void {
    if (this.disposed) return;
    this.cancelInFlight();
    this.programUnsub?.();
    this.programUnsub = null;
    this.releaseLease();

    this.program = program;
    this.index = Math.max(0, Math.floor(Number.isFinite(startIndex) ? startIndex : 0));
    this.rate = program.role.voice.rate;
    this.status = "idle";
    this.error = null;
    this.resumeIndex = null;

    if (program.subscribe) {
      this.programUnsub = program.subscribe(() => {
        if (this.disposed || this.program !== program) return;
        if (this.status === "waiting" && program.segmentAt(this.index)) {
          void this.play();
        } else if (this.longSpeech && this.status === "playing") {
          const { segments, closed } = collectProgramSegments(program);
          void this.longSpeech.append(segments, { closed });
          this.publish();
        } else {
          this.publish();
        }
      });
    }
    this.publish();
    this.pushNowPlayingMeta();
  }

  async play(): Promise<void> {
    await this.playInternal(false);
  }

  private async playInternal(restart: boolean): Promise<void> {
    if (this.disposed || !this.program) return;
    if (this.longSpeech) {
      if (!restart && this.status === "playing" && this.longSpeech.getSnapshot().status === "playing") {
        return;
      }
      if (this.status === "finished") {
        this.index = 0;
      }
      const token = ++this.runToken;
      const lease = await this.ensureLease(token);
      if (!lease || this.disposed || token !== this.runToken || !this.program) return;
      const { segments, closed } = collectProgramSegments(this.program);
      await this.longSpeech.start(segments, this.index, this.rate, { closed });
      this.pushNowPlayingMeta();
      return;
    }

    if (this.status === "playing" && this.activeAbort) return;
    if (this.status === "finished") {
      this.index = 0;
    }

    const token = ++this.runToken;
    const lease = await this.ensureLease(token);
    if (!lease || this.disposed || token !== this.runToken) return;

    void this.pump(token);
  }

  async pause(): Promise<void> {
    if (this.disposed) return;
    this.cancelInFlight();
    this.resumeIndex = null;
    if (this.longSpeech) {
      await this.longSpeech.pause();
    }
    this.releaseLease();
    if (this.program) {
      this.status = "paused";
      this.error = null;
    } else {
      this.status = "idle";
    }
    this.publish();
    this.pushNowPlayingMeta();
  }

  async seek(nextIndex: number): Promise<void> {
    if (this.disposed || !this.program) return;
    const wasActive = this.status === "playing" || this.status === "waiting";
    const total = this.program.totalSegments();
    const bounded = Math.max(0, Math.floor(Number.isFinite(nextIndex) ? nextIndex : 0));
    this.index = total !== null && total > 0 ? Math.min(bounded, total - 1) : bounded;
    this.resumeIndex = null;
    this.runToken += 1;
    this.activeAbort?.abort(new AbortError());
    this.activeAbort = null;

    if (wasActive) {
      await this.playInternal(true);
    } else {
      if (this.status === "finished") this.status = "paused";
      this.publish();
      this.pushNowPlayingMeta();
    }
  }

  async setRate(nextRate: PlaybackRate): Promise<void> {
    if (this.disposed || this.rate === nextRate) return;
    this.rate = nextRate;
    if (this.longSpeech) {
      if (this.status === "playing" || this.status === "waiting") {
        await this.playInternal(true);
      } else {
        this.publish();
        this.pushNowPlayingMeta();
      }
      return;
    }

    if (this.status === "playing") {
      this.runToken += 1;
      this.activeAbort?.abort(new AbortError());
      this.activeAbort = null;
      await this.play();
    } else {
      this.publish();
    }
  }

  async setDuplex(enabled: boolean): Promise<void> {
    if (this.disposed || this.duplex === enabled) return;
    this.duplex = enabled;
    if (this.lease?.active) {
      await this.lease.upgrade(enabled ? "duplex" : "playback");
    }
    this.publish();
  }

  async submitUtterance(text: string): Promise<UtteranceOutcome | null> {
    const trimmed = text.trim();
    const program = this.program;
    if (this.disposed || !program?.role.onUtterance || !trimmed) return null;

    const interruptedAt = this.index;
    const segmentId = program.segmentAt(interruptedAt)?.id ?? "";
    this.resumeIndex = interruptedAt;

    this.runToken += 1;
    this.activeAbort?.abort(new AbortError());
    this.activeAbort = null;
    const uToken = ++this.utteranceToken;
    this.activeUtteranceAbort?.abort(new AbortError());
    const uAbort = new AbortController();
    this.activeUtteranceAbort = uAbort;
    if (this.longSpeech) {
      await this.longSpeech.pause();
      if (this.disposed || uToken !== this.utteranceToken || this.program !== program) {
        return null;
      }
    }

    this.status = "interrupted";
    this.error = null;
    this.publish();
    this.emitEvent({
      kind: "interrupted",
      programId: program.id,
      index: interruptedAt,
      reason: "utterance",
    });

    try {
      const outcome = await program.role.onUtterance(
        trimmed,
        { segmentId, index: interruptedAt },
        uAbort.signal,
      );
      if (this.disposed || uToken !== this.utteranceToken || this.program !== program) {
        return null;
      }

      if (outcome.reply?.trim()) {
        const lease = await this.ensureLease(this.runToken);
        if (lease && !this.disposed && uToken === this.utteranceToken) {
          await this.speakSentence(outcome.reply.trim(), this.rate, uAbort.signal);
        }
      }

      if (this.disposed || uToken !== this.utteranceToken || this.program !== program) {
        return null;
      }

      const anchor = this.resumeIndex ?? interruptedAt;
      this.resumeIndex = null;

      switch (outcome.action) {
        case "resume": {
          this.index = anchor;
          await this.play();
          break;
        }
        case "skip": {
          this.index = anchor + 1;
          await this.play();
          break;
        }
        case "pause": {
          this.index = anchor;
          this.status = "paused";
          this.releaseLease();
          this.publish();
          break;
        }
        case "stop": {
          await this.stop();
          break;
        }
      }
      return outcome;
    } catch (err) {
      if (isAbortError(err) || uToken !== this.utteranceToken || this.disposed) {
        return null;
      }
      this.status = "error";
      this.error = err instanceof Error ? err.message : String(err);
      this.releaseLease();
      this.publish();
      throw err;
    } finally {
      if (this.activeUtteranceAbort === uAbort) {
        this.activeUtteranceAbort = null;
      }
    }
  }

  async stop(): Promise<void> {
    if (this.disposed) return;
    this.cancelInFlight();
    this.programUnsub?.();
    this.programUnsub = null;
    if (this.longSpeech) {
      await this.longSpeech.stop();
    }
    this.releaseLease();
    this.program = null;
    this.index = 0;
    this.resumeIndex = null;
    this.status = "idle";
    this.error = null;
    this.playhead = null;
    this.publish();
  }

  async syncFromNative(): Promise<void> {
    if (this.disposed || !this.longSpeech) return;
    await this.longSpeech.syncFromNative();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    await this.stop();
    this.longSpeechUnsub?.();
    this.longSpeechUnsub = null;
    await this.longSpeech?.dispose();
    this.disposed = true;
    this.listeners.clear();
    this.eventListeners.clear();
  }

  private cancelInFlight(): void {
    this.runToken += 1;
    this.utteranceToken += 1;
    this.activeAbort?.abort(new AbortError());
    this.activeAbort = null;
    this.activeUtteranceAbort?.abort(new AbortError());
    this.activeUtteranceAbort = null;
  }

  private releaseLease(): void {
    const held = this.lease;
    this.lease = null;
    void held?.release();
  }

  private async ensureLease(token: number): Promise<VoiceLease | null> {
    if (this.lease?.active) return this.lease;
    const acquired = await this.arbiter.acquire({
      owner: "radio",
      mode: this.duplex ? "duplex" : "playback",
      onPreempt: () => this.handlePreempt(),
    });
    if (!acquired) {
      if (token === this.runToken && !this.disposed) {
        this.status = "error";
        this.error = "Audio channel is busy.";
        this.publish();
      }
      return null;
    }
    if (this.disposed || token !== this.runToken) {
      await acquired.release();
      return null;
    }
    this.lease = acquired;
    return acquired;
  }

  private handlePreempt(): Promise<void> {
    this.cancelInFlight();
    this.lease = null;
    if (!this.program || this.disposed) {
      return Promise.resolve();
    }
    const programId = this.program.id;
    const at = this.index;
    const stopPromise = this.longSpeech ? this.longSpeech.pause() : Promise.resolve();
    this.status = "paused";
    this.error = null;
    this.publish();
    this.emitEvent({
      kind: "interrupted",
      programId,
      index: at,
      reason: "preempted",
    });
    this.pushNowPlayingMeta();
    return stopPromise;
  }

  private async pump(token: number): Promise<void> {
    while (!this.disposed && token === this.runToken && this.program) {
      const program = this.program;
      const segment = program.segmentAt(this.index);
      if (!segment) {
        const total = program.totalSegments();
        if (total !== null && this.index >= total) {
          this.status = "finished";
          this.error = null;
          this.releaseLease();
          this.publish();
          return;
        }
        this.status = "waiting";
        this.error = null;
        this.publish();
        return;
      }

      const effectiveRate = segment.voice?.rate ?? this.rate;
      this.status = "playing";
      this.error = null;
      this.publish();
      this.emitEvent({
        kind: "segment-start",
        programId: program.id,
        index: this.index,
        segment,
      });

      const controller = new AbortController();
      this.activeAbort = controller;
      try {
        await this.speakSentence(segment.text, effectiveRate, controller.signal);
      } catch (err) {
        if (this.activeAbort === controller) this.activeAbort = null;
        if (token !== this.runToken || this.disposed || isAbortError(err)) {
          return;
        }
        this.status = "error";
        this.error = err instanceof Error ? err.message : String(err);
        this.releaseLease();
        this.publish();
        return;
      }
      if (this.activeAbort === controller) this.activeAbort = null;
      if (token !== this.runToken || this.disposed) return;

      this.emitEvent({
        kind: "segment-end",
        programId: program.id,
        index: this.index,
        segment,
      });
      this.index += 1;
    }
  }

  private pushNowPlayingMeta(): void {
    if (!this.syncNowPlaying || !this.longSpeech || this.disposed) return;
    const snap = this.longSpeech.getSnapshot();
    const durationMs = snap.durationMs ?? undefined;
    void this.longSpeech.updateNowPlaying({
      title: this.program?.title ?? null,
      subtitle: this.program?.subtitle ?? null,
      playing: this.status === "playing",
      rate: this.rate,
      ...(durationMs !== undefined ? { durationMs } : {}),
    });
  }

  private emitEvent(event: AnnouncerEvent): void {
    for (const fn of [...this.eventListeners]) fn(event);
  }

  private publish(): void {
    const previousStatus = this.snapshot.status;
    const previousError = this.snapshot.error;
    const previousProgram = this.snapshot.programId;
    this.snapshot = buildSnapshot(
      this.program,
      this.status,
      this.index,
      this.rate,
      this.duplex,
      this.error,
      this.longSpeech ? this.playhead : null,
    );
    if (
      this.snapshot.status !== previousStatus ||
      this.snapshot.error !== previousError ||
      this.snapshot.programId !== previousProgram
    ) {
      this.emitEvent({
        kind: "status",
        programId: this.snapshot.programId,
        status: this.snapshot.status,
        error: this.snapshot.error,
      });
    }
    for (const fn of [...this.listeners]) fn();
  }
}

export function createAnnouncer(options?: AnnouncerOptions): Announcer {
  return new Announcer(options);
}
