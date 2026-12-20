import type { ReactNode } from "react";
import type { PlayheadSnapshot } from "../../../voice/long-speech";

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

export type AudiobookBoardCard =
  | AudiobookThesisCard
  | AudiobookChainCard
  | AudiobookEvidenceCard;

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

export interface AudiobookSentence {
  id: string;
  text: string;
  cardId: string;
  chainStepId?: string;
  page?: number;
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

export interface AudiobookStageProps {
  lecture: AudiobookLecture | null;
  bookTitle?: string;
  open: boolean;
  minimized: boolean;
  playing: boolean;
  rate: number;
  playhead?: PlayheadSnapshot | null;
  micActive: boolean;
  qaOpen: boolean;
  qaTurns: AudiobookQaTurn[];
  qaBusy: boolean;
  qaSpeaking?: boolean;
  generating: boolean;
  error?: string | null;
  voiceTranscript?: string | null;
  voiceFeedback?: string | null;
  companionSlot?: ReactNode;
  onClose: () => void;
  onRetry?: () => void;
  onMinimize: () => void;
  onExpand: () => void;
  onPlayPause: () => void;
  onSeekSentence: (actIndex: number, sentenceIndex: number) => void;
  onSeekAct: (actIndex: number) => void;
  onRateChange: (rate: number) => void;
  onToggleStar: (actId: string, sentenceId: string) => void;
  onJumpPage: (page: number) => void;
  onOpenQa: () => void;
  onSubmitQa: (question: string) => void;
  onResumeFromQa: () => void;
  onToggleMic?: () => void;
  onVoiceUtterance?: (text: string) => void;
}
