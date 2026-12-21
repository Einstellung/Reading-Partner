// A reader's line must not be swallowed: a turn either answers it or leaves a
// failure row with Retry. Three ways it used to vanish (an iPad, 2026-12-20:
// lines accepted into the thread and nothing under them for 25 minutes):
//
//   - assembling the turn threw, outside the try around the runtime: the
//     placeholder spun for good and every later line on the thread was queued
//     as a steer into nothing;
//   - the start never came back (the runtime not opening, its storage stuck):
//     no stall watch covers a turn before its first view;
//   - the failure row lives on screen only, so a thread reopened after the
//     webview was reloaded showed the question with nothing under it.
//
// The book turn is the stand-in from tests/support/use-call.ts. Same setup as
// use-call-steer.test.tsx: static imports (pitfall 121).
import { afterEach, expect, spyOn, test } from "bun:test";
import { START_STALL_MESSAGE, useCall } from "../../../src/reading/session/use-call";
import { resetReadingTurns } from "../../../src/reading/turn/live-turns";
import * as threads from "../../../src/platform/app/threads";
import * as turn from "../../../src/reading/turn/turn";
import type { DrivenBookTurn } from "../../../src/reading/turn/book-turn-rows";
import type { CallRow } from "../../../src/reading/turn/call-state";
import type { StagedImage } from "../../../src/reading/turn/pending-images";
import type { Thread, ThreadMessage } from "../../../src/platform/app/threads";
import { useDom } from "../../support/dom";
import {
  CALL_BOOK as BOOK,
  callHost,
  callSettings,
  emptyReadingTurn,
  fakeBookTurns,
  type CallHost,
} from "../../support/use-call";

const { act, cleanup, renderHook } = await useDom();
afterEach(cleanup);
afterEach(resetReadingTurns);

const THREAD = "t1";
const MARK = "mark-1";
const MINUTE = 60_000;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function rig(stored: ThreadMessage[] = []) {
  const book = fakeBookTurns();
  const spies = [
    spyOn(threads, "getThread").mockImplementation((bookId, threadId) =>
      bookId === BOOK && threadId === THREAD ? ({ id: THREAD, messages: stored.slice() } as Thread) : undefined,
    ),
    spyOn(threads, "appendMessage").mockImplementation((_bookId, _threadId, message) => void stored.push(message)),
    spyOn(console, "error").mockImplementation(() => {}),
  ];
  const build = spyOn(turn, "buildReadingTurn").mockResolvedValue(emptyReadingTurn());
  return {
    stored,
    book,
    build,
    restore: () => {
      [...spies, build].forEach((s) => s.mockRestore());
      book.restore();
    },
  };
}
type Rig = ReturnType<typeof rig>;

function render(over: Partial<CallHost> = {}) {
  return renderHook(() => useCall<CallRow, StagedImage>(callHost(over)));
}
type View = ReturnType<typeof render>;

async function settle(fn: () => void) {
  await act(async () => {
    fn();
    await tick();
  });
}
const open = (view: View, r: Rig) =>
  settle(() =>
    view.result.current.openThread({ threadId: THREAD, annotationId: MARK, view: "bubble", anchor: { x: 0, y: 0 } }, r.stored.slice()),
  );
const rows = (view: View) => view.result.current.call!.messages;
const last = <T,>(items: readonly T[]): T => items[items.length - 1]!;
const shape = (view: View) => rows(view).map((m) => [m.role, m.text, m.failed ?? false]);

test("a turn whose assembly throws ends failed with Retry, and the next line starts a turn instead of queueing", async () => {
  const r = rig();
  try {
    r.build.mockRejectedValueOnce(new Error("the pagination file is unreadable"));
    const view = render();
    await open(view, r);
    await settle(() => view.result.current.send("why this?"));
    expect(view.result.current.isAnswering(THREAD)).toBe(false);
    expect(r.book.turns).toHaveLength(0);
    const tail = last(rows(view));
    expect(tail.role).toBe("ai");
    expect(tail.failed).toBe(true);
    expect(tail.text).toContain("the pagination file is unreadable");
    expect(view.result.current.call!.error).toBe(true);

    await settle(() => view.result.current.send("and now?"));
    expect(r.book.turns).toHaveLength(1);
    expect(r.book.last().request.line.text).toBe("and now?");
    expect(rows(view).some((m) => m.queued)).toBe(false);
  } finally {
    r.restore();
  }
});

