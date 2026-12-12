import { expect, test } from "bun:test";
import { Type } from "typebox";
import type { AgentTool } from "../../../src/legion/durable/contract";
import type { CallNote, CallTask } from "../../../src/soul/think/contract";
import type { CallBack } from "../../../src/soul/voice/front/backend";
import { createCascadeFront, resumeOffset, type FrontCard } from "../../../src/soul/voice/front/cascade";
import {
  FRONT_DUTY,
  frontIdentity,
  FRONT_TOKEN_CAP,
  estimateTokens,
  frontMessages,
  frontRequest,
} from "../../../src/soul/voice/front/context";
import type { FillerPort } from "../../../src/soul/voice/front/filler";
import { DEFAULT_COMPANION_NAME } from "../../../src/platform/app/settings";
import { buildFrontTools } from "../../../src/soul/voice/front/tools";
import type { FrontTurnMarks } from "../../../src/soul/voice/front/marks";
import type { FrontModel, FrontModelRequest } from "../../../src/soul/voice/front/model";
import { frontReasoning } from "../../../src/soul/voice/front/model";
import type { TurnActivity } from "../../../src/ai/turn-view/activity";
import { INTERRUPTED_MARK } from "../../../src/soul/voice/voice-session";

class Back {
  list: CallTask[] = [];
  dispatched: string[] = [];
  texts = new Map<number, string>();
  listeners = new Set<(note: CallNote) => void>();
  delegateTool(): AgentTool {
    return {
      name: "delegate",
      label: () => "Handing it over",
      effect: "write",
      description: "",
      parameters: Type.Object({}),
      execute: async (args) => {
        this.dispatched.push(String(args.task));
        const n = this.list.length + 1;
        this.list.push({ n, runId: `r${n}`, kind: "think", task: String(args.task), state: "running", told: false });
        return `Handed over as task ${n}.`;
      },
    };
  }
  cancel = async (n: number) => {
    const task = this.list.find((t) => t.n === n);
    if (!task) return { ok: false, reason: `There is no task ${n} on this call.` };
    if (task.state !== "running") return { ok: false, reason: `Task ${n} is already ${task.state}.` };
    task.state = "cancelled";
    return { ok: true };
  };
  tasks = () => this.list;
  text = async (n: number) => this.texts.get(n) ?? null;
  subscribe = (fn: (note: CallNote) => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
}

function setup(
  script: (req: FrontModelRequest) => Promise<void>,
  filler: FillerPort = { play: async () => false },
  place: () => string | Promise<string> = () => "Today: three labs.",
) {
  const back = new Back();
  const told: number[] = [];
  const backend: CallBack = {
    delegateTool: () => back.delegateTool(),
    cancel: back.cancel,
    tasks: back.tasks,
    text: back.text,
    told: async (n) => {
      told.push(n);
      return true;
    },
    subscribe: back.subscribe,
  };
  let clock = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const marks: FrontTurnMarks[] = [];
  const cards: FrontCard[] = [];
  const requests: FrontModelRequest[] = [];
  const model: FrontModel = async (req) => {
    requests.push(req);
    await script(req);
  };
  const written: { key: string; text: string }[] = [];
  const traced: { name: string; data?: Record<string, unknown> }[] = [];
  const front = createCascadeFront({
    model,
    backend,
    place,
    write: (l) => written.push({ key: l.key, text: l.text }),
    filler,
    locale: "zh-CN",
    marks: (m) => marks.push(m),
    trace: (name, data) => traced.push({ name, ...(data ? { data } : {}) }),
    onShow: (c) => cards.push(c),
    now: () => clock,
    setTimer: (fn, ms) => {
      const t = { at: clock + ms, fn };
      timers.push(t);
      return () => timers.splice(timers.indexOf(t), 1);
    },
  });
  const programs: number[] = [];
  front.bind({
    program: async (turn) => {
      programs.push(turn);
      return true;
    },
  });
  void front.open({} as never);
  const advance = (ms: number) => {
    clock += ms;
    for (const t of [...timers]) {
      if (t.at <= clock) {
        timers.splice(timers.indexOf(t), 1);
        t.fn();
      }
    }
  };
  return { back, told, front, marks, cards, requests, written, programs, advance, traced };
}

/** A back-half note, and the tick its text lookup takes. */
async function note(h: ReturnType<typeof setup>, n: CallNote) {
  for (const fn of h.back.listeners) fn(n);
  await new Promise((r) => setTimeout(r, 0));
}

async function ask(front: ReturnType<typeof setup>["front"], turn: number, text = "", signal = new AbortController().signal) {
  const deltas: string[] = [];
  const activity: TurnActivity[] = [];
  await front.model.ask({ turn, text, signal, onDelta: (c) => deltas.push(c), onActivity: (a) => activity.push(a) });
  return { said: deltas.join(""), activity };
}

test("the spoken request keeps past text and the captured reading focus beside the newest input", async () => {
  const h = setup(async () => {});
  const older = "Earlier reader line";
  const text = "ASR for this utterance";
  const parts = [{ audioWavBase64: "UklGRmZpcnN0" }];
  h.front.transcript.record({ role: "user", turn: 1, text: older, interrupted: false });
  h.front.transcript.record({ role: "user", turn: 2, text, interrupted: false });
  await h.front.model.ask({
    turn: 2, text, audio: parts, readingFocus: "Passage from page three",
    onDelta: () => {}, onActivity: () => {}, signal: new AbortController().signal,
  });
  const [request] = h.requests;
  expect(request?.system).toContain("Passage from page three");
  expect(request?.messages).toEqual([{ role: "user", text: `${older}\n${text}` }]);
  expect(request?.audio).toEqual({ history: [{ role: "user", text: older }], parts, hasTranscript: true });
  expect(JSON.stringify(h.written)).not.toContain(parts[0]?.audioWavBase64);
});

test("a corrected user line replaces the ASR in every subsequent request", async () => {
  const h = setup(async () => {});
  h.front.transcript.record({ role: "user", turn: 1, text: "the gray women", interrupted: false });
  h.front.transcript.record({ role: "user", turn: 1, text: "The Grey Woman.", interrupted: false, corrected: true });
  h.front.transcript.record({ role: "ai", turn: 1, text: "By Elizabeth Gaskell.", interrupted: false });
  h.front.transcript.record({ role: "user", turn: 2, text: "Tell me more.", interrupted: false });
  await ask(h.front, 2, "Tell me more.");
  expect(h.requests[0]?.messages).toEqual([
    { role: "user", text: "The Grey Woman." },
    { role: "assistant", text: "By Elizabeth Gaskell." },
    { role: "user", text: "Tell me more." },
  ]);
});

test("a sentence and a delegate in one reply: the sentence is spoken, the run sent, nothing more", async () => {
  const h = setup(async (req) => {
    req.onSent();
    req.onText("我去查一下。");
    req.onToolCall({ name: "delegate", args: { kind: "think", task: "Find X" } });
  });
  h.front.event({ kind: "speech-end", turn: 1, text: "X 是什么", silentMs: 0 });
  h.front.transcript.record({ role: "user", turn: 1, text: "X 是什么", interrupted: false });
  const r = await ask(h.front, 1, "X 是什么");
  expect(r.said).toBe("我去查一下。");
  expect(h.back.dispatched).toEqual(["Find X"]);
  expect(h.requests).toHaveLength(1);
  const m = h.marks.find((x) => x.turn === 1)!.marks;
  for (const k of ["speech-end", "request-sent", "first-byte", "delegate-sent"] as const) expect(m[k]).toBeNumber();
});

test("a reply that only hands off gets the filler line", async () => {
  const h = setup(async (req) => {
    req.onToolCall({ name: "delegate", args: { kind: "think", task: "Find Y" } });
  });
  const r = await ask(h.front, 1, "Y?");
  expect(r.said).toBe("我去想想。");
});

test("AI off leaves the voice driver the failure instead of playing the lost cue", async () => {
  const message = "AI is turned off for this account.";
  const played: string[] = [];
  const h = setup(async () => { throw new Error(message); }, {
    play: async (cue) => {
      played.push(cue);
      return true;
    },
  });
  await expect(ask(h.front, 1, "Hello")).rejects.toThrow(message);
  expect(played).toEqual([]);
});

test("a hand-off with the cue ready plays the cue and writes no line", async () => {
  const played: string[] = [];
  const h = setup(
    async (req) => {
      req.onToolCall({ name: "delegate", args: { kind: "think", task: "Find Y" } });
    },
    {
      play: async (kind, locale) => {
        played.push(`${kind}:${locale}`);
        return true;
      },
    },
  );
  const r = await ask(h.front, 1, "Y?");
  expect(played).toEqual(["thinking:zh-CN"]);
  expect(r.said).toBe("");
});

test("the trace hears each mark as it is set, the hand-off and the cue", async () => {
  const h = setup(
    async (req) => {
      req.onSent();
      req.onToolCall({ name: "delegate", args: { kind: "think", task: "Find Y" } });
    },
    { play: async () => true },
  );
  h.front.event({ kind: "speech-end", turn: 1, text: "Y?", silentMs: 0 });
  await ask(h.front, 1, "Y?");
  expect(h.traced.map((t) => t.name)).toEqual([
    "front:speech-end",
    "front:request-sent",
    "front:delegate-sent",
    "front:delegate-done",
    "front:cue",
  ]);
  expect(h.traced[4]!.data).toEqual({ turn: 1, kind: "thinking", played: true });
});

test("a task's note carries its failure reason into the trace", () => {
  const h = setup(async () => {});
  for (const fn of h.back.listeners) fn({ callId: "c", n: 1, task: "Find X", status: "done", cover: "X is Y." });
  for (const fn of h.back.listeners) fn({ callId: "c", n: 2, task: "Find Z", status: "failed", reason: "Importing a module script failed." });
  expect(h.traced.filter((t) => t.name === "front:note").map((t) => t.data)).toEqual([
    { number: 1, status: "done" },
    { number: 2, status: "failed", reason: "Importing a module script failed." },
  ]);
});

test("a reply that only calls a run back still says something, and the trace has the number and outcome", async () => {
  const h = setup(async (req) => {
    req.onToolCall({ name: "cancel", args: { number: 1, said: "天气那个不用查了" } });
  });
  h.back.list.push({ n: 1, runId: "r1", kind: "think", task: "Weather", state: "running", told: false });
  const r = await ask(h.front, 2, "天气那个不用查了");
  expect(r.said).toBe("好的。");
  expect(h.back.list[0]!.state).toBe("cancelled");
  expect(h.traced.find((t) => t.name === "front:cancel")!.data).toEqual({
    number: 1,
    said: "天气那个不用查了",
    cancelled: true,
  });
});

test("a cancel that finds the run already back says why in the trace", async () => {
  const h = setup(async (req) => {
    req.onText("好，那就这样。");
    req.onToolCall({ name: "cancel", args: { number: 1, said: "算了" } });
  });
  h.back.list.push({ n: 1, runId: "r1", kind: "think", task: "Weather", state: "done", told: false });
  const r = await ask(h.front, 2, "算了");
  expect(r.said).toBe("好，那就这样。");
  expect(h.traced.find((t) => t.name === "front:cancel")!.data).toEqual({
    number: 1,
    said: "算了",
    cancelled: false,
    reason: "Task 1 is already done.",
  });
});

test("the prompt says a wrap-up drops nothing and cancel asks for the reader's words", () => {
  expect(FRONT_DUTY).toContain("Call cancel only when the reader says they no longer want that particular request");
  expect(FRONT_DUTY).toContain("Thanks, goodbye or \"that's all\" drops nothing");
  const cancel = buildFrontTools(new Back().delegateTool(), {
    cancel: async () => "",
    readOut: async () => "",
    stopReading: async () => "",
  }).find((t) => t.name === "cancel")!;
  expect(cancel.description).toContain("Thanks, goodbye");
  expect(JSON.stringify(cancel.parameters)).toContain('"said"');
});

test("a barge-in cuts the sentence but not the run it handed off", async () => {
  const stop = new AbortController();
  const h = setup(async (req) => {
    req.onText("好，");
    req.onToolCall({ name: "delegate", args: { kind: "think", task: "Z" } });
    stop.abort();
  });
  await ask(h.front, 1, "Z?", stop.signal);
  expect(h.back.dispatched).toEqual(["Z"]);
});

test("the request is the identity and duty, the place and the list first, then the call's turns", async () => {
  const h = setup(async (req) => req.onText("嗯。"));
  h.back.list.push({ n: 1, runId: "r1", kind: "think", task: "Find X", state: "running", progress: "reading two papers", told: false });
  h.front.transcript.record({ role: "user", turn: 1, text: "好了没", interrupted: false });
  await ask(h.front, 1, "好了没");
  const sys = h.requests[0]!.system;
  // Who is speaking leads (docs/companion/90); this front was given no name.
  expect(sys.startsWith(`${frontIdentity(DEFAULT_COMPANION_NAME)}\n${FRONT_DUTY}`)).toBe(true);
  expect(sys.indexOf("Today: three labs.")).toBeLessThan(sys.indexOf("#1 | running | Find X | progress: reading two papers"));
  expect(h.requests[0]!.messages).toEqual([{ role: "user", text: "好了没" }]);
});

test("a place read off a promise is read again at every turn (the door's, with a brief open)", async () => {
  let page = 2;
  const h = setup(async (req) => req.onText("嗯。"), undefined, async () => `On page ${page} of 9.`);
  h.front.transcript.record({ role: "user", turn: 1, text: "这是什么", interrupted: false });
  await ask(h.front, 1, "这是什么");
  page = 5;
  h.front.transcript.record({ role: "user", turn: 2, text: "这页呢", interrupted: false });
  await ask(h.front, 2, "这页呢");
  expect(h.requests[0]!.system).toContain("On page 2 of 9.");
  expect(h.requests[1]!.system).toContain("On page 5 of 9.");
  expect(h.requests[1]!.system).not.toContain("On page 2 of 9.");
});

test("the prompt keeps chit-chat with the front, offers no choice when a result is back, and lets the reader stop the reading", () => {
  expect(FRONT_DUTY).toContain("Chit-chat, complaints, remarks about you or how you sound or look, thanks, and speech you cannot make sense of");
  expect(FRONT_DUTY).toContain("Never delegate them.");
  expect(FRONT_DUTY).toContain("do not answer it yourself");
  expect(FRONT_DUTY).toContain("opened on screen and read out word for word without you");
  expect(FRONT_DUTY).toContain("call stop_reading");
  expect(FRONT_DUTY).not.toContain("show");
  const names = buildFrontTools(new Back().delegateTool(), {
    cancel: async () => "",
    readOut: async () => "",
    stopReading: async () => "",
  }).map((t) => t.name);
  expect(names).toEqual(["delegate", "cancel", "read_out", "stop_reading"]);
});

test("a result back is opened and read word for word in the next gap, not while anyone is talking, with no question first", async () => {
  const h = setup(async () => {});
  h.back.texts.set(1, "X 是 Y。理由一。");
  h.front.observe({ type: "orb", phase: "speaking" });
  await note(h, { callId: "c", n: 1, task: "Find X", status: "done", cover: "X 是 Y。" });
  h.advance(3000);
  expect(h.programs).toEqual([]);
  h.front.observe({ type: "orb", phase: "listening" });
  h.front.event({ kind: "speech-duck", turn: 2 });
  h.advance(3000);
  expect(h.programs).toEqual([]);
  h.front.event({ kind: "speech-resume", turn: 2 });
  h.advance(1000);
  expect(h.programs).toEqual([]);
  expect(h.cards).toEqual([]);
  h.advance(1100);
  expect(h.programs).toEqual([-1]);
  const r = await ask(h.front, -1);
  expect(r.said).toBe("X 是 Y。理由一。");
  expect(h.cards).toEqual([{ number: 1, text: "X 是 Y。理由一。" }]);
  // No model turn: nothing asks "read it or show it".
  expect(h.requests).toEqual([]);
  h.front.transcript.record({ role: "ai", turn: -1, text: "X 是 Y。理由一。", interrupted: false });
  expect(h.told).toEqual([1]);
  expect(h.written).toEqual([]);
});

test("two results back at once are both opened and read one after the other", async () => {
  const h = setup(async () => {});
  h.back.texts.set(1, "一的结论。");
  h.back.texts.set(2, "二的结论。");
  h.front.observe({ type: "orb", phase: "listening" });
  await note(h, { callId: "c", n: 1, task: "Find X", status: "done", cover: "一的结论。" });
  await note(h, { callId: "c", n: 2, task: "Find Z", status: "done", cover: "二的结论。" });
  h.advance(2100);
  expect(h.programs).toEqual([-1]);
  const first = await ask(h.front, -1);
  expect(first.said).toBe("一的结论。");
  expect(h.cards.map((c) => c.number)).toEqual([1, 2]);
  h.front.observe({ type: "orb", phase: "speaking" });
  h.front.transcript.record({ role: "ai", turn: -1, text: "一的结论。", interrupted: false });
  h.front.observe({ type: "orb", phase: "listening" });
  h.advance(2100);
  expect(h.programs).toEqual([-1, -2]);
  const second = await ask(h.front, -2);
  expect(second.said).toBe("二的结论。");
  h.front.transcript.record({ role: "ai", turn: -2, text: "二的结论。", interrupted: false });
  expect(h.told).toEqual([1, 2]);
  expect(h.requests).toEqual([]);
});

test("\"I'll read it myself\" during a reading stops it for good: on screen, told, the next one not read either", async () => {
  const h = setup(async (req) => req.onToolCall({ name: "stop_reading", args: {} }));
  h.back.texts.set(1, "第一句。第二句。");
  h.back.texts.set(2, "另一个。");
  h.front.observe({ type: "orb", phase: "listening" });
  await note(h, { callId: "c", n: 1, task: "Find X", status: "done", cover: "第一句。" });
  await note(h, { callId: "c", n: 2, task: "Find Z", status: "done", cover: "另一个。" });
  h.advance(2100);
  await ask(h.front, -1);
  h.front.transcript.record({ role: "ai", turn: -1, text: `第一句。\n${INTERRUPTED_MARK}`, interrupted: true });
  expect(h.told).toEqual([]);
  h.front.observe({ type: "orb", phase: "thinking" });
  const r = await ask(h.front, 3, "我自己看");
  expect(r.said).toBe("好的。");
  expect(h.told.sort()).toEqual([1, 2]);
  // Opened again is the same card: the screen keeps one per number (call-cards.ts).
  expect([...new Set(h.cards.map((c) => c.number))]).toEqual([1, 2]);
  expect(h.traced.find((t) => t.name === "front:stop-reading")!.data).toEqual({ numbers: [1, 2] });
  expect(h.requests[0]!.tools.map((t) => t.name)).toContain("stop_reading");
  h.front.observe({ type: "orb", phase: "listening" });
  h.advance(10000);
  expect(h.programs).toEqual([-1]);
  // Nothing left to stop: the next turn is not offered the tool.
  await ask(h.front, 4, "谢谢");
  expect(h.requests[1]!.tools.map((t) => t.name)).not.toContain("stop_reading");
});

test("cut off with anything else: the front answers, the cut one waits for \"go on\", the next one is read at the next gap", async () => {
  const h = setup(async (req) => req.onText("嗯，在的。"));
  h.back.texts.set(1, "第一句。第二句。");
  h.back.texts.set(2, "另一个。");
  h.front.observe({ type: "orb", phase: "listening" });
  await note(h, { callId: "c", n: 1, task: "Find X", status: "done", cover: "第一句。" });
  await note(h, { callId: "c", n: 2, task: "Find Z", status: "done", cover: "另一个。" });
  h.advance(2100);
  await ask(h.front, -1);
  h.front.transcript.record({ role: "ai", turn: -1, text: `第一句。\n${INTERRUPTED_MARK}`, interrupted: true });
  h.front.observe({ type: "orb", phase: "thinking" });
  const r = await ask(h.front, 3, "你还在吗");
  expect(r.said).toBe("嗯，在的。");
  h.front.observe({ type: "orb", phase: "listening" });
  h.advance(2100);
  expect(h.programs).toEqual([-1, -2]);
  expect((await ask(h.front, -2)).said).toBe("另一个。");
  expect(h.told).toEqual([]);
});

test("a run that failed, or came back with nothing to read, gets the front's one sentence at the gap", async () => {
  const h = setup(async (req) => req.onText("那个没查成。"));
  h.front.observe({ type: "orb", phase: "listening" });
  await note(h, { callId: "c", n: 1, task: "Find X", status: "failed", reason: "offline" });
  await note(h, { callId: "c", n: 2, task: "Find Z", status: "done", cover: "" });
  h.advance(2100);
  expect(h.programs).toEqual([-1]);
  const r = await ask(h.front, -1);
  expect(r.said).toBe("那个没查成。");
  expect(h.requests[0]!.tools).toEqual([]);
  const asked = h.requests[0]!.messages[h.requests[0]!.messages.length - 1]!.text;
  expect(asked).toContain("#1 (Find X) failed: offline");
  expect(asked).toContain("#2 (Find Z) came back with nothing to read");
  expect(asked).not.toContain("show");
  expect(h.cards).toEqual([]);
});

test("a result back waits out the user's whole turn: speech-stop opens it, speech-end closes it", async () => {
  const h = setup(async () => {});
  h.back.texts.set(1, "X is Y.");
  h.front.observe({ type: "orb", phase: "listening" });
  h.front.event({ kind: "speech-duck", turn: 3 });
  h.front.event({ kind: "speech-stop", turn: 4, cut: { utterance: -1, sentence: -1, charOffset: -1, playedMs: 0 } });
  await note(h, { callId: "c", n: 1, task: "Find X", status: "done", cover: "X is Y." });
  h.advance(5000);
  expect(h.programs).toEqual([]);
  h.front.event({ kind: "speech-end", turn: 4, text: "", silentMs: 0 });
  h.advance(2100);
  expect(h.programs).toEqual([-1]);
});

test("a notice cut off by the user is said at the next gap, once, together with what came in since", async () => {
  const cut = new AbortController();
  let notices = 0;
  const h = setup(async (req) => {
    notices++;
    if (notices === 1) {
      // The 10-15 run: the user started talking while the request was out.
      await new Promise((r) => cut.signal.addEventListener("abort", r));
      throw new Error("Request was aborted");
    }
    req.onText("两个都没查成。");
  });
  h.front.observe({ type: "orb", phase: "listening" });
  for (const fn of h.back.listeners) fn({ callId: "c", n: 1, task: "Find X", status: "failed", reason: "offline" });
  h.advance(2100);
  expect(h.programs).toEqual([-1]);
  const first = ask(h.front, -1, "", cut.signal);
  h.front.observe({ type: "orb", phase: "thinking" });
  // The user talks over it; a second result comes back meanwhile.
  h.front.event({ kind: "speech-duck", turn: 1 });
  h.front.event({ kind: "speech-stop", turn: 2, cut: { utterance: -1, sentence: -1, charOffset: -1, playedMs: 0 } });
  h.front.observe({ type: "orb", phase: "listening" });
  for (const fn of h.back.listeners) fn({ callId: "c", n: 2, task: "Find Z", status: "failed", reason: "timed out" });
  h.front.event({ kind: "speech-end", turn: 2, text: "周末读什么？", silentMs: 0 });
  h.front.observe({ type: "abort", turn: -1 });
  h.front.observe({ type: "orb", phase: "thinking" });
  cut.abort();
  await first;
  expect(h.traced.some((t) => t.name === "front:notify-requeued")).toBe(true);
  // The reply to the user's turn: no gap, so nothing is said.
  h.advance(3000);
  h.front.observe({ type: "orb", phase: "speaking" });
  h.advance(3000);
  expect(h.programs).toEqual([-1]);
  h.front.observe({ type: "orb", phase: "listening" });
  h.advance(1900);
  expect(h.programs).toEqual([-1]);
  h.advance(200);
  expect(h.programs).toEqual([-1, -2]);
  const r = await ask(h.front, -2);
  expect(r.said).toContain("两个都没查成");
  const asked = h.requests[1]!.messages[h.requests[1]!.messages.length - 1]!.text;
  expect(asked).toContain("#1 (Find X) failed: offline");
  expect(asked).toContain("#2 (Find Z) failed: timed out");
  // Said once: later gaps bring nothing back.
  h.front.observe({ type: "orb", phase: "speaking" });
  h.front.observe({ type: "orb", phase: "listening" });
  h.advance(10000);
  expect(h.programs).toEqual([-1, -2]);
  expect(h.requests).toHaveLength(2);
});

test("read_out speaks the original without the model; told only when heard to the end", async () => {
  let call = 0;
  const h = setup(async (req) => {
    call++;
    if (call === 1) req.onToolCall({ name: "read_out", args: { number: 1 } });
  });
  h.back.texts.set(1, "第一句结论。第二句理由。第三句。");
  await ask(h.front, 1, "念吧");
  h.front.observe({ type: "orb", phase: "listening" });
  expect(h.programs).toEqual([-1]);
  const r = await ask(h.front, -1);
  expect(r.said).toBe("第一句结论。第二句理由。第三句。");
  expect(h.requests).toHaveLength(1);
  // Cut in the second sentence: not told, and the next read starts there.
  h.front.transcript.record({ role: "ai", turn: -1, text: `第一句结论。第二句理由。\n${INTERRUPTED_MARK}`, interrupted: true });
  expect(h.told).toEqual([]);
  expect(h.written).toEqual([]);
  call = 0;
  await ask(h.front, 2, "接着念");
  h.front.observe({ type: "orb", phase: "thinking" });
  h.front.observe({ type: "orb", phase: "listening" });
  const again = await ask(h.front, -2);
  expect(again.said).toBe("第二句理由。第三句。");
  h.front.transcript.record({ role: "ai", turn: -2, text: "第二句理由。第三句。", interrupted: false });
  expect(h.told).toEqual([1]);
});

test("stop_reading with a number stops that one alone; the other is still read", async () => {
  const h = setup(async (req) => req.onToolCall({ name: "stop_reading", args: { number: 2 } }));
  h.back.texts.set(1, "一。");
  h.back.texts.set(2, "二。");
  h.front.observe({ type: "orb", phase: "speaking" });
  await note(h, { callId: "c", n: 1, task: "A", status: "done", cover: "一。" });
  await note(h, { callId: "c", n: 2, task: "B", status: "done", cover: "二。" });
  await ask(h.front, 3, "第二个我自己看");
  expect(h.cards).toEqual([{ number: 2, text: "二。" }]);
  expect(h.told).toEqual([2]);
  h.front.observe({ type: "orb", phase: "listening" });
  h.advance(2100);
  expect(h.programs).toEqual([-1]);
  expect((await ask(h.front, -1)).said).toBe("一。");
});

test("resumeOffset starts at the sentence the cut fell in", () => {
  expect(resumeOffset(`第一句。第二`)).toBe(4);
  expect(resumeOffset(`One. Two`)).toBe(4);
  expect(resumeOffset("only")).toBe(0);
});

test("the call's turns: ten at most, alternating, within the budget", () => {
  const lines = [{ role: "ai" as const, text: "你好" }];
  for (let i = 0; i < 15; i++) {
    lines.push({ role: "user" as never, text: `问${i}` }, { role: "ai", text: `答${i}` });
  }
  lines.push({ role: "ai", text: "刚才那个想好了" });
  const msgs = frontMessages(lines, FRONT_TOKEN_CAP);
  expect(msgs.filter((m) => m.role === "user")).toHaveLength(10);
  expect(msgs[msgs.length - 1]).toEqual({ role: "assistant", text: "答14\n刚才那个想好了" });
  const tight = frontMessages(lines, 12);
  expect(tight[0]!.role).toBe("user");
  expect(tight.reduce((n, m) => n + estimateTokens(m.text), 0)).toBeLessThanOrEqual(12);
  expect(frontMessages([{ role: "ai", text: "hi" }], 100)[0]).toEqual({ role: "user", text: "(the call opened)" });
  const req = frontRequest({ place: "x".repeat(20000), list: [], lines: [] });
  expect(estimateTokens(req.system)).toBeLessThan(FRONT_TOKEN_CAP);
});

test("thinking: off passes none; a model that cannot turn it off gets its lowest", () => {
  const base = { id: "m", reasoning: true } as never as Parameters<typeof frontReasoning>[0];
  expect(frontReasoning(base, "off")).toBeUndefined();
  expect(frontReasoning(base, "low")).toBe("low");
  expect(frontReasoning({ ...base, reasoning: false }, "low")).toBeUndefined();
  const always = { ...base, thinkingLevelMap: { off: null, minimal: null } } as typeof base;
  expect(frontReasoning(always, "off")).toBe("low");
});
