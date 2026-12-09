// Today's shelf on a real DOM: the hero's book resumes on a press,
// the topics rise in order with the New topic tile last, and an empty shelf is
// one panel that makes the first topic. Run: bun test.

import { afterEach, expect, test } from "bun:test";
import type { Topic } from "../../../../src/platform/app/topics";
import { useDom } from "../../../support/dom";

const { act, cleanup, fireEvent, render } = await useDom();
afterEach(cleanup);

// After the window is up: Vestibule reaches Radix (launch-placeholder.test.tsx).
const { Vestibule } = await import("../../../../src/ui/components/shelf/Vestibule");

const TOPICS: Topic[] = [
  { id: "t1", name: "Evolution", createdAt: 2, files: [] },
  { id: "t2", name: "Compilers", createdAt: 1, files: [] },
];

async function paint(over: Partial<Parameters<typeof Vestibule>[0]> = {}) {
  const opened: string[] = [];
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(
      <Vestibule
        continueBook={null}
        topics={TOPICS}
        onContinue={() => opened.push("continue")}
        onOpenLibrary={() => opened.push("library")}
        onOpenTopic={(t) => opened.push(`topic:${t.id}`)}
        onCreateTopic={() => {}}
        {...over}
      />,
    );
  });
  return { container: result.container, opened };
}

test("the hero's book resumes on a press", async () => {
  const book = { file: { path: "/b/selfish.pdf", name: "The Selfish Gene.pdf", addedAt: 0 }, topicName: "Evolution" };
  const { container, opened } = await paint({ continueBook: book });
  const card = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("The Selfish Gene"))!;
  // No control nested inside it.
  expect(card.querySelector("button")).toBeNull();
  fireEvent.click(card);
  expect(opened).toEqual(["continue"]);
});

test("topics rise in shelf order and the New topic tile comes last", async () => {
  const { container, opened } = await paint();
  const items = [...container.querySelectorAll("ul > li")] as HTMLElement[];
  expect(items.map((li) => li.textContent)).toEqual([
    expect.stringContaining("Evolution"),
    expect.stringContaining("Compilers"),
    "New topic",
  ]);
  expect(items.every((li) => li.className.includes("animate-rise"))).toBe(true);
  expect(items.map((li) => li.style.getPropertyValue("--i"))).toEqual(["0", "1", "2"]);
  fireEvent.click(items[1].querySelector("button")!);
  expect(opened).toEqual(["topic:t2"]);
});

test("an empty shelf is one panel whose button names the first topic", async () => {
  const { container } = await paint({ topics: [] });
  expect(container.querySelector("ul")).toBeNull();
  expect(container.textContent).toContain("No topics yet");
  const make = [...container.querySelectorAll("button")].find((b) => b.textContent === "New topic")!;
  await act(async () => {
    fireEvent.click(make);
  });
  expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
});