test("a turn whose start never comes back is cut by the start watch and shown failed; one that turns up late is stopped", async () => {
  const r = rig();
  try {
    let fire!: () => void;
    let watching = 0;
    const startWatch = (onStall: () => void) => {
      fire = onStall;
      watching += 1;
      return { stop: () => void (watching -= 1) };
    };
    let arrive!: (turn: DrivenBookTurn) => void;
    let stops = 0;
    r.book.spies[1]!.mockImplementation(() => new Promise<DrivenBookTurn>((resolve) => (arrive = resolve)));
    const view = render({ startWatch });
    await open(view, r);
    await settle(() => view.result.current.send("why this?"));
    expect(view.result.current.isAnswering(THREAD)).toBe(true);
    expect(watching).toBe(1);

    await settle(() => fire());
    expect(view.result.current.isAnswering(THREAD)).toBe(false);
    expect(watching).toBe(0);
    const tail = last(rows(view));
    expect(tail.failed).toBe(true);
    expect(tail.text).toContain(START_STALL_MESSAGE);
    expect(view.result.current.call!.error).toBe(true);

    await settle(() =>
      arrive({
        steer: async () => false,
        stop: () => void (stops += 1),
        unwatch: () => {},
        ended: new Promise(() => {}),
      }),
    );
    expect(stops).toBe(1);
    expect(last(rows(view)).text).toContain(START_STALL_MESSAGE);
  } finally {
    r.restore();
  }
});

test("a turn that starts in time stops its start watch", async () => {
  const r = rig();
  try {
    let watching = 0;
    const view = render({
      startWatch: () => {
        watching += 1;
        return { stop: () => void (watching -= 1) };
      },
    });
    await open(view, r);
    await settle(() => view.result.current.send("why this?"));
    expect(r.book.turns).toHaveLength(1);
    expect(watching).toBe(0);
  } finally {
    r.restore();
  }
});

test("reopened, an old unanswered line gets its failure row back, and Retry answers it", async () => {
  const asked = Date.now() - 10 * MINUTE;
  const r = rig([
    { role: "user", text: "what is rank?", ts: asked - 2 * MINUTE },
    { role: "ai", text: "The number of independent directions.", ts: asked - 2 * MINUTE + 1 },
    { role: "user", text: "explain again", ts: asked },
  ]);
  try {
    const view = render();
    await open(view, r);
    expect(shape(view).slice(-2)).toEqual([
      ["user", "explain again", false],
      ["ai", "⚠️ No reply came back for this message.", true],
    ]);
    expect(view.result.current.call!.error).toBe(true);
    expect(r.book.turns).toHaveLength(0);
    // Opening twice puts one row, not two.
    await open(view, r);
    expect(rows(view).filter((m) => m.failed)).toHaveLength(1);

    await settle(() => view.result.current.retry());
    expect(r.book.turns).toHaveLength(1);
    expect(r.book.last().request.line).toEqual({ text: "explain again", ts: asked });
    expect(rows(view).some((m) => m.failed)).toBe(false);
    expect(view.result.current.call!.error).toBe(false);
  } finally {
    r.restore();
  }
});

test("with the runtime never started, the unanswered line is still offered", async () => {
  const r = rig([{ role: "user", text: "hello?", ts: Date.now() - 10 * MINUTE }]);
  try {
    r.book.spies[0]!.mockImplementation(() => undefined);
    const view = render();
    await open(view, r);
    expect(r.book.lookups).toEqual([]);
    expect(last(shape(view))).toEqual(["ai", "⚠️ No reply came back for this message.", true]);
  } finally {
    r.restore();
  }
});

test("a line said moments ago, an answered line, or no model to ask: nothing is offered", async () => {
  const cases: [string, ThreadMessage[], Partial<CallHost>][] = [
    ["moments ago", [{ role: "user", text: "hello?", ts: Date.now() - 5_000 }], {}],
    [
      "answered",
      [
        { role: "user", text: "hello?", ts: Date.now() - 10 * MINUTE },
        { role: "ai", text: "Hello.", ts: Date.now() - 10 * MINUTE + 1 },
      ],
      {},
    ],
    [
      "no model",
      [{ role: "user", text: "hello?", ts: Date.now() - 10 * MINUTE }],
      { settingsRef: { current: { ...callSettings, defaultModelId: "" } } },
    ],
  ];
  for (const [what, stored, over] of cases) {
    const r = rig(stored);
    try {
      const view = render(over);
      await open(view, r);
      expect([what, rows(view).some((m) => m.failed)]).toEqual([what, false]);
      expect([what, view.result.current.call!.error ?? false]).toEqual([what, false]);
    } finally {
      r.restore();
      cleanup();
    }
  }
});
