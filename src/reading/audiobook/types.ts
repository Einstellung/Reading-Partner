// Canonical Data Contract for the 30-minute progressive EPUB audiobook lecture
// domain (`src/reading/audiobook/types.ts`). Keep the exported type definitions
// aligned with the shared domain contract.

import { asArray, asText, isObject } from "../../platform/std/json";

export type AudiobookCardKind = "thesis" | "chain" | "evidence";

export interface AudiobookThesisCard {
  id: string;
  kind: "thesis";
  eyebrow?: string;
  title: string;
  thesis: string;
  takeaway: string;
  pages?: number[];
}

export interface AudiobookChainStep {
  id: string;
  label: string;
  detail: string;
}

export interface AudiobookComparisonColumn {
  heading: string;
  points: string[];
}

export interface AudiobookChainCard {
  id: string;
  kind: "chain";
  eyebrow?: string;
  title: string;
  steps?: AudiobookChainStep[];
  columns?: AudiobookComparisonColumn[];
  pages?: number[];
}

export interface AudiobookEvidenceCard {
  id: string;
  kind: "evidence";
  eyebrow?: string;
  title: string;
  quote?: string;
  attribution?: string;
  figureId?: string;
  figureCaption?: string;
  pages?: number[];
}

export type AudiobookBoardCard = AudiobookThesisCard | AudiobookChainCard | AudiobookEvidenceCard;

export interface AudiobookQaTurn {
  role: "user" | "ai";
  text: string;
  createdAt: number;
}

export interface AudiobookPinnedQa {
  id: string;
  actId: string;
  sentenceId: string;
  question: string;
  summary: string;
  turns: AudiobookQaTurn[];
  createdAt: number;
}

export type AudiobookSentenceSource = "book" | "external";

export interface AudiobookSentence {
  id: string;
  text: string;
  cardId: string;
  chainStepId?: string;
  page?: number;
  source?: AudiobookSentenceSource;
  starred?: boolean;
}

export type AudiobookActStatus = "pending" | "generating" | "ready" | "error";

export interface AudiobookAct {
  id: string;
  index: number;
  title: string;
  subtitle?: string;
  durationMinutes: number;
  pageRange?: [number, number];
  sourceChapters?: number[];
  hookQuestion?: string;
  closingBridge?: string;
  status: AudiobookActStatus;
  cards: AudiobookBoardCard[];
  sentences: AudiobookSentence[];
}

export interface AudiobookCursor {
  actIndex: number;
  sentenceIndex: number;
  updatedAt: number;
}

export interface AudiobookLecture {
  version: 1;
  bookId: string;
  bookTitle: string;
  focusPrompt?: string;
  totalMinutes: number;
  createdAt: number;
  updatedAt: number;
  acts: AudiobookAct[];
  pinnedQas: AudiobookPinnedQa[];
  cursor: AudiobookCursor;
}

export const AUDIOBOOK_LECTURE_VERSION = 1 as const;

function asPositiveInt(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return undefined;
  const rounded = Math.round(n);
  return rounded >= 1 ? rounded : undefined;
}

function asNonNegInt(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  const floored = Math.floor(n);
  return floored >= 0 ? floored : fallback;
}

