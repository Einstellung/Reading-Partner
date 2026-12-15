import { useCallback, useEffect, useRef, useState } from "react";
import {
  createFollowState,
  INK_FEATHER_WIDTH,
  resolveInkFrontier,
  toPlaybackRate,
} from "../../../radio-station/transcript";
import type { PlayheadSnapshot } from "../../../voice/long-speech";
import type { PlaybackRate } from "../../../voice/playback";

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

export function defaultEstimateSpeechDurationMs(
  text: string,
  rate: PlaybackRate = 1,
): number {
  const cjk = text.match(CJK_CHAR_RE)?.length ?? 0;
  const words = text.replace(CJK_CHAR_RE, " ").match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
  return Math.round(Math.max(400, cjk * 240 + words * 330) / rate);
}

export interface UseInkFrontierOptions {
  sentenceKey: string;
  segmentId: string;
  text: string;
  charCount: number;
  playing: boolean;
  rate?: number;
  pausedByOverlay?: boolean;
  playhead?: PlayheadSnapshot | null;
  estimateDurationMs?: (text: string, rate: PlaybackRate) => number;
}

/**
 * Computes smoothly advancing glyph ink frontier synchronized with authoritative
 * native `PlayheadSnapshot` timing when present, falling back to cadence estimate.
 */
export function useInkFrontier({
  sentenceKey,
  segmentId,
  text,
  charCount,
  playing,
  rate = 1,
  pausedByOverlay = false,
  playhead,
  estimateDurationMs = defaultEstimateSpeechDurationMs,
}: UseInkFrontierOptions): number {
  const speechRate = toPlaybackRate(rate);
  const maxFrontier = charCount + INK_FEATHER_WIDTH;
  const [inkFrontier, setInkFrontier] = useState(() => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    return resolveInkFrontier(playhead, segmentId, now, charCount) ?? 0;
  });
  const progressRef = useRef({ key: "", frontier: 0 });
  const playheadRef = useRef(playhead);
  playheadRef.current = playhead;

  useEffect(() => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const auth = resolveInkFrontier(playheadRef.current, segmentId, now, charCount);
    if (progressRef.current.key !== sentenceKey) {
      const initial = auth ?? 0;
      progressRef.current = { key: sentenceKey, frontier: initial };
      setInkFrontier(initial);
    } else if (auth !== null && Math.abs(auth - progressRef.current.frontier) > 0.25) {
      progressRef.current.frontier = auth;
      setInkFrontier(auth);
    }
  }, [sentenceKey, segmentId, charCount, playhead?.startedAtMs, playhead?.durationMs, playhead?.segmentId]);

  useEffect(() => {
    if (!playing || pausedByOverlay || charCount === 0) return;

    const getNow = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    const authNow = resolveInkFrontier(playheadRef.current, segmentId, getNow(), charCount);
    if (authNow !== null) {
      progressRef.current.frontier = authNow;
      setInkFrontier(authNow);
    }

    const durationMs = Math.max(400, estimateDurationMs(text, speechRate));
    const speedPerMs = maxFrontier / durationMs;
    let lastTick = getNow();
    let lastPaint = lastTick;

    const advanceTo = (now: number): number => {
      const auth = resolveInkFrontier(playheadRef.current, segmentId, now, charCount);
      if (auth !== null) {
        progressRef.current.frontier = auth;
        return auth;
      }
      const dt = Math.max(0, Math.min(200, now - lastTick));
      lastTick = now;
      const next = Math.min(maxFrontier, progressRef.current.frontier + dt * speedPerMs);
      progressRef.current.frontier = next;
      return next;
    };

    if (typeof requestAnimationFrame === "function") {
      let rafId = 0;
      const step = (now: number) => {
        const next = advanceTo(now);
        if (now - lastPaint >= 36 || next >= maxFrontier) {
          lastPaint = now;
          setInkFrontier(next);
        }
        if (next < maxFrontier) {
          rafId = requestAnimationFrame(step);
        }
      };
      rafId = requestAnimationFrame(step);
      return () => cancelAnimationFrame(rafId);
    }

    const timer = setInterval(() => {
      const next = advanceTo(getNow());
      setInkFrontier(next);
      if (next >= maxFrontier) clearInterval(timer);
    }, 45);
    return () => clearInterval(timer);
  }, [playing, pausedByOverlay, text, charCount, speechRate, sentenceKey, segmentId, maxFrontier, estimateDurationMs, playhead?.startedAtMs, playhead?.durationMs]);

  return inkFrontier;
}

export interface UseTranscriptFollowResult {
  scrollRef: React.RefObject<HTMLDivElement>;
  anchorRef: React.RefObject<HTMLDivElement>;
  detached: boolean;
  onContainerScroll: () => void;
  onUserInteract: () => void;
  scrollToAnchor: (force?: boolean) => void;
  jumpToLive: () => void;
}

/**
 * Coordinates auto-scroll following without fighting manual reader scrolling.
 */
export function useTranscriptFollow(): UseTranscriptFollowResult {
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(createFollowState("following"));
  const programmaticRef = useRef(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [detached, setDetached] = useState(false);

  const clearProgrammaticSoon = useCallback(() => {
    if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      resetTimerRef.current = null;
      programmaticRef.current = false;
    }, 220);
  }, []);

  const onUserInteract = useCallback(() => {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    programmaticRef.current = false;
  }, []);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const scrollToAnchor = useCallback(
    (force = false) => {
      if (!force && !followRef.current.isFollowing()) return;
      const target = anchorRef.current;
      if (!target || typeof target.scrollIntoView !== "function") return;
      const scroller = scrollRef.current;
      const hasLayout = Boolean(
        scroller &&
          scroller.getBoundingClientRect().height > 0 &&
          target.getBoundingClientRect().height > 0,
      );
      if (hasLayout) {
        programmaticRef.current = true;
        clearProgrammaticSoon();
      }
      target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
    [clearProgrammaticSoon],
  );

  const onContainerScroll = useCallback(() => {
    if (programmaticRef.current) {
      return;
    }
    const scroller = scrollRef.current;
    if (!scroller) return;
    const target = anchorRef.current;
    let away = false;
    if (target) {
      const scrollerRect = scroller.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (scrollerRect.height > 0 && targetRect.height > 0) {
        away =
          targetRect.bottom < scrollerRect.top + 8 ||
          targetRect.top > scrollerRect.bottom - 8;
      } else {
        away = scroller.scrollTop > 24;
      }
    } else {
      away = scroller.scrollTop > 24;
    }
    const nextMode = followRef.current.onUserScroll(away);
    setDetached(nextMode === "detached");
  }, []);

  const jumpToLive = useCallback(() => {
    followRef.current.jumpToLive();
    setDetached(false);
    scrollToAnchor(true);
  }, [scrollToAnchor]);

  return {
    scrollRef,
    anchorRef,
    detached,
    onContainerScroll,
    onUserInteract,
    scrollToAnchor,
    jumpToLive,
  };
}
