import type { BoxCardContext } from "../../../box/card-context";
import type { BoxItem, BoxOrigin } from "../../../box/types";
import { MEALS_BOOK_ID, MEALS_THREAD_ID } from "../../../meals/conversation/anchor";
import { loadAnnotations } from "../../../platform/app/annotations";
import { annotationPage, chatAnchorOf, type Annotation } from "../../../platform/app/reader-contract";
import { listSupplements } from "../../../platform/app/supplements";
import { getBookThread, getThread, loadThreads } from "../../../platform/app/threads";
import { intakeIdOfItem } from "../../../reading/ingest/intake-box";
import { retellThreadKey } from "../../../reading/retell/store";
import { talkThreadKey } from "../../../reading/talk/store";
import { doorKey } from "../../../soul/door";
import { boxCover } from "./box-cards";

export function markedPassage(mark: Annotation | undefined): string | undefined {
  const exact = (mark?.quote as { exact?: unknown } | undefined)?.exact;
  return (typeof exact === "string" && exact.trim()) ||
    (typeof mark?.text === "string" && mark.text.trim()) ||
    chatAnchorOf(mark)?.text.trim() || undefined;
}

export function boxCardContext(
  item: BoxItem,
  bookTitle?: string,
  mark?: Annotation,
  originalBody?: string,
): BoxCardContext {
  const body = intakeIdOfItem(item) === null ? item.body?.trim() || originalBody?.trim() : undefined;
  const context: BoxCardContext = { title: boxCover(item), ...(body ? { body } : {}) };
  if (item.origin.place !== "book") return context;
  const page = item.origin.page ?? annotationPage(mark as { position?: { pageIndex?: number } } | undefined) ?? undefined;
  const passage = markedPassage(mark);
  return {
    ...context,
    book: bookTitle ?? item.origin.bookId,
    ...(page !== undefined ? { page } : {}),
    ...(passage ? { passage } : {}),
  };
}

function originalAddress(origin: Exclude<BoxOrigin, { place: "book" }>): { key: string; threadId?: string } | null {
  switch (origin.place) {
    case "door": return { key: doorKey(origin.date) };
    case "meals": return { key: MEALS_BOOK_ID, threadId: MEALS_THREAD_ID };
    case "talk": return { key: talkThreadKey(origin.outlineId), threadId: origin.outlineId };
    case "retell": return { key: retellThreadKey(origin.retellId), threadId: origin.retellId };
    case "briefing": return null;
  }
}

export async function loadBoxCardContext(item: BoxItem, bookTitle?: string): Promise<BoxCardContext> {
  const { origin } = item;
  const needsBody = item.source === "turn" && !item.body && !item.needsDecision;
  const loadOriginalThread = async (key: string, threadId?: string) => {
    await loadThreads(key).catch(() => ({}));
    return threadId ? getThread(key, threadId) : getBookThread(key);
  };
  const originalBody = (thread: Awaited<ReturnType<typeof loadOriginalThread>>) =>
    needsBody ? thread?.messages.find((row) => row.role === "ai" && row.ts === item.createdAt)?.text : undefined;
  if (origin.place !== "book") {
    const address = needsBody ? originalAddress(origin) : null;
    const thread = address ? await loadOriginalThread(address.key, address.threadId) : undefined;
    return boxCardContext(item, undefined, undefined, originalBody(thread));
  }

  const { bookId, annotationId, threadId } = origin;
  const byDocument = async (key: string) => {
    const thread = !annotationId || needsBody ? await loadOriginalThread(key, threadId) : undefined;
    const markId = annotationId ?? thread?.annotationId;
    const annotations = markId ? await loadAnnotations(key).catch(() => []) : [];
    return {
      mark: annotations.find((mark) => mark.id === markId),
      body: originalBody(thread),
      hasSource: !!thread || !!markId,
    };
  };
  const source = await byDocument(bookId);
  if (!source.hasSource || (annotationId && !source.mark) || (needsBody && !source.body)) {
    const supplements = await listSupplements(bookId).catch(() => []);
    for (const supplement of supplements) {
      const other = await byDocument(supplement.hash);
      source.mark ??= other.mark;
      source.body ??= other.body;
      if (other.hasSource && (!annotationId || source.mark) && (!needsBody || source.body)) break;
    }
  }
  return boxCardContext(item, bookTitle, source.mark, source.body);
}