function asFiniteNumber(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function uniquePositiveInts(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ints: number[] = [];
  for (const item of raw) {
    const n = asPositiveInt(item);
    if (n !== undefined && !ints.includes(n)) ints.push(n);
  }
  return ints.length > 0 ? ints : undefined;
}

function normalizePageRange(raw: unknown): [number, number] | undefined {
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const start = asPositiveInt(raw[0]);
  const end = asPositiveInt(raw[1]);
  if (start === undefined || end === undefined) return undefined;
  return start <= end ? [start, end] : [end, start];
}

function normalizeCard(raw: unknown): AudiobookBoardCard | null {
  if (!isObject(raw)) return null;
  const id = asText(raw.id);
  const kind = raw.kind;
  const title = asText(raw.title);
  if (!id || !title) return null;
  const eyebrow = asText(raw.eyebrow) || undefined;
  const pages = uniquePositiveInts(raw.pages);

  if (kind === "thesis") {
    const thesis = asText(raw.thesis);
    const takeaway = asText(raw.takeaway);
    if (!thesis && !takeaway) return null;
    return {
      id,
      kind: "thesis",
      ...(eyebrow ? { eyebrow } : {}),
      title,
      thesis,
      takeaway,
      ...(pages ? { pages } : {}),
    };
  }

  if (kind === "chain") {
    const steps: AudiobookChainStep[] = [];
    for (const entry of asArray(raw.steps)) {
      if (!isObject(entry)) continue;
      const stepId = asText(entry.id);
      const label = asText(entry.label);
      const detail = asText(entry.detail);
      if (stepId && (label || detail)) {
        steps.push({ id: stepId, label: label || detail, detail });
      }
    }
    const columns: AudiobookComparisonColumn[] = [];
    for (const entry of asArray(raw.columns)) {
      if (!isObject(entry)) continue;
      const heading = asText(entry.heading);
      const points = asArray(entry.points)
        .map((p) => asText(p))
        .filter((p) => p.length > 0);
      if (heading || points.length > 0) {
        columns.push({ heading: heading || "Column", points });
      }
    }
    if (steps.length === 0 && columns.length === 0) return null;
    return {
      id,
      kind: "chain",
      ...(eyebrow ? { eyebrow } : {}),
      title,
      ...(steps.length > 0 ? { steps } : {}),
      ...(columns.length > 0 ? { columns } : {}),
      ...(pages ? { pages } : {}),
    };
  }

  if (kind === "evidence") {
    const quote = asText(raw.quote) || undefined;
    const attribution = asText(raw.attribution) || undefined;
    const figureId = asText(raw.figureId) || undefined;
    const figureCaption = asText(raw.figureCaption) || undefined;
    if (!quote && !figureId && !figureCaption) return null;
    return {
      id,
      kind: "evidence",
      ...(eyebrow ? { eyebrow } : {}),
      title,
      ...(quote ? { quote } : {}),
      ...(attribution ? { attribution } : {}),
      ...(figureId ? { figureId } : {}),
      ...(figureCaption ? { figureCaption } : {}),
      ...(pages ? { pages } : {}),
    };
  }

  return null;
}

function normalizeSentence(raw: unknown): AudiobookSentence | null {
  if (!isObject(raw)) return null;
  const id = asText(raw.id);
  const text = asText(raw.text);
  const cardId = asText(raw.cardId);
  if (!id || !text || !cardId) return null;
  const chainStepId = asText(raw.chainStepId) || undefined;
  const page = asPositiveInt(raw.page);
  const source: AudiobookSentenceSource | undefined =
    raw.source === "book" || raw.source === "external" ? raw.source : undefined;
  const starred = typeof raw.starred === "boolean" ? raw.starred : undefined;
  return {
    id,
    text,
    cardId,
    ...(chainStepId ? { chainStepId } : {}),
    ...(page !== undefined ? { page } : {}),
    ...(source ? { source } : {}),
    ...(starred !== undefined ? { starred } : {}),
  };
}

function normalizeActStatus(raw: unknown): AudiobookActStatus {
  if (raw === "pending" || raw === "generating" || raw === "ready" || raw === "error") {
    return raw;
  }
  return "pending";
}

function normalizeAct(raw: unknown, fallbackIndex: number): AudiobookAct | null {
  if (!isObject(raw)) return null;
  const id = asText(raw.id) || `act-${fallbackIndex + 1}`;
  const title = asText(raw.title);
  if (!title) return null;
  const index = asNonNegInt(raw.index, fallbackIndex);
  const subtitle = asText(raw.subtitle) || undefined;
  const durationMinutes = Math.max(1, asFiniteNumber(raw.durationMinutes, 5));
  const pageRange = normalizePageRange(raw.pageRange);
  const sourceChapters = uniquePositiveInts(raw.sourceChapters);
  const hookQuestion = asText(raw.hookQuestion) || undefined;
  const closingBridge = asText(raw.closingBridge) || undefined;
  const status = normalizeActStatus(raw.status);
  const cards = asArray(raw.cards)
    .map(normalizeCard)
    .filter((c): c is AudiobookBoardCard => c !== null);
  const sentences = asArray(raw.sentences)
    .map(normalizeSentence)
    .filter((s): s is AudiobookSentence => s !== null);

  return {
    id,
    index,
    title,
    ...(subtitle ? { subtitle } : {}),
    durationMinutes,
    ...(pageRange ? { pageRange } : {}),
    ...(sourceChapters ? { sourceChapters } : {}),
    ...(hookQuestion ? { hookQuestion } : {}),
    ...(closingBridge ? { closingBridge } : {}),
    status,
    cards,
    sentences,
  };
}

function normalizeQaTurn(raw: unknown): AudiobookQaTurn | null {
  if (!isObject(raw)) return null;
  if (raw.role !== "user" && raw.role !== "ai") return null;
  const text = asText(raw.text);
  if (!text) return null;
  return {
    role: raw.role,
    text,
    createdAt: asFiniteNumber(raw.createdAt, 0),
  };
}

function normalizePinnedQa(raw: unknown): AudiobookPinnedQa | null {
  if (!isObject(raw)) return null;
  const id = asText(raw.id);
  const actId = asText(raw.actId);
  const sentenceId = asText(raw.sentenceId);
  const question = asText(raw.question);
  const summary = asText(raw.summary);
  if (!id || !actId || !sentenceId || !question) return null;
  const turns = asArray(raw.turns)
    .map(normalizeQaTurn)
    .filter((t): t is AudiobookQaTurn => t !== null);
  return {
    id,
    actId,
    sentenceId,
    question,
    summary: summary || question,
    turns,
    createdAt: asFiniteNumber(raw.createdAt, 0),
  };
}

function normalizeCursor(raw: unknown, acts: readonly AudiobookAct[]): AudiobookCursor {
  const obj = isObject(raw) ? raw : {};
  const maxAct = Math.max(0, acts.length - 1);
  const actIndex = Math.min(maxAct, asNonNegInt(obj.actIndex, 0));
  const sentenceCount = acts[actIndex]?.sentences.length ?? 0;
  const maxSentence = Math.max(0, sentenceCount - 1);
  const sentenceIndex = Math.min(maxSentence, asNonNegInt(obj.sentenceIndex, 0));
  const updatedAt = asFiniteNumber(obj.updatedAt, 0);
  return { actIndex, sentenceIndex, updatedAt };
}

/**
 * Validate and normalize persisted JSON into an `AudiobookLecture`.
 * Returns `null` when the payload is not a version-1 lecture with a `bookId`.
 */
export function normalizeAudiobookLecture(raw: unknown): AudiobookLecture | null {
  if (!isObject(raw)) return null;
  if (raw.version !== AUDIOBOOK_LECTURE_VERSION) return null;
  const bookId = asText(raw.bookId);
  if (!bookId) return null;
  const bookTitle = asText(raw.bookTitle) || "Untitled";
  const focusPrompt = asText(raw.focusPrompt) || undefined;
  const acts = asArray(raw.acts)
    .map((entry, idx) => normalizeAct(entry, idx))
    .filter((a): a is AudiobookAct => a !== null)
    .sort((a, b) => a.index - b.index);
  const computedMinutes = acts.reduce((sum, a) => sum + a.durationMinutes, 0);
  const rawMinutes = asFiniteNumber(raw.totalMinutes, 0);
  const totalMinutes = rawMinutes > 0 ? rawMinutes : computedMinutes || 30;
  const createdAt = asFiniteNumber(raw.createdAt, 0);
  const updatedAt = asFiniteNumber(raw.updatedAt, createdAt);
  const pinnedQas = asArray(raw.pinnedQas)
    .map(normalizePinnedQa)
    .filter((q): q is AudiobookPinnedQa => q !== null);
  const cursor = normalizeCursor(raw.cursor, acts);

  return {
    version: AUDIOBOOK_LECTURE_VERSION,
    bookId,
    bookTitle,
    ...(focusPrompt ? { focusPrompt } : {}),
    totalMinutes,
    createdAt,
    updatedAt,
    acts,
    pinnedQas,
    cursor,
  };
}
