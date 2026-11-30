// What a thrown value says, for a log line or a message field.

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// What a thrown value calls itself: an Error's `name`, or the type of anything
// else. Not the constructor's name, which a production build minifies to a
// letter (docs/pitfall/ai/724); the error classes worth telling apart set
// `name` themselves, and a subclass that does not reads as "Error".
export function errName(e: unknown): string {
  if (e instanceof Error) return e.name || "Error";
  return typeof e;
}
