export type AudiobookVoiceIntent =
  | { kind: "ignore" }
  | { kind: "resume_lecture" }
  | { kind: "pause" }
  | { kind: "next_act" }
  | { kind: "prev_act" }
  | { kind: "repeat" }
  | { kind: "faster" }
  | { kind: "slower" }
  | { kind: "star" }
  | { kind: "minimize" }
  | { kind: "question"; question: string };

const STRIP_PUNCT_RE = /[，。！？、,.!?~～…·“”"'‘’：:\s]+/g;

const BACKCHANNELS = new Set([
  "嗯",
  "嗯嗯",
  "哦",
  "哦哦",
  "啊",
  "啊啊",
  "呃",
  "额",
  "噢",
  "哼",
  "咳",
  "uh",
  "um",
  "mm",
  "hmm",
  "mhm",
  "ah",
  "er",
]);

const NEXT_ACT_RE = /^(?:下一幕|下一章|下一段|跳到下一幕|往下跳一幕|next|nextact)$/;
const PREV_ACT_RE = /^(?:上一幕|上一章|上一段|回到上一幕|previous|prevact|back)$/;
const PAUSE_RE = /^(?:暂停|先停一下|停一下|先停|等一下|等一会|等会|休息一下|pause|stop)$/;
const RESUME_PLAY_RE =
  /^(?:继续|继续讲|继续吧|继续讲书|接着讲|往下讲|继续播|开始讲|播放|play|resume|continue|keepgoing)$/;
const REPEAT_RE = /^(?:再讲一遍|再说一遍|重听|重听一遍|没听清|重复一遍|刚才那句|repeat)$/;
const FASTER_RE = /^(?:讲快点|快一点|加速|调快|快点讲|faster|speedup)$/;
const SLOWER_RE = /^(?:讲慢点|慢一点|减速|调慢|慢点讲|slower|slowdown)$/;
const STAR_RE = /^(?:收藏这句|收藏|记一下|划重点|星标|标星|bookmark|star)$/;
const MINIMIZE_RE = /^(?:收起|看原书|回去看书|缩小|最小化|minimize)$/;

export function normalizeUtterance(raw: string): string {
  return raw.toLowerCase().replace(STRIP_PUNCT_RE, "");
}

/**
 * Classify a live voice or typed utterance during lecture playback or Q&A so
 * hands-free listeners can interrupt by just speaking and control playback by
 * voice. Inside a question everything but act navigation goes to the model,
 * which also decides when the reader is done and the lecture goes on.
 */
export function classifyAudiobookUtterance(
  rawText: string,
  options: { qaOpen: boolean },
): AudiobookVoiceIntent {
  const trimmed = rawText.trim();
  if (!trimmed) return { kind: "ignore" };

  const norm = normalizeUtterance(trimmed);
  if (!norm) return { kind: "ignore" };

  if (options.qaOpen) {
    // Inside a question, whether the reader is asking more or closing it ("懂了",
    // "好，接着讲", "got it") is the answering model's call (qa.ts
    // AUDIOBOOK_RESUME_TOKEN), so only the navigation words are taken here.
    if (NEXT_ACT_RE.test(norm)) return { kind: "next_act" };
    if (PREV_ACT_RE.test(norm)) return { kind: "prev_act" };
    if (MINIMIZE_RE.test(norm)) return { kind: "minimize" };
    return { kind: "question", question: trimmed };
  }

  if (BACKCHANNELS.has(norm)) return { kind: "ignore" };
  if (PAUSE_RE.test(norm)) return { kind: "pause" };
  if (RESUME_PLAY_RE.test(norm)) return { kind: "resume_lecture" };
  if (NEXT_ACT_RE.test(norm)) return { kind: "next_act" };
  if (PREV_ACT_RE.test(norm)) return { kind: "prev_act" };
  if (REPEAT_RE.test(norm)) return { kind: "repeat" };
  if (FASTER_RE.test(norm)) return { kind: "faster" };
  if (SLOWER_RE.test(norm)) return { kind: "slower" };
  if (STAR_RE.test(norm)) return { kind: "star" };
  if (MINIMIZE_RE.test(norm)) return { kind: "minimize" };

  if (norm.length < 2) return { kind: "ignore" };
  return { kind: "question", question: trimmed };
}
