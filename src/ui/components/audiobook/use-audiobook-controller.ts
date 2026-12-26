import { useLayoutEffect, useRef, useState } from "react";
import {
  appendPinnedQa,
  askAudiobookQuestion,
  AUDIOBOOK_TOOL_PROMPT,
  audiobookFile,
  AudiobookPlayer,
  buildAudiobookTools,
  classifyAudiobookUtterance,
  createDefaultSpeakSentence,
  createNativeSpeechStream,
  createSentenceSpeechStream,
  loadAudiobookLecture,
  startAudiobookGeneration,
  summarizeQaForPin,
  toggleSentenceStar,
  updateAudiobookCursor,
  type AudiobookLecture,
  type AudiobookPlayerSnapshot,
  type AudiobookQaTurn,
  type AudiobookQuestionInput,
  type SpeechStream,
} from "../../../reading/audiobook";
import {
  hasNativeSpeech,
  hasPlayheadLongSpeech,
} from "../../../platform/app/platform";
import { registerPullRoute } from "../../../platform/sync/pull-routes";
import { createDuplexInput } from "../../../radio-station";
import { bookPrep } from "../../../reading/session/book-prep";
import { attachToCall, setCallNarrating } from "../../../soul/voice/live/call-host";
import { currentCompanionName } from "../base/use-companion-name";
import { voiceArbiter, voiceReadiness, type VoiceLease } from "../../../voice";
import type { AudiobookStageProps } from "./types";

export interface UseAudiobookControllerArgs {
  enabled: boolean;
  isEpub: boolean;
  bookId: string | null;
  bookTitle: string;
  onNavigatePage: (page: number) => void;
  onToast?: (kind: "warn" | "error" | "info", message: string) => void;
}

export interface AudiobookController {
  stageProps: AudiobookStageProps;
  openLecture: (focus?: string) => void;
  hasLecture: boolean;
  actIndex: number;
  totalActs: number;
  deskConfig: {
    enabled: boolean;
    isEpub: boolean;
    onStartLecture: (focus?: string) => unknown;
  } | null;
}

const noop = () => {};

const closedController: AudiobookController = {
  stageProps: {
    lecture: null,
    bookTitle: "",
    open: false,
    minimized: false,
    playing: false,
    rate: 1,
    micActive: false,
    qaOpen: false,
    qaTurns: [],
    qaBusy: false,
    qaSpeaking: false,
    generating: false,
    error: null,
    voiceTranscript: null,
    voiceFeedback: null,
    onClose: noop,
    onRetry: noop,
    onMinimize: noop,
    onExpand: noop,
    onPlayPause: noop,
    onSeekSentence: noop,
    onSeekAct: noop,
    onRateChange: noop,
    onToggleStar: noop,
    onJumpPage: noop,
    onOpenQa: noop,
    onSubmitQa: noop,
    onResumeFromQa: noop,
  },
  openLecture: noop,
  hasLecture: false,
  actIndex: 0,
  totalActs: 0,
  deskConfig: null,
};

