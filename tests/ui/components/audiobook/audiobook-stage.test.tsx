import { afterEach, expect, test } from "bun:test";
import type {
  AudiobookLecture,
  AudiobookQaTurn,
  AudiobookStageProps,
} from "../../../../src/ui/components/audiobook/types";
import { useDom } from "../../../support/dom";

const { cleanup, fireEvent, render } = await useDom();
const { AudiobookStage } = await import(
  "../../../../src/ui/components/audiobook/index"
);

afterEach(cleanup);

function makeLecture(): AudiobookLecture {
  return {
    version: 1,
    bookId: "trade-wars-class-wars",
    bookTitle: "贸易战就是阶级战",
    focusPrompt: "聚焦全球失衡与分配结构",
    totalMinutes: 30,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    cursor: { actIndex: 0, sentenceIndex: 1, updatedAt: 1_700_000_000_000 },
    pinnedQas: [
      {
        id: "qa-pin-1",
        actId: "act-1",
        sentenceId: "s-2",
        question: "为什么高储蓄率会导致贸易顺差？",
        summary: "国内消费吸收不足时，多余产能必须通过净出口消化。",
        turns: [
          {
            role: "user",
            text: "为什么高储蓄率会导致贸易顺差？",
            createdAt: 1_700_000_000_100,
          },
          {
            role: "ai",
            text: "当企业与富裕阶层收入份额上升而居民消费不足时，总产出超过内需，差额就表现为贸易顺差。",
            createdAt: 1_700_000_000_200,
          },
        ],
        createdAt: 1_700_000_000_300,
      },
    ],
    acts: [
      {
        id: "act-1",
        index: 0,
        title: "第一幕：贸易失衡的国内根源",
        subtitle: "从关税摩擦回到收入分配",
        durationMinutes: 6,
        pageRange: [12, 34],
        status: "ready",
        cards: [
          {
            id: "card-thesis-1",
            kind: "thesis",
            eyebrow: "核心论点",
            title: "国际贸易战实质上是国内阶级分配冲突的外部映射",
            thesis:
              "高储蓄顺差国并非单纯依靠产业补贴取胜，而是内部消费份额被压低后将过剩储蓄输出到海外。",
            takeaway: "看懂汇率与关税，先看工资占 GDP 的比重。",
            pages: [14, 18],
          },
          {
            id: "card-chain-1",
            kind: "chain",
            eyebrow: "因果链条",
            title: "分配压抑如何传导为全球失衡",
            steps: [
              {
                id: "step-1",
                label: "收入向资本与高储蓄群体集中",
                detail: "劳动报酬占比下降，普通家庭边际消费倾向高却缺乏购买力。",
              },
              {
                id: "step-2",
                label: "国内总需求低于总产出",
                detail: "过剩储蓄无法在本地消费市场出清。",
              },
              {
                id: "step-3",
                label: "顺差输出与逆差国去工业化",
                detail: "顺差国依赖外需，逆差国则以举债消费承接。",
              },
            ],
            columns: [
              {
                heading: "顺差经济体",
                points: ["压低居民消费占比", "高储蓄转化为净出口"],
              },
              {
                heading: "逆差经济体",
                points: ["金融账户被动吸收资本", "制造业岗位承压"],
              },
            ],
            pages: [22],
          },
          {
            id: "card-evidence-1",
            kind: "evidence",
            eyebrow: "书中证据",
            title: "1920 年代与当代失衡的结构类比",
            quote:
              "当一个国家的富人储蓄过多而普通家庭无力消费时，顺差就会成为转嫁国内矛盾的泄洪口。",
            attribution: "Michael Pettis & Matthew C. Klein",
            figureId: "Fig. 2.1",
            figureCaption: "1990–2018 年主要顺差国居民消费占 GDP 比重变化",
            pages: [29],
          },
        ],
        sentences: [
          {
            id: "s-1",
            text: "欢迎来到《贸易战就是阶级战》的讲书现场，我们先抛开新闻里的关税数字。",
            cardId: "card-thesis-1",
            page: 14,
            starred: false,
          },
          {
            id: "s-2",
            text: "真正推动顺差扩大的，往往是国内收入分配向高储蓄群体倾斜，导致内需不足。",
            cardId: "card-chain-1",
            chainStepId: "step-2",
            page: 22,
            starred: true,
          },
          {
            id: "s-3",
            text: "两位作者用近百年的历史数据证明，失衡从来不是孤立的汇率游戏。",
            cardId: "card-evidence-1",
            page: 29,
            starred: false,
          },
        ],
      },
      {
        id: "act-2",
        index: 1,
        title: "第二幕：德国与日本的镜鉴",
        durationMinutes: 6,
        status: "ready",
        cards: [],
        sentences: [
          {
            id: "s-2-1",
            text: "在第二幕中，我们来看哈茨改革如何重塑了德国的经常账户。",
            cardId: "card-act-2",
          },
        ],
      },
      {
        id: "act-3",
        index: 2,
        title: "第三幕：金融化与美元吸收机制",
        durationMinutes: 6,
        status: "generating",
        cards: [],
        sentences: [],
      },
      {
        id: "act-4",
        index: 3,
        title: "第四幕：重塑内需与社会契约",
        durationMinutes: 6,
        status: "pending",
        cards: [],
        sentences: [],
      },
    ],
  };
}

