// The reader owns the source and its lifetime. The live call only takes a
// snapshot at the end of the reader's speech.
let reader: (() => string | null) | null = null;

export function registerReadingFocus(read: () => string | null): () => void {
  const registration = () => read();
  reader = registration;
  return () => {
    if (reader === registration) reader = null;
  };
}

export function snapshotReadingFocus(): string | null {
  try {
    return reader?.() ?? null;
  } catch {
    // Layout may be torn down between speech and the end of a turn.
    return null;
  }
}