interface QaSession {
  anchor: Pick<AudiobookQuestionInput, "lecture" | "act" | "card" | "sentence">;
  turns: AudiobookQaTurn[];
  draftTurns?: AudiobookQaTurn[];
  answer?: AbortController;
  speech?: SpeechStream;
  speechHasContent?: boolean;
  wantSpeech?: boolean;
  pin?: AbortController;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function ready(act: AudiobookLecture["acts"][number] | undefined): boolean {
  return act?.status === "ready" && act.sentences.length > 0;
}

function wantsPlayback(snapshot: AudiobookPlayerSnapshot): boolean {
  return snapshot.isNarrating || snapshot.status === "waiting";
}

function setSentenceStar(
  lecture: AudiobookLecture,
  actId: string,
  sentenceId: string,
  starred: boolean | undefined,
): AudiobookLecture {
  return {
    ...lecture,
    acts: lecture.acts.map((act) => act.id === actId ? {
      ...act,
      sentences: act.sentences.map((sentence) => sentence.id === sentenceId ? { ...sentence, starred } : sentence),
    } : act),
  };
}

function keepReaderEdits(incoming: AudiobookLecture, current: AudiobookLecture | null): AudiobookLecture {
  if (!current || current.createdAt !== incoming.createdAt) return incoming;
  const pinnedIds = new Set(incoming.pinnedQas.map(({ id }) => id));
  return {
    ...incoming,
    pinnedQas: [...incoming.pinnedQas, ...current.pinnedQas.filter(({ id }) => !pinnedIds.has(id))],
    acts: incoming.acts.map((act) => {
      const previous = current.acts.find(({ id }) => id === act.id);
      if (!previous) return act;
      return {
        ...act,
        sentences: act.sentences.map((sentence) => {
          const starred = previous.sentences.find(({ id }) => id === sentence.id)?.starred;
          return starred === undefined || starred === sentence.starred ? sentence : { ...sentence, starred };
        }),
      };
    }),
  };
}

function startBookSession(
  bookId: string,
  readArgs: () => UseAudiobookControllerArgs,
  publish: (controller: AudiobookController) => void,
): () => void {
  const useLong = hasPlayheadLongSpeech() && import.meta.env?.VITE_DEMO !== "1";
  const fallbackSpeakSentence = useLong ? null : createDefaultSpeakSentence();
  const player = new AudiobookPlayer(
    useLong
      ? {
          useLongSpeech: true,
          canRemoteControl: () => canControl() && !qa,
        }
      : { speakSentence: fallbackSpeakSentence! },
  );
  let disposed = false;
  let open = false;
  let minimized = false;
  let micActive = true;
  let voiceTranscript: string | null = null;
  let voiceFeedback: string | null = null;
  let voiceFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  let request = 0;
  let lectureRevision = 0;
  let loadError: string | null = null;
  let lastFocus: string | undefined;
  let qa: QaSession | undefined;
  let generation: { abort: AbortController; focus?: string; loaded: boolean } | undefined;
  let radioLease: VoiceLease | null = null;
  let pendingLease: Promise<boolean> | null = null;
  let leaseToken = 0;
  const pendingStars = new Map<string, { count: number; persisted?: boolean }>();

  function wantsAudioOutput(): boolean {
    return wantsPlayback(player.getSnapshot()) || Boolean(qa?.speech || qa?.wantSpeech);
  }

  function isQaSpeaking(): boolean {
    return Boolean(qa?.speech && qa.speechHasContent);
  }

  function syncCallNarrating(): void {
    setCallNarrating(!disposed && open && (player.getSnapshot().isNarrating || isQaSpeaking()));
  }

  function stopQaSpeech(): void {
    if (!qa) return;
    const active = qa.speech;
    const changed = Boolean(active || qa.wantSpeech || qa.speechHasContent);
    qa.speech = undefined;
    qa.speechHasContent = false;
    qa.wantSpeech = false;
    active?.abort();
    if (changed) {
      syncCallNarrating();
      emit();
    }
  }

  function releasePlaybackLease(): void {
    leaseToken += 1;
    pendingLease = null;
    const held = radioLease;
    radioLease = null;
    void held?.release();
  }

  function otherOwnerHoldsChannel(): boolean {
    const holder = voiceArbiter.current();
    return Boolean(holder && holder.owner !== "radio");
  }

  function duplexDesired(): boolean {
    return (
      !disposed &&
      open &&
      !minimized &&
      micActive &&
      hasNativeSpeech() &&
      !otherOwnerHoldsChannel() &&
      import.meta.env?.VITE_DEMO !== "1"
    );
  }

  const duplexInput = createDuplexInput({
    allowBackground: true,
    onPartial: (text) => {
      if (disposed) return;
      voiceTranscript = text || null;
      emit();
    },
    onBargeIn: () => {
      if (disposed) return;
      if (wantsPlayback(player.getSnapshot())) {
        player.pause();
      }
      if (qa?.speech || qa?.wantSpeech) {
        stopQaSpeech();
      }
    },
    onUtterance: (text) => {
      onVoiceUtterance(text);
    },
    onStateChange: (running, reason) => {
      if (!running && !disposed) {
        if (reason === "interrupted" || reason === "lost" || reason === "failed") {
          micActive = false;
          if (reason === "interrupted" || reason === "lost") {
            if (wantsPlayback(player.getSnapshot())) {
              player.pause();
            }
            stopQaSpeech();
            setTransientFeedback("音频被其他应用打断，语音监听已暂停");
          }
          emit();
          return;
        }
        syncPlaybackLease();
      }
    },
    onError: (error) => {
      if (disposed) return;
      micActive = false;
      reportError(error);
      emit();
    },
  });

  function acquirePlaybackLease(options: { silentIfBusy?: boolean } = {}): Promise<boolean> {
    if (disposed || duplexInput.isRunning()) return Promise.resolve(true);
    if (!wantsAudioOutput()) {
      releasePlaybackLease();
      return Promise.resolve(false);
    }
    if (radioLease?.active) return Promise.resolve(true);
    if (otherOwnerHoldsChannel()) {
      player.pause();
      stopQaSpeech();
      return Promise.resolve(false);
    }
    if (pendingLease) return pendingLease;
    const token = ++leaseToken;
    const promise = voiceArbiter
      .acquire({
        owner: "radio",
        mode: "playback",
        onPreempt: () => {
          radioLease = null;
          pendingLease = null;
          leaseToken += 1;
          if (!disposed) {
            player.pause();
            stopQaSpeech();
          }
        },
      })
      .then((acquired) => {
        if (token === leaseToken) pendingLease = null;
        if (
          disposed ||
          token !== leaseToken ||
          !wantsAudioOutput() ||
          duplexInput.isRunning()
        ) {
          void acquired?.release();
          return false;
        }
        if (!acquired) {
          player.pause();
          stopQaSpeech();
          if (!options.silentIfBusy && !otherOwnerHoldsChannel()) {
            reportError(new Error("Audio channel is busy."));
          }
          return false;
        }
        radioLease = acquired;
        return true;
      });
    pendingLease = promise;
    return promise;
  }

  function syncPlaybackLease(): void {
    void acquirePlaybackLease();
  }

  function syncChannelState(): void {
    if (disposed) return;
    if (duplexDesired()) {
      if (!duplexInput.isRunning()) {
        releasePlaybackLease();
        void duplexInput.start();
      }
      return;
    }
    if (duplexInput.isRunning()) {
      void duplexInput.stop().then(() => {
        if (!disposed) syncPlaybackLease();
      });
      return;
    }
    syncPlaybackLease();
  }

  function setTransientFeedback(message: string | null): void {
    if (voiceFeedbackTimer !== null) {
      clearTimeout(voiceFeedbackTimer);
      voiceFeedbackTimer = null;
    }
    voiceFeedback = message;
    if (message && !disposed) {
      voiceFeedbackTimer = setTimeout(() => {
        voiceFeedbackTimer = null;
        if (!disposed) {
          voiceFeedback = null;
          emit();
        }
      }, 2600);
    }
  }

  function reportError(error: unknown): void {
    if (!disposed) readArgs().onToast?.("error", error instanceof Error ? error.message : String(error));
  }

  function emit(): void {
    if (disposed) return;
    const snapshot = player.getSnapshot();
    const lecture = snapshot.lecture ? { ...snapshot.lecture, cursor: snapshot.cursor } : null;
    publish({
      openLecture,
      hasLecture: Boolean(lecture?.acts.length),
      actIndex: lecture?.cursor.actIndex ?? 0,
      totalActs: lecture?.acts.length ?? 0,
      deskConfig,
      stageProps: {
        lecture,
        bookTitle: readArgs().bookTitle,
        open,
        minimized,
        playing: wantsPlayback(snapshot),
        rate: snapshot.rate,
        playhead: snapshot.playhead,
        micActive,
        qaOpen: Boolean(qa),
        qaTurns: qa?.draftTurns ?? qa?.turns ?? [],
        qaBusy: Boolean(qa?.answer || qa?.pin),
        qaSpeaking: isQaSpeaking(),
        generating:
          Boolean(generation) &&
          (!generation?.loaded || Boolean(lecture?.acts.some((act) => act.status === "generating"))),
        error: loadError,
        voiceTranscript,
        voiceFeedback,
        ...actions,
      },
    });
    syncChannelState();
  }

  function cancelGeneration(): void {
    const previous = generation;
    generation = undefined;
    previous?.abort.abort();
  }

  function cancelQa(): void {
    const previous = qa;
    qa = undefined;
    previous?.answer?.abort();
    previous?.speech?.abort();
    previous?.pin?.abort();
    syncCallNarrating();
  }

  function onClose(): void {
    if (disposed) return;
    request++;
    open = false;
    minimized = false;
    loadError = null;
    voiceTranscript = null;
    setTransientFeedback(null);
    cancelGeneration();
    cancelQa();
    player.pause();
    player.clearNowPlaying();
    releasePlaybackLease();
    void duplexInput.stop();
    setCallNarrating(false);
    emit();
  }

  function canControl(): boolean {
    return !disposed && open && (!generation || generation.loaded);
  }

  function playAvailable(): boolean {
    const { lecture, cursor } = player.getSnapshot();
    if (!ready(lecture?.acts[0]) || qa) return false;
    if (ready(lecture?.acts[cursor.actIndex])) player.play();
    else if (generation) player.play();
    return true;
  }

  async function generate(focus: string | undefined, existing: AudiobookLecture | null): Promise<void> {
    const resume = Boolean(existing && !focus);
    const run = { abort: new AbortController(), focus: focus ?? existing?.focusPrompt, loaded: resume };
    generation = run;
    if (!resume) {
      cancelQa();
      player.pause();
    }
    let autoplay = !resume || !playAvailable();
    let lastUpdate: AudiobookLecture | undefined;
    const failedActs = new Set<string>();
    const onUpdate = (next: AudiobookLecture) => {
      if (disposed || generation !== run || next.bookId !== bookId || next === lastUpdate) return;
      const fresh = !lastUpdate && !resume;
      lastUpdate = next;
      run.loaded = true;
      if (fresh) {
        lectureRevision++;
        pendingStars.clear();
      }
      for (const act of next.acts) {
        if (act.status !== "error" || failedActs.has(act.id)) continue;
        failedActs.add(act.id);
        reportError(new Error(`Could not prepare "${act.title}".`));
      }
      const previous = player.getSnapshot().lecture;
      player.setLecture(fresh ? next : keepReaderEdits(next, previous));
      // The player keeps its cursor across same-book updates, including a fresh focus.
      if (fresh && previous) player.seekToSentence(next.cursor.actIndex, next.cursor.sentenceIndex);
      if (autoplay) autoplay = !playAvailable();
    };

    emit();
    try {
      const { initial, done } = startAudiobookGeneration({
        bookId,
        bookTitle: readArgs().bookTitle,
        focusPrompt: focus,
        hostName: currentCompanionName(),
        resume,
        signal: run.abort.signal,
        demand: {
          getTargetActIndex: () => player.getSnapshot().cursor.actIndex,
          subscribe: (listener) => player.subscribe(() => listener()),
          lookahead: 2,
        },
        onUpdate,
      });
      void initial.then((lecture) => {
        if (!lastUpdate) onUpdate(lecture);
      }, () => {});
      onUpdate(await done);
    } catch (error) {
      if (generation === run) {
        loadError = error instanceof Error ? error.message : String(error);
        reportError(error);
      }
    } finally {
      if (generation === run) {
        generation = undefined;
        if (player.getSnapshot().status === "waiting") player.pause();
        emit();
      }
    }
  }

  function playOrResume(): void {
    if (qa) void onResumeFromQa();
    else player.play();
  }

  async function openLecture(focusPrompt?: string): Promise<void> {
    if (disposed) return;
    if (hasNativeSpeech()) {
      const voiceReady = await voiceReadiness.ensureReady({
        source: "audiobook",
        onReady: () => {
          if (!disposed) void openLecture(focusPrompt);
        },
      });
      if (!voiceReady || disposed) return;
    }
    const id = ++request;
    const focus = focusPrompt?.trim() || undefined;
    lastFocus = focus;
    loadError = null;
    open = true;
    minimized = false;
    emit();
    if (loading) await loading;
    if (disposed || request !== id) return;
    if (!player.getSnapshot().lecture && !focus) {
      const refreshed = await loadAudiobookLecture(bookId).catch((error: unknown) => {
        reportError(error);
        return null;
      });
      if (disposed || request !== id) return;
      if (refreshed && !player.getSnapshot().lecture) {
        player.setLecture(refreshed);
      }
    }

    if (generation && (!focus || generation.focus === focus)) {
      if (generation.loaded) playOrResume();
      return;
    }
    cancelGeneration();
    const { lecture } = player.getSnapshot();
    if (lecture && (!focus || lecture.focusPrompt === focus) && lecture.acts.length && lecture.acts.every(ready)) {
      playOrResume();
      emit();
      return;
    }
    await generate(focus, lecture);
  }

  function onToggleStar(actId: string, sentenceId: string): void {
    if (!canControl()) return;
    const { lecture } = player.getSnapshot();
    const sentence = lecture?.acts.find(({ id }) => id === actId)?.sentences.find(({ id }) => id === sentenceId);
    if (!lecture || !sentence) return;
    const revision = lectureRevision;
    const key = JSON.stringify([actId, sentenceId]);
    const edits = pendingStars.get(key) ?? { count: 0, persisted: sentence.starred };
    pendingStars.set(key, edits);
    edits.count++;
    player.setLecture(setSentenceStar(lecture, actId, sentenceId, !sentence.starred));

    void toggleSentenceStar(bookId, actId, sentenceId).then((saved) => {
      const stored = saved?.acts.find(({ id }) => id === actId)?.sentences.find(({ id }) => id === sentenceId);
      if (stored) edits.persisted = stored.starred;
    }).catch((error: unknown) => {
      if (open && lectureRevision === revision) reportError(error);
    }).finally(() => {
      edits.count--;
      if (disposed || lectureRevision !== revision || edits.count !== 0) return;
      pendingStars.delete(key);
      const current = player.getSnapshot().lecture;
      if (current) player.setLecture(setSentenceStar(current, actId, sentenceId, edits.persisted));
    });
  }

  function onOpenQa(): void {
    if (!canControl() || qa) return;
    const { lecture, cursor } = player.getSnapshot();
    const act = lecture?.acts[cursor.actIndex];
    const sentence = act?.sentences[cursor.sentenceIndex];
    if (!lecture || !act || !sentence) return;
    qa = {
      anchor: { lecture, act, sentence, card: act.cards.find(({ id }) => id === sentence.cardId) },
      turns: [],
    };
    player.interruptForQa();
    emit();
  }

  async function onSubmitQa(question: string): Promise<void> {
    const trimmed = question.trim();
    if (!trimmed) return;
    const exchange = qa;
    if (!exchange || exchange.pin) return;
    const session: QaSession = exchange;

    const previousAnswer = session.answer;
    const previousSpeech = session.speech;
    session.answer = undefined;
    session.speech = undefined;
    session.speechHasContent = false;
    session.wantSpeech = false;
    session.draftTurns = undefined;
    previousAnswer?.abort();
    previousSpeech?.abort();

    const answer = new AbortController();
    const rate = player.getSnapshot().rate;
    session.answer = answer;
    session.wantSpeech = true;

    const speechRef: { current: SpeechStream | null } = { current: null };
    let pendingChunks: string[] = [];
    let hasSpeechText = false;
    let speechClosed = false;
    let speechAllowed: boolean | null =
      duplexInput.isRunning() || Boolean(radioLease?.active) ? true : null;

    function startSpeechStream(): SpeechStream {
      const stream: SpeechStream =
        hasNativeSpeech() && import.meta.env?.VITE_DEMO !== "1"
          ? createNativeSpeechStream({
              rate,
              onSettled: (error) => {
                if (qa !== session || session.speech !== stream) return;
                session.speech = undefined;
                session.speechHasContent = false;
                session.wantSpeech = false;
                if (error && !isAbortError(error)) {
                  reportError(error);
                }
                syncCallNarrating();
                emit();
              },
            })
          : createSentenceSpeechStream(fallbackSpeakSentence ?? createDefaultSpeakSentence(), { rate });
      session.speech = stream;
      session.speechHasContent = true;
      return stream;
    }

    function finalizeSpeech(stream: SpeechStream): void {
      void stream
        .finish()
        .catch((error) => {
          if (!isAbortError(error) && qa === session && session.speech === stream) {
            reportError(error);
          }
        })
        .finally(() => {
          if (qa === session && session.speech === stream) {
            session.speech = undefined;
            session.speechHasContent = false;
            session.wantSpeech = false;
            syncCallNarrating();
            emit();
          }
        });
    }

    function abortIfCurrent(stream: SpeechStream): void {
      if (session.speech === stream) {
        session.speech = undefined;
        stream.abort();
      }
    }

    function pushSpeech(chunk: string): void {
      if (qa !== session || !session.wantSpeech || speechAllowed === false) return;
      if (chunk.trim().length > 0) hasSpeechText = true;
      if (!hasSpeechText) return;
      if (speechAllowed === null) {
        pendingChunks.push(chunk);
        return;
      }
      if (!speechRef.current) {
        speechRef.current = startSpeechStream();
      }
      const stream = speechRef.current;
      if (session.speech === stream) stream.push(chunk);
    }

    const leaseReady =
      speechAllowed === null
        ? acquirePlaybackLease({ silentIfBusy: true }).then((ok) => {
            if (qa !== session || session.answer !== answer || !session.wantSpeech) {
              pendingChunks = [];
              return false;
            }
            if (!ok) {
              speechAllowed = false;
              pendingChunks = [];
              session.wantSpeech = false;
              syncCallNarrating();
              emit();
              return false;
            }
            speechAllowed = true;
            if (pendingChunks.length > 0 && hasSpeechText && !speechRef.current) {
              const stream = startSpeechStream();
              speechRef.current = stream;
              for (const chunk of pendingChunks) {
                if (session.speech === stream) stream.push(chunk);
              }
              pendingChunks = [];
              if (speechClosed && session.speech === stream) {
                finalizeSpeech(stream);
              }
              syncCallNarrating();
              emit();
            } else {
              pendingChunks = [];
            }
            return true;
          })
        : null;

    syncCallNarrating();
    emit();

    const askedAt = Date.now();
    const baseTurns = session.turns;
    let streamedText = "";
    let streamedAny = false;
    try {
      const result = await askAudiobookQuestion({
        ...session.anchor,
        question: trimmed,
        turns: baseTurns,
        signal: answer.signal,
        onDelta: (delta) => {
          if (qa !== session || session.answer !== answer || answer.signal.aborted) return;
          streamedAny = true;
          streamedText += delta;
          session.draftTurns = [
            ...baseTurns,
            { role: "user", text: trimmed, createdAt: askedAt },
            { role: "ai", text: streamedText, createdAt: askedAt },
          ];
          pushSpeech(delta);
          syncCallNarrating();
          emit();
        },
      });
      if (qa !== session || session.answer !== answer) {
        speechRef.current?.abort();
        return;
      }
      // The model read the line as the reader closing the question, not asking
      // one (qa.ts AUDIOBOOK_RESUME_TOKEN): nothing was shown or spoken.
      if (result.resume) {
        session.answer = undefined;
        session.draftTurns = undefined;
        session.wantSpeech = false;
        speechRef.current?.abort();
        setTransientFeedback("好，接着讲");
        await onResumeFromQa();
        return;
      }
      if (!streamedAny && result.answer.trim()) {
        pushSpeech(result.answer);
      }
      if (leaseReady && hasSpeechText) {
        await leaseReady;
        if (qa !== session || session.answer !== answer) {
          speechRef.current?.abort();
          return;
        }
      }
      speechClosed = true;
      session.draftTurns = undefined;
      session.turns = result.turns;
      session.answer = undefined;
      const stream = speechRef.current;
      if (stream && session.speech === stream) {
        finalizeSpeech(stream);
      } else {
        session.wantSpeech = false;
      }
      syncCallNarrating();
      emit();
    } catch (error) {
      if (qa === session && session.answer === answer) {
        session.draftTurns = undefined;
        session.answer = undefined;
        session.wantSpeech = false;
        session.speechHasContent = false;
        if (speechRef.current) abortIfCurrent(speechRef.current);
        if (!isAbortError(error)) reportError(error);
        syncCallNarrating();
        emit();
      }
    }
  }

  async function onResumeFromQa(): Promise<void> {
    const exchange = qa;
    if (!exchange || exchange.pin) return;
    const answer = exchange.answer;
    const speech = exchange.speech;
    exchange.answer = undefined;
    exchange.speech = undefined;
    exchange.speechHasContent = false;
    exchange.wantSpeech = false;
    exchange.draftTurns = undefined;
    answer?.abort();
    speech?.abort();
    syncCallNarrating();
    const question = exchange.turns.find(({ role }) => role === "user")?.text;
    try {
      if (question) {
        const pin = new AbortController();
        exchange.pin = pin;
        emit();
        const { act, sentence } = exchange.anchor;
        const pinned = await summarizeQaForPin({
          actId: act.id,
          sentenceId: sentence.id,
          question,
          turns: exchange.turns,
          signal: pin.signal,
        });
        if (qa !== exchange) return;
        await appendPinnedQa(bookId, pinned);
        if (qa !== exchange) return;
        const { lecture } = player.getSnapshot();
        if (lecture) {
          const pinnedQas = [...lecture.pinnedQas.filter(({ id }) => id !== pinned.id), pinned];
          player.setLecture({ ...lecture, pinnedQas });
        }
      }
    } catch (error) {
      if (qa === exchange) reportError(error);
    } finally {
      if (qa === exchange) {
        qa = undefined;
        player.resumeAfterQa();
        syncCallNarrating();
        emit();
      }
    }
  }

  function onVoiceUtterance(rawText: string): void {
    if (!canControl()) return;
    const intent = classifyAudiobookUtterance(rawText, { qaOpen: Boolean(qa) });
    voiceTranscript = null;

    switch (intent.kind) {
      case "ignore": {
        emit();
        return;
      }
      case "resume_lecture": {
        if (qa) {
          setTransientFeedback("已收起追问，继续讲书");
          void onResumeFromQa();
        } else {
          setTransientFeedback("继续讲书");
          playOrResume();
        }
        return;
      }
      case "pause": {
        player.pause();
        setTransientFeedback("已暂停讲书");
        emit();
        return;
      }
      case "next_act": {
        if (qa) cancelQa();
        const { lecture, cursor } = player.getSnapshot();
        const nextIdx = cursor.actIndex + 1;
        if (lecture && nextIdx < lecture.acts.length && ready(lecture.acts[nextIdx])) {
          player.seekToAct(nextIdx);
          player.play();
          setTransientFeedback(`已跳到第 ${nextIdx + 1} 幕`);
        }
        emit();
        return;
      }
      case "prev_act": {
        if (qa) cancelQa();
        const { lecture, cursor } = player.getSnapshot();
        const prevIdx = cursor.actIndex - 1;
        if (lecture && prevIdx >= 0 && ready(lecture.acts[prevIdx])) {
          player.seekToAct(prevIdx);
          player.play();
          setTransientFeedback(`已回到第 ${prevIdx + 1} 幕`);
        }
        emit();
        return;
      }
      case "repeat": {
        if (qa) cancelQa();
        const { cursor } = player.getSnapshot();
        player.seekToSentence(cursor.actIndex, cursor.sentenceIndex);
        player.play();
        setTransientFeedback("重听这一句");
        emit();
        return;
      }
      case "faster":
      case "slower": {
        const rates = [1, 1.2, 1.5] as const;
        const idx = rates.indexOf(player.getSnapshot().rate);
        const nextRate =
          intent.kind === "faster"
            ? rates[Math.min(rates.length - 1, idx + 1)]
            : rates[Math.max(0, idx - 1)];
        player.setRate(nextRate);
        setTransientFeedback(`语速已调为 ${nextRate.toFixed(1)}x`);
        emit();
        return;
      }
      case "star": {
        const { lecture, cursor } = player.getSnapshot();
        const act = lecture?.acts[cursor.actIndex];
        const sentence = act?.sentences[cursor.sentenceIndex];
        if (act && sentence) {
          onToggleStar(act.id, sentence.id);
          setTransientFeedback("已标记这一句");
          emit();
        }
        return;
      }
      case "minimize": {
        actions.onMinimize();
        return;
      }
      case "question": {
        if (!qa) {
          onOpenQa();
        }
        setTransientFeedback(null);
        void onSubmitQa(intent.question);
        return;
      }
    }
  }

  const deskConfig = { enabled: true, isEpub: true, onStartLecture: openLecture };
  const actions = {
    onClose,
    onRetry: () => {
      if (!disposed) void openLecture(lastFocus);
    },
    onMinimize: () => {
      if (!open || disposed) return;
      minimized = true;
      emit();
    },
    onExpand: () => {
      if (!open || disposed) return;
      minimized = false;
      emit();
    },
    onPlayPause: () => {
      if (!canControl()) return;
      if (wantsPlayback(player.getSnapshot())) {
        player.pause();
        return;
      }
      if (!hasNativeSpeech()) {
        playOrResume();
        return;
      }
      void voiceReadiness
        .ensureReady({
          source: "audiobook",
          onReady: () => {
            if (canControl()) playOrResume();
          },
        })
        .then((ok) => {
          if (ok && canControl()) playOrResume();
        });
    },
    onSeekSentence: (actIndex: number, sentenceIndex: number) => {
      if (canControl() && !qa) player.seekToSentence(actIndex, sentenceIndex);
    },
    onSeekAct: (actIndex: number) => {
      if (canControl() && !qa) player.seekToAct(actIndex);
    },
    onRateChange: (rate: number) => {
      if (canControl() && (rate === 1 || rate === 1.2 || rate === 1.5)) player.setRate(rate);
    },
    onToggleStar,
    onJumpPage: (page: number) => {
      if (!open || disposed) return;
      minimized = true;
      emit();
      readArgs().onNavigatePage(page);
    },
    onOpenQa,
    onSubmitQa,
    onResumeFromQa,
    onToggleMic: () => {
      if (disposed) return;
      micActive = !micActive;
      setTransientFeedback(micActive ? "已开启随时开口插话" : "语音监听已静音");
      emit();
    },
    onVoiceUtterance,
  };

  let previous = player.getSnapshot();
  const unsubscribe = player.subscribe((snapshot) => {
    const before = previous;
    previous = snapshot;
    const { cursor } = snapshot;
    if (snapshot.lecture && (
      cursor.actIndex !== before.cursor.actIndex ||
      cursor.sentenceIndex !== before.cursor.sentenceIndex ||
      (snapshot.status === "paused" && before.status !== "paused")
    )) {
      void updateAudiobookCursor(bookId, cursor).catch((error: unknown) => {
        if (open) reportError(error);
      });
    }
    syncCallNarrating();
    if (snapshot.error && snapshot.error !== before.error &&
        !(generation && snapshot.lecture?.acts[cursor.actIndex]?.status === "error")) {
      reportError(snapshot.error);
    }
    emit();
  });
  const tools = buildAudiobookTools(deskConfig);
  const detach = attachToCall({ place: () => AUDIOBOOK_TOOL_PROMPT, tools: () => tools });
  let loading: Promise<void> | null = loadAudiobookLecture(bookId).then((lecture) => {
    if (!disposed && lecture) player.setLecture(lecture);
  }).catch(reportError).finally(() => {
    loading = null;
  });
  let lastPrepStatus = bookPrep.getRecord(bookId)?.status ?? null;
  const unsubscribeBookPrep = bookPrep.subscribe(() => {
    const nextStatus = bookPrep.getRecord(bookId)?.status ?? null;
    const becameReady = nextStatus === "ready" && lastPrepStatus !== "ready";
    lastPrepStatus = nextStatus;
    if (!becameReady || disposed || player.getSnapshot().lecture || generation || loading) return;
    loading = loadAudiobookLecture(bookId).then((lecture) => {
      if (!disposed && lecture && !player.getSnapshot().lecture) player.setLecture(lecture);
    }).catch(() => {}).finally(() => {
      loading = null;
    });
  });
  let pullSeq = 0;
  const unregisterPull = registerPullRoute({
    id: `audiobook:${bookId}`,
    matches: (path) => path === audiobookFile(bookId),
    onPulled: () => {
      if (disposed || generation) return;
      const seq = ++pullSeq;
      void (async () => {
        if (loading) await loading;
        if (disposed || generation || seq !== pullSeq) return;
        const incoming = await loadAudiobookLecture(bookId).catch(() => null);
        if (disposed || generation || seq !== pullSeq || !incoming) return;
        const current = player.getSnapshot().lecture;
        if (!current) {
          player.setLecture(incoming);
        } else if (
          incoming.updatedAt > current.updatedAt &&
          !wantsPlayback(player.getSnapshot()) &&
          !qa
        ) {
          player.setLecture(keepReaderEdits(incoming, current));
        }
      })();
    },
  });
  const handleVisibilityChange = () => {
    if (disposed || typeof document === "undefined") return;
    syncChannelState();
    if (document.visibilityState === "visible") {
      void player.syncFromNative();
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  emit();

  return () => {
    disposed = true;
    open = false;
    voiceTranscript = null;
    setTransientFeedback(null);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    cancelGeneration();
    cancelQa();
    unregisterPull();
    unsubscribeBookPrep();
    detach();
    player.pause();
    releasePlaybackLease();
    void duplexInput.stop();
    unsubscribe();
    player.dispose();
    setCallNarrating(false);
  };
}

export function useAudiobookController(args: UseAudiobookControllerArgs): AudiobookController {
  const bookId = args.enabled && args.isEpub ? args.bookId || null : null;
  const latestArgs = useRef(args);
  const [current, setCurrent] = useState<{ bookId: string; controller: AudiobookController } | null>(null);

  useLayoutEffect(() => {
    latestArgs.current = args;
  }, [args]);

  useLayoutEffect(() => {
    if (!bookId) {
      setCallNarrating(false);
      setCurrent(null);
      return;
    }
    return startBookSession(bookId, () => latestArgs.current, (controller) => setCurrent({ bookId, controller }));
  }, [bookId]);

  return current && current.bookId === bookId ? current.controller : closedController;
}