function makeProps(
  overrides: Partial<AudiobookStageProps> = {},
): AudiobookStageProps {
  return {
    lecture: makeLecture(),
    open: true,
    minimized: false,
    playing: true,
    rate: 1,
    micActive: false,
    qaOpen: false,
    qaTurns: [],
    qaBusy: false,
    generating: true,
    companionSlot: <span data-testid="lumen-companion">Lumen Orb</span>,
    onClose: () => {},
    onMinimize: () => {},
    onExpand: () => {},
    onPlayPause: () => {},
    onSeekSentence: () => {},
    onSeekAct: () => {},
    onRateChange: () => {},
    onToggleStar: () => {},
    onJumpPage: () => {},
    onOpenQa: () => {},
    onSubmitQa: () => {},
    onResumeFromQa: () => {},
    onToggleMic: () => {},
    ...overrides,
  };
}

test("renders act rail, companion podium, and all 3 blackboard card kinds", () => {
  const { container } = render(<AudiobookStage {...makeProps()} />);

  expect(container.querySelector('[data-audiobook="stage"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="lumen-companion"]')?.textContent).toBe("Lumen Orb");

  const acts = container.querySelectorAll("[data-audiobook-act]");
  expect(acts).toHaveLength(4);
  expect(acts[0]?.getAttribute("aria-current")).toBe("step");
  expect(container.querySelector('[data-act-pulse="generating"]')).not.toBeNull();

  // Thesis card
  const thesisCard = container.querySelector('[data-card-kind="thesis"]');
  expect(thesisCard?.textContent).toContain("国际贸易战实质上是国内阶级分配冲突的外部映射");
  expect(thesisCard?.textContent).toContain("看懂汇率与关税，先看工资占 GDP 的比重。");

  // Chain card (active step highlighted + 2-column comparison)
  const chainCard = container.querySelector('[data-card-kind="chain"]');
  expect(chainCard?.getAttribute("data-card-active")).toBe("true");
  expect(
    chainCard?.querySelector('[data-chain-step-id="step-2"]')?.getAttribute("data-step-active"),
  ).toBe("true");
  expect(chainCard?.querySelector('[data-chain-comparison="true"]')?.textContent).toContain(
    "顺差经济体",
  );
  expect(chainCard?.querySelector('[data-chain-comparison="true"]')?.textContent).toContain(
    "逆差经济体",
  );

  // Evidence card
  const evidenceCard = container.querySelector('[data-card-kind="evidence"]');
  expect(evidenceCard?.textContent).toContain("Michael Pettis & Matthew C. Klein");
  expect(evidenceCard?.querySelector('[data-evidence-figure="Fig. 2.1"]')?.textContent).toContain(
    "1990–2018 年主要顺差国居民消费占 GDP 比重变化",
  );
});

