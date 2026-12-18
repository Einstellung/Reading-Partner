import { useLayoutEffect, useRef, useState } from "react";
import {
  appendPinnedQa,
  askAudiobookQuestion,
  AUDIOBOOK_TOOL_PROMPT,
  AudiobookPlayer,
  buildAudiobookTools,
  classifyAudiobookUtterance,
  createDefaultSpeakSentence,
  loadAudiobookLecture,
  startAudiobookGeneration,
  summarizeQaForPin,
  toggleSentenceStar,
  updateAudiobookCursor,
  type AudiobookLecture,
  type AudiobookPlayerSnapshot,
  type AudiobookQaTurn,
  type AudiobookQuestionInput,
} from "../../../reading/audiobook";
import {
  hasNativeSpeech,
  hasPlayheadLongSpeech,
} from "../../../platform/app/platform";
import { createDuplexInput } from "../../../radio-station";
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
  answer?: AbortController;
  pin?: AbortController;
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
  const player = new AudiobookPlayer(
    useLong
      ? {
          useLongSpeech: true,
          canRemoteControl: () => canControl() && !qa,
        }
      : { speakSentence: createDefaultSpeakSentence() },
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
  let leaseToken = 0;
  const pendingStars = new Map<string, { count: number; persisted?: boolean }>();

  function releasePlaybackLease(): void {
    leaseToken += 1;
    const held = radioLease;
    radioLease = null;
    void held?.release();
  }

  function duplexDesired(): boolean {
    return (
      !disposed &&
      open &&
      !minimized &&
      micActive &&
      hasNativeSpeech() &&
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
      if (!disposed && wantsPlayback(player.getSnapshot())) {
        player.pause();
      }
    },
    onUtterance: (text) => {
      onVoiceUtterance(text);
    },
    onStateChange: (running) => {
      if (!running && !disposed) {
        syncPlaybackLease();
      }
    },
    onError: (error) => {
      reportError(error);
    },
  });

  function syncPlaybackLease(): void {
    if (disposed || duplexInput.isRunning()) return;
    if (wantsPlayback(player.getSnapshot())) {
      if (!radioLease?.active) {
        const token = ++leaseToken;
        void voiceArbiter
          .acquire({
            owner: "radio",
            mode: "playback",
            onPreempt: () => {
              radioLease = null;
              leaseToken += 1;
              if (!disposed) player.pause();
            },
          })
          .then((acquired) => {
            if (
              disposed ||
              token !== leaseToken ||
              !wantsPlayback(player.getSnapshot()) ||
              duplexInput.isRunning()
            ) {
              void acquired?.release();
              return;
            }
            if (!acquired) {
              player.pause();
              reportError(new Error("Audio channel is busy."));
              return;
            }
            radioLease = acquired;
          });
      }
    } else {
      releasePlaybackLease();
    }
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
        qaTurns: qa?.turns ?? [],
        qaBusy: Boolean(qa?.answer || qa?.pin),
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
    previous?.pin?.abort();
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
    if (classifyAudiobookUtterance(trimmed, { qaOpen: true }).kind === "resume_lecture") {
      setTransientFeedback("收到，已收起问答并继续讲书");
      await onResumeFromQa();
      return;
    }
    const exchange = qa;
    if (!exchange || exchange.answer || exchange.pin) return;
    const answer = new AbortController();
    exchange.answer = answer;
    emit();
    try {
      const result = await askAudiobookQuestion({
        ...exchange.anchor,
        question,
        turns: exchange.turns,
        signal: answer.signal,
      });
      if (qa === exchange && exchange.answer === answer) exchange.turns = result.turns;
    } catch (error) {
      if (qa === exchange && exchange.answer === answer) reportError(error);
    } finally {
      if (qa === exchange && exchange.answer === answer) {
        exchange.answer = undefined;
        emit();
      }
    }
  }

  async function onResumeFromQa(): Promise<void> {
    const exchange = qa;
    if (!exchange || exchange.pin) return;
    const answer = exchange.answer;
    exchange.answer = undefined;
    answer?.abort();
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
    setCallNarrating(open && snapshot.isNarrating);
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
