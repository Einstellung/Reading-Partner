import { expect, test } from "bun:test";
import { Value } from "typebox/value";
import {
  AUDIOBOOK_TOOL_PROMPT,
  START_AUDIOBOOK_TOOL,
  buildAudiobookTools,
} from "../../../src/reading/audiobook/tool";

test("only exposes the lecture tool when enabled for an EPUB", () => {
  const onStartLecture = () => {};
  expect(buildAudiobookTools({ enabled: false, isEpub: true, onStartLecture })).toEqual([]);
  expect(buildAudiobookTools({ enabled: true, isEpub: false, onStartLecture })).toEqual([]);
  expect(buildAudiobookTools({ enabled: false, isEpub: false, onStartLecture })).toEqual([]);
  const tools = buildAudiobookTools({ enabled: true, isEpub: true, onStartLecture });
  expect(tools).toHaveLength(1);
  const [tool] = tools;
  expect(tool.name).toBe("start_book_lecture");
  expect(tool.effect).toBe("write");
  expect(tool.label({})).toBe("Starting book lecture");
});

test("the prompt directs the companion to use the lecture tool for reader requests", () => {
  expect(AUDIOBOOK_TOOL_PROMPT).toContain(START_AUDIOBOOK_TOOL);
  expect(AUDIOBOOK_TOOL_PROMPT).toContain("给我讲讲这本书");
  expect(AUDIOBOOK_TOOL_PROMPT).toContain("30分钟讲完这本书");
  expect(AUDIOBOOK_TOOL_PROMPT).toContain("start a book lecture");
});

test("the optional TypeBox focus is forwarded and the write has a receipt", async () => {
  const focuses: Array<string | undefined> = [];
  const [tool] = buildAudiobookTools({
    enabled: true,
    isEpub: true,
    onStartLecture: (focus) => focuses.push(focus),
  });
  expect(Value.Check(tool.parameters, {})).toBe(true);
  expect(Value.Check(tool.parameters, { focus: "trade-offs" })).toBe(true);
  expect(Value.Check(tool.parameters, { focus: 30 })).toBe(false);
  expect(await tool.execute({})).toMatchObject({
    text: expect.stringContaining("30-minute lecture"),
    receipt: { label: "Started book lecture", summary: "30-minute lecture on the current book" },
  });
  expect(await tool.execute({ focus: "  the author's evidence  " })).toMatchObject({
    receipt: { label: "Started book lecture", summary: "  the author's evidence  " },
  });
  expect(focuses).toEqual([undefined, "  the author's evidence  "]);
});

test("the tool waits for the start callback before reporting the lecture started", async () => {
  let started!: () => void;
  const start = new Promise<void>((resolve) => { started = resolve; });
  let completed = false;
  const [tool] = buildAudiobookTools({ enabled: true, isEpub: true, onStartLecture: () => start });
  const result = tool.execute({}).then((value) => {
    completed = true;
    return value;
  });
  await Promise.resolve();
  expect(completed).toBe(false);
  started();
  expect(await result).toMatchObject({ receipt: { label: "Started book lecture" } });
});