test("clicking sentence seeks, clicking [p.N] jumps page, and star button toggles", () => {
  const seekCalls: Array<[number, number]> = [];
  const jumpPages: number[] = [];
  const starCalls: Array<[string, string]> = [];
  const actCalls: number[] = [];

  const { container } = render(
    <AudiobookStage
      {...makeProps({
        onSeekSentence: (actIdx, sentIdx) => seekCalls.push([actIdx, sentIdx]),
        onJumpPage: (page) => jumpPages.push(page),
        onToggleStar: (actId, sentenceId) => starCalls.push([actId, sentenceId]),
        onSeekAct: (actIdx) => actCalls.push(actIdx),
      })}
    />,
  );

  const activeSentence = container.querySelector('[data-sentence-id="s-2"]');
  expect(activeSentence?.getAttribute("aria-current")).toBe("step");

  fireEvent.click(container.querySelector('[data-sentence-seek="s-3"]')!);
  expect(seekCalls).toEqual([[0, 2]]);

  fireEvent.click(container.querySelector('[data-page-chip="18"]')!);
  fireEvent.click(container.querySelector('[data-page-chip="29"]')!);
  expect(jumpPages).toEqual([18, 29]);

  const starBtn = container.querySelector('[data-star-sentence="s-1"]')!;
  expect(starBtn.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(starBtn);
  expect(starCalls).toEqual([["act-1", "s-1"]]);

  // Ready act 2 seeks; pending act 4 is disabled
  fireEvent.click(container.querySelector('[data-audiobook-act="1"]')!);
  const pendingAct = container.querySelector<HTMLButtonElement>('[data-audiobook-act="3"]')!;
  expect(pendingAct.disabled).toBe(true);
  fireEvent.click(pendingAct);
  expect(actCalls).toEqual([1]);
});

test("renders pinned Q&A uncollapsed inline (right user / left AI) and progressively reveals 1 preview sentence", () => {
  const lecture = makeLecture();
  lecture.acts[0].sentences.push({
    id: "s-4",
    text: "这一句在更后面，暂不应该提前整段摊开。",
    cardId: "card-evidence-1",
    page: 30,
  });
  // cursor is at sentenceIndex 1 (s-2): s-1, s-2 (active + cursor), s-3 (faded preview) visible; s-4 hidden
  const { container } = render(
    <AudiobookStage {...makeProps({ lecture })} />,
  );

  expect(
    container.querySelector('[data-reading-cursor="true"]')?.getAttribute("data-reading-style"),
  ).toBe("ink-bloom");
  expect(container.querySelector('[data-sentence-preview="true"]')?.getAttribute("data-sentence-id")).toBe("s-3");
  expect(container.querySelector('[data-sentence-id="s-4"]')).toBeNull();

  const inlinePin = container.querySelector('[data-pinned-qa-inline="qa-pin-1"]')!;
  expect(inlinePin).not.toBeNull();
  expect(inlinePin.querySelector('[data-qa-role="user"]')?.textContent).toContain(
    "为什么高储蓄率会导致贸易顺差？",
  );
  expect(inlinePin.querySelector('[data-qa-role="ai"]')?.textContent).toContain(
    "当企业与富裕阶层收入份额上升而居民消费不足时",
  );
  expect(inlinePin.textContent).toContain("Back to lecture");
});

test("inline Q&A keeps both BlackboardPane and lecture text visible, submits follow-up, and resumes", () => {
  let openedQa = false;
  let resumed = false;
  let micToggled = false;
  const submitted: string[] = [];

  const qaTurns: AudiobookQaTurn[] = [
    { role: "user", text: "那美国呢？", createdAt: 100 },
    { role: "ai", text: "美国金融账户吸收了全球过剩储蓄。", createdAt: 200 },
  ];

  const { container, rerender } = render(
    <AudiobookStage
      {...makeProps({
        qaOpen: false,
        onOpenQa: () => {
          openedQa = true;
        },
        onSubmitQa: (q) => submitted.push(q),
        onResumeFromQa: () => {
          resumed = true;
        },
        onToggleMic: () => {
          micToggled = true;
        },
      })}
    />,
  );

  fireEvent.click(container.querySelector('[data-audiobook-action="open-qa"]')!);
  expect(openedQa).toBe(true);

  rerender(
    <AudiobookStage
      {...makeProps({
        qaOpen: true,
        qaTurns,
        onSubmitQa: (q) => submitted.push(q),
        onResumeFromQa: () => {
          resumed = true;
        },
        onToggleMic: () => {
          micToggled = true;
        },
      })}
    />,
  );

  // Both BlackboardPane and the active lecture prose remain visible in the same stream
  expect(container.querySelector('[data-audiobook="blackboard"]')).not.toBeNull();
  expect(container.querySelector('[data-sentence-id="s-2"]')).not.toBeNull();
  const drawer = container.querySelector('[data-audiobook="qa-drawer"]')!;
  expect(drawer).not.toBeNull();
  expect(drawer.querySelector('[data-qa-role="user"]')?.textContent).toContain("那美国呢？");
  expect(drawer.querySelector('[data-qa-role="ai"]')?.textContent).toContain(
    "美国金融账户吸收了全球过剩储蓄。",
  );

  const teleprompter = container.querySelector('[data-audiobook="teleprompter"]')!;
  // No resume key: a press on the lecture closes the question.
  expect(teleprompter.querySelector('[data-audiobook-action="resume-from-qa"]')).toBeNull();
  expect(teleprompter.textContent).not.toContain("OK");

  const input = teleprompter.querySelector<HTMLInputElement>("input")!;
  fireEvent.change(input, { target: { value: "  这和关税有什么关系？ " } });
  fireEvent.submit(teleprompter.querySelector("form")!);
  expect(submitted).toEqual(["这和关税有什么关系？"]);
  expect(input.value).toBe("");

  fireEvent.click(teleprompter.querySelector('[data-audiobook-action="toggle-mic"]')!);
  expect(micToggled).toBe(true);
  // Typing and the mic are the question's own; they do not close it.
  fireEvent.click(input);
  expect(resumed).toBe(false);

  // While a question is open a sentence is lecture to press, not a seek target.
  expect(container.querySelector("[data-sentence-seek]")).toBeNull();
  fireEvent.click(container.querySelector('[data-sentence-id="s-2"]')!);
  expect(resumed).toBe(true);
});

test("minimized mode renders floating AudiobookMiniPill and supports rate changes", () => {
  let expanded = false;
  let playPaused = false;
  const rates: number[] = [];

  const { container, rerender } = render(
    <AudiobookStage
      {...makeProps({
        minimized: false,
        onRateChange: (r) => rates.push(r),
        onExpand: () => {
          expanded = true;
        },
        onPlayPause: () => {
          playPaused = true;
        },
      })}
    />,
  );

  fireEvent.click(container.querySelector('[data-audiobook-rate="1.2"]')!);
  fireEvent.click(container.querySelector('[data-audiobook-rate="1.5"]')!);
  expect(rates).toEqual([1.2, 1.5]);

  rerender(
    <AudiobookStage
      {...makeProps({
        minimized: true,
        onExpand: () => {
          expanded = true;
        },
        onPlayPause: () => {
          playPaused = true;
        },
      })}
    />,
  );

  expect(container.querySelector('[data-audiobook="stage"]')).toBeNull();
  const pill = container.querySelector('[data-audiobook="mini-pill"]')!;
  expect(pill).not.toBeNull();
  expect(pill.textContent).toContain("第一幕：贸易失衡的国内根源");

  fireEvent.click(pill.querySelector('[data-audiobook-action="mini-play-pause"]')!);
  expect(playPaused).toBe(true);

  fireEvent.click(pill.querySelector('[data-audiobook-action="mini-expand"]')!);
  expect(expanded).toBe(true);
});

test("renders hands-free voice hint bar with live transcript", () => {
  const { container } = render(
    <AudiobookStage
      {...makeProps({
        micActive: true,
        voiceTranscript: "为什么储蓄",
      })}
    />,
  );
  const status = container.querySelector('[data-audiobook="voice-status"]');
  expect(status?.textContent).toContain("正在听：“为什么储蓄”");
});

test("renders loading and error/retry states when lecture is not ready yet", () => {
  let retried = false;
  const { container, rerender } = render(
    <AudiobookStage
      {...makeProps({
        lecture: null,
        bookTitle: "贸易战就是阶级战",
        generating: true,
        error: null,
      })}
    />,
  );

  expect(container.querySelector('[data-audiobook="stage"]')).not.toBeNull();
  expect(container.querySelector('[data-audiobook="stage-loading"]')).not.toBeNull();
  expect(container.textContent).toContain("贸易战就是阶级战");

  rerender(
    <AudiobookStage
      {...makeProps({
        lecture: null,
        bookTitle: "贸易战就是阶级战",
        generating: false,
        error: "no default AI provider configured",
        onRetry: () => {
          retried = true;
        },
      })}
    />,
  );

  expect(container.querySelector('[data-audiobook="stage-error"]')).not.toBeNull();
  expect(container.textContent).toContain("no default AI provider configured");
  fireEvent.click(container.querySelector('[data-audiobook-action="retry"]')!);
  expect(retried).toBe(true);
});
