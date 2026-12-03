export interface BoxCardContext {
  title: string;
  body?: string;
  book?: string;
  page?: number;
  passage?: string;
}

const HEADER = "[Box card added to this conversation]\n";

/** A transcript note for the model. The reader sees the card part instead. */
export function boxCardContextText(context: BoxCardContext): string {
  return HEADER + JSON.stringify(context);
}

export function readBoxCardContext(text: string): BoxCardContext | null {
  const at = text.lastIndexOf(HEADER);
  if (at < 0) return null;
  try {
    const context = JSON.parse(text.slice(at + HEADER.length).split("\n", 1)[0]) as BoxCardContext | null;
    return context && typeof context.title === "string" ? context : null;
  } catch {
    return null;
  }
}
