// What a demo scenario is (docs/platform/726). A scenario is a folder under
// src/demo/scenarios/ holding up to eight data files; a file the folder leaves
// out comes from the default scenario, so a new scenario carries only what it
// changes. Book bytes are shared, in src/demo/books/.
//
// Times are minutes before the page loaded, so a seeded history always reads as
// recent. Books are named by their `key`: the file name in src/demo/books/ for
// a book with bytes, any unique string for one that only shows a cover.

import type { Locale } from "../i18n/locale";
import type { VisualBody } from "../visuals/contract";

/** A file of messages the seed writes into one book's conversation file. */
export interface ScenarioMessage {
  role: "user" | "ai";
  text: string;
  minutesAgo: number;
  /**
   * Pictures the reply drew (draw_picture, src/pictures), seeded as the call's
   * receipt and a record in pictures.json. `image` is a file in
   * src/demo/pictures/; without one the picture is still being drawn.
   */
  pictures?: { caption: string; image?: string }[];
  /** Visuals already saved by the demo reply, with IDs assigned by the seed. */
  visuals?: Omit<VisualBody, "id">[];
}

export interface ScenarioBook {
  key: string;
  title: string;
  /** "epub" or "pdf". A book without a file in src/demo/books is a cover only. */
  format: "epub" | "pdf";
  /** Show the typeset cover on the demo shelf while keeping the original book bytes. */
  typesetCover?: boolean;
  /** Minutes since it was added and since it was last opened. */
  addedMinutesAgo?: number;
  openedMinutesAgo?: number;
}

/** library.json: the shelf and the topics on it. */
export interface ScenarioLibrary {
  topics: { name: string; books: ScenarioBook[] }[];
}

/** threads.json: per book key, the book-level conversation and mark threads. */
export type ScenarioThreads = Record<
  string,
  {
    book?: ScenarioMessage[];
    /** Mark threads, keyed by the annotation id they hang off (annotations.json). */
    marks?: Record<string, ScenarioMessage[]>;
  }
>;

/** annotations.json: per book key, the reader's annotations as the app stores them. */
export type ScenarioAnnotations = Record<string, Record<string, unknown>[]>;

/** box.json: items waiting in Lumen's box. */
export interface ScenarioBoxItem {
  cover: string;
  body?: string;
  /** The book the item is about. */
  book?: string;
  /** A page (1-based) or a mark on that book, as recorded in annotations.json. */
  page?: number;
  annotationId?: string;
  state?: "in-box" | "told" | "asked";
  minutesAgo: number;
}

/**
 * replies.json: what the faux model answers. The first rule whose `match` (a
 * regular expression) finds the reader's last message wins; its steps are
 * spent one per model call, a tool step making the call a tool call.
 */
export type ReplyStep =
  | string
  | {
      tool: string;
      args: Record<string, unknown>;
      /** How long the model takes before it calls the tool, so a scripted step can stand for a slow one. */
      delayMs?: number;
    };

/** How long the faux model waits before it answers with this step. */
export function stepDelayMs(step: ReplyStep): number {
  return typeof step === "string" ? 0 : Math.max(0, step.delayMs ?? 0);
}
export interface ScenarioReplies {
  /** Streaming speed. Real models land around 30–60. */
  tokensPerSecond: number;
  rules: { match: string; steps: ReplyStep[] }[];
  fallback: ReplyStep[];
}

/** voice.json: the scripted call, line by line. */
export interface ScenarioVoice {
  lines: { who: "user" | "ai"; text: string; /** Pause before the line, ms. */ pauseMs?: number }[];
  /** Characters per second the transcript grows at. */
  charsPerSecond: number;
  /**
   * The call narrates a book from the moment it opens: the flag the read_aloud
   * mode will set (call-host.ts setCallNarrating, docs/reading/688).
   */
  narrating?: boolean;
}

/**
 * settings.json: the account settings the seed writes, over the app's defaults
 * (platform/app/settings.ts migrateSettings): the interface language
 * (`aiLanguage`), Lumen's name.
 */
export type ScenarioSettings = Record<string, unknown>;

/**
 * reading.json: per book key, the page (1-based) the reader left it at, as if
 * the book had been opened on this device before. Such a book needs its page
 * table in src/demo/pages/, so its length is known before it is opened.
 */
export type ScenarioReading = Record<string, {
  page: number;
  openDoubt?: { line: string; locale: Locale; annotationId?: string; minutesAgo: number };
}>;

export interface Scenario {
  name: string;
  library: ScenarioLibrary;
  threads: ScenarioThreads;
  annotations: ScenarioAnnotations;
  box: ScenarioBoxItem[];
  replies: ScenarioReplies;
  voice: ScenarioVoice;
  settings: ScenarioSettings;
  reading: ScenarioReading;
}

export const SCENARIO_PARTS = ["library", "threads", "annotations", "box", "replies", "voice", "settings", "reading"] as const;
type Part = (typeof SCENARIO_PARTS)[number];

/** Assemble a scenario from its own files over the default's. */
export function assembleScenario(
  name: string,
  own: Partial<Record<Part, unknown>>,
  fallback: Partial<Record<Part, unknown>>,
): Scenario {
  const pick = <K extends Part>(part: K): Scenario[K] => {
    const value = own[part] ?? fallback[part];
    if (value === undefined) throw new Error(`demo scenario ${name}: no ${part}.json here or in default`);
    return value as Scenario[K];
  };
  return {
    name,
    library: pick("library"),
    threads: pick("threads"),
    annotations: pick("annotations"),
    box: pick("box"),
    replies: pick("replies"),
    voice: pick("voice"),
    settings: pick("settings"),
    reading: pick("reading"),
  };
}

/** The scenario a page asks for: ?scenario=, then the last one picked, then default. */
export function pickScenarioName(search: string, remembered: string | null): string {
  return new URLSearchParams(search).get("scenario") || remembered || "default";
}

/** Which reply rule answers this text, and what it says at this step. */
export function replyStep(replies: ScenarioReplies, userText: string, step: number): ReplyStep {
  const rule = replies.rules.find((r) => new RegExp(r.match, "i").test(userText));
  const steps = rule?.steps ?? replies.fallback;
  // Past the end of a rule (the app called again after its last step): close
  // with its last text, so a turn never ends on a dangling tool call.
  if (step < steps.length) return steps[step];
  const texts = steps.filter((s): s is string => typeof s === "string");
  return texts[texts.length - 1] ?? "";
}
