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

const RESUME_BASE_RE =
  /^(?:ok|okay|好|好的|行|行吧|可以|可以了|没问题|没问题了|懂了|我懂了|ok我懂了|明白|明白了|我明白了|听懂了|清楚了|知道了|了解了|谢了|谢谢|继续|继续讲|继续吧|继续讲书|接着讲|往下讲|继续往下讲|回到讲书|回去继续|gotit|makessense|understood|continue|resume|keepgoing|backtolecture|thanks)+$/;

const CONTRAST_OR_QUESTION_RE =
  /(?:但是|不过|可是|然而|只是|为什么|为何|怎么|为啥|什么|吗|呢|\?|？)/;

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
 * hands-free listeners can interrupt by just speaking, control playback by
 * voice, and return to the lecture by saying "OK，我懂了".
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
    // Allow natural acknowledgements ("OK我懂了", "明白了继续") to exit Q&A,
    // while guarding "我懂了X，但是为什么Y？" from accidentally closing.
    const hasQuestionPivot = CONTRAST_OR_QUESTION_RE.test(trimmed);
    if (!hasQuestionPivot && RESUME_BASE_RE.test(norm)) {
      return { kind: "resume_lecture" };
    }
    if (
      hasQuestionPivot &&
      /^(?:ok|okay|好|好的|行|懂了|我懂了|明白|明白了|清楚了|知道了|gotit|understood)[，,\s]*(?:谢谢|thanks)?$/.test(
        trimmed.toLowerCase(),
      )
    ) {
      return { kind: "resume_lecture" };
    }
    if (
      /^(?:ok|okay|好|好的|行|懂了|我懂了|明白了|我明白了|听懂了|清楚了|知道了|了解了|继续|接着讲|回到讲书|gotit|understood|continue|resume)/i.test(
        norm,
      ) &&
      !hasQuestionPivot &&
      norm.length <= 14
    ) {
      return { kind: "resume_lecture" };
    }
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
