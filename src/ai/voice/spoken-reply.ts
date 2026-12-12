/** Appended only when the current turn contains native user audio. */
export const SPOKEN_REPLY_INSTRUCTION = `
The current user turn includes original audio. Start your visible output with exactly one line in the form <heard>the user's exact spoken words</heard>, before any normal reply or tool call. Transcribe only the current user's speech in their original languages, in the order spoken. Preserve their wording and meaning, including repetitions and self-corrections. Do not translate, polish, paraphrase, infer missing words, answer inside the tag, or include text supplied outside the audio. If you cannot confidently transcribe the speech, output <heard></heard> instead. Then continue with your normal reply or tool calls. The <heard> line is metadata and is never shown or spoken to the user.`;

const TAG = "<heard";
const OPEN = `${TAG}>`;
const CLOSE = "</heard>";
const MAX_TRANSCRIPT_LENGTH = 4000;

/** Extract the optional first-line transcript without forwarding its markup or contents. */
export function createSpokenReply(onCorrection: (text: string) => void) {
  let phase: "start" | "transcript" | "separator" | "reply" = "start";
  let pending = "";
  let transcript = "";
  let valid = true;

  function reply(text: string): string {
    phase = "reply";
    pending = "";
    return text;
  }

  function correct() {
    const text = transcript.trim();
    const wellFormed = !/[<>\u0000-\u001f\u007f\u2028\u2029]/.test(transcript);
    transcript = "";
    if (valid && wellFormed && text) onCorrection(text);
  }

  return {
    push(delta: string): string {
      if (phase === "reply") return delta;
      pending += delta;
      if (phase === "start") {
        const start = pending.trimStart();
        if (TAG.startsWith(start)) return "";
        if (!start.startsWith(TAG) || !/[>\s/]/.test(start[TAG.length])) return reply(pending);
        valid = start.startsWith(OPEN);
        pending = start.slice(valid ? OPEN.length : TAG.length);
        phase = "transcript";
      }
      if (phase === "transcript") {
        const end = pending.indexOf(CLOSE);
        if (end < 0) {
          if (pending.length > MAX_TRANSCRIPT_LENGTH + CLOSE.length - 1) {
            valid = false;
            pending = pending.slice(1 - CLOSE.length);
          }
          return "";
        }
        if (end <= MAX_TRANSCRIPT_LENGTH) transcript = pending.slice(0, end);
        pending = pending.slice(end + CLOSE.length);
        phase = "separator";
      }
      const separator = /^[ \t]*\r?\n/.exec(pending);
      if (separator) {
        correct();
        return reply(pending.slice(separator[0].length));
      }
      if (/^[ \t]*\r?$/.test(pending)) return "";
      return reply(pending);
    },
    finish(): string {
      if (phase === "separator" && /^[ \t]*$/.test(pending)) correct();
      if (phase === "start" && pending.trimStart().length <= 1) return reply(pending);
      return reply("");
    },
  };
}
