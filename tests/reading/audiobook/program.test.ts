import { expect, test } from "bun:test";
import {
  createAudiobookProgram,
  cursorToSegmentIndex,
  segmentIndexToCursor,
  type AudiobookLecture,
} from "../../../src/reading/audiobook";

function makeLecture(): AudiobookLecture {
  return {
    version: 1,
    bookId: "book-1",
    bookTitle: "贸易战就是阶级战",
    focusPrompt: "收入分配",
    totalMinutes: 30,
    createdAt: 1,
    updatedAt: 1,
    cursor: { actIndex: 1, sentenceIndex: 1, updatedAt: 1 },
    pinnedQas: [],
    acts: [
      {
        id: "act-1",
        index: 0,
        title: "第一幕",
        durationMinutes: 15,
        status: "ready",
        cards: [],
        sentences: [
          { id: "s1", text: "第一句。", cardId: "c1" },
          { id: "s2", text: "第二句。", cardId: "c1" },
        ],
      },
      {
        id: "act-2",
        index: 1,
        title: "第二幕",
        durationMinutes: 15,
        status: "ready",
        cards: [],
        sentences: [
          { id: "s3", text: "第三句。", cardId: "c2" },
          { id: "s4", text: "第四句。", cardId: "c2" },
        ],
      },
      {
        id: "act-3",
        index: 2,
        title: "第三幕",
        durationMinutes: 10,
        status: "pending",
        cards: [],
        sentences: [],
      },
    ],
  };
}

test("createAudiobookProgram exposes Broadcaster role, linear segments, and streaming total", () => {
  let lecture = makeLecture();
  const program = createAudiobookProgram({
    getLecture: () => lecture,
  });

  expect(program.id).toBe("audiobook:book-1");
  expect(program.title).toBe("贸易战就是阶级战");
  expect(program.role.kind).toBe("broadcaster");
  expect(program.role.allowsCallIn).toBe(true);
  // Act 3 is still pending, so totalSegments() stays null until all acts are ready.
  expect(program.totalSegments()).toBeNull();
  expect(program.segmentAt(0)?.text).toBe("第一句。");
  expect(program.segmentAt(2)?.meta).toMatchObject({
    actId: "act-2",
    actIndex: 1,
    sentenceId: "s3",
    sentenceIndex: 0,
  });
  expect(program.segmentAt(4)).toBeNull();

  lecture = {
    ...lecture,
    acts: lecture.acts.map((act) =>
      act.id === "act-3"
        ? { ...act, status: "ready", sentences: [{ id: "s5", text: "第五句。", cardId: "c3" }] }
        : act,
    ),
  };
  expect(program.totalSegments()).toBe(5);
  expect(program.segmentAt(4)?.text).toBe("第五句。");
});

test("cursorToSegmentIndex and segmentIndexToCursor round-trip across acts", () => {
  const lecture = makeLecture();
  expect(cursorToSegmentIndex(lecture, { actIndex: 0, sentenceIndex: 1 })).toBe(1);
  expect(cursorToSegmentIndex(lecture, { actIndex: 1, sentenceIndex: 1 })).toBe(3);

  expect(segmentIndexToCursor(lecture, 0)).toEqual({ actIndex: 0, sentenceIndex: 0 });
  expect(segmentIndexToCursor(lecture, 3)).toEqual({ actIndex: 1, sentenceIndex: 1 });
  expect(segmentIndexToCursor(lecture, 99)).toEqual({ actIndex: 1, sentenceIndex: 1 });
});
