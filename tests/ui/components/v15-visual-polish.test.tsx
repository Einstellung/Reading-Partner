// Pure-UI visual polish regression checks for v1.5:
//   - Shelf/Vestibule loading skeletons and cloud badges
//   - PhoneShelf directional push/pop transition classes
//   - ObservationPanel theme-aware semantic badges (no light -100 pastels) and Collapse
//   - PhoneContentsSheet single grabber handle (no duplicate bar)
//   - NewRetellDialog shadcn Checkbox adoption
//
// Run: bun test.

import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import type { Topic } from "../../../src/platform/app/topics";
import type { Observation, Statement } from "../../../src/memory";
import { useDom } from "../../support/dom";

const { act, cleanup, render } = await useDom();
afterEach(cleanup);

const { Vestibule } = await import("../../../src/ui/components/shelf/Vestibule");
const { default: PhoneShelf } = await import("../../../src/ui/components/phone/PhoneShelf");
const { default: ObservationPanel } = await import(
  "../../../src/ui/components/library/topic/ObservationPanel"
);
const { default: NewRetellDialog } = await import(
  "../../../src/ui/components/library/topic/NewRetellDialog"
);

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../../../src");

test("Vestibule shows topic card skeletons while topics are loading", async () => {
  const view = render(
    <Vestibule
      continueBook={undefined}
      topics={null}
      onContinue={() => {}}
      onOpenLibrary={() => {}}
      onOpenTopic={() => {}}
      onCreateTopic={() => {}}
    />,
  );
  expect(view.container.querySelectorAll('[data-placeholder="topic-card"]').length).toBe(3);

  await act(async () => {
    view.rerender(
      <Vestibule
        continueBook={null}
        topics={[{ id: "t1", name: "Systems", createdAt: 1, files: [] }]}
        onContinue={() => {}}
        onOpenLibrary={() => {}}
        onOpenTopic={() => {}}
        onCreateTopic={() => {}}
      />,
    );
  });
  expect(view.container.querySelectorAll('[data-placeholder="topic-card"]').length).toBe(0);
  expect(view.container.textContent).toContain("Systems");
});

test("PhoneShelf shows skeletons on load, cloud badges on synced books, and directional transitions", async () => {
  const topic: Topic = {
    id: "t1",
    name: "Distributed Systems",
    createdAt: 1,
    files: [{ path: "/books/ddia.epub", name: "DDIA.epub", addedAt: 1, hash: "h-cloud" }],
  };
  const entries = {
    "h-cloud": {
      hash: "h-cloud",
      title: "Designing Data-Intensive Applications",
      originalFilename: "DDIA.epub",
      addedAt: 1,
      format: "epub" as const,
    },
  };

  const baseProps = {
    entries,
    onOpenTopic: () => {},
    onOpenBook: () => {},
    onOpenLesson: () => {},
    onBack: () => {},
    onSay: () => {},
    onImported: async () => {},
    onChanged: async () => {},
    onNotice: () => {},
  };

  const view = render(<PhoneShelf {...baseProps} topics={null} topic={null} />);
  expect(view.container.querySelector('[data-placeholder="phone-topics"]')).not.toBeNull();
  expect(view.container.querySelector("[data-page-scaffold]")?.className).toContain("animate-phone-push");

  await act(async () => {
    view.rerender(<PhoneShelf {...baseProps} topics={[topic]} topic={topic} />);
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(view.container.querySelector("[data-page-scaffold]")?.className).toContain("animate-phone-push");
  expect(view.container.querySelector("[data-cloud-badge]")).not.toBeNull();

  await act(async () => {
    view.rerender(<PhoneShelf {...baseProps} topics={[topic]} topic={null} />);
  });
  expect(view.container.querySelector("[data-page-scaffold]")?.className).toContain("animate-phone-pop");
});

test("ObservationPanel uses theme-safe badges, skeletons on load, and Collapse disclosure", () => {
  const source = readFileSync(
    join(SRC, "ui/components/library/topic/ObservationPanel.tsx"),
    "utf8",
  );
  expect(source).not.toMatch(/\bbg-(?:sky|amber|orange|teal|green|violet|red|indigo|fuchsia)-100\b/);
  expect(source).toContain("<Collapse");

  const loadingHtml = renderToStaticMarkup(
    <ObservationPanel entries={null} statements={[]} lastDistilledAt={null} conflicts={[]} />,
  );
  expect(loadingHtml).toContain('data-placeholder="observations"');

  const entries: Observation[] = [
    {
      id: "o1",
      type: "stuck-point",
      summary: "Confuses isolation levels",
      body: "Details here.",
      updated: "2026-12-01",
      anchors: { annotationIds: [], messageIds: [] },
    } as unknown as Observation,
  ];
  const statements: Statement[] = [
    {
      id: "s1",
      kind: "profile",
      text: "Prefers concrete systems examples.",
      author: "ai",
      established: "2026-11-01",
      lastSupported: "2026-12-01",
      evidence: ["o1"],
    } as unknown as Statement,
  ];
  const populatedHtml = renderToStaticMarkup(
    <ObservationPanel entries={entries} statements={statements} lastDistilledAt={null} conflicts={[]} />,
  );
  expect(populatedHtml).toContain("bg-status-warning-bg");
  expect(populatedHtml).toContain('aria-expanded="false"');
});

test("PhoneContentsSheet delegates its grabber handle to DialogSheetContent without duplicating it", () => {
  const source = readFileSync(
    join(SRC, "ui/components/phone/reader/PhoneContentsSheet.tsx"),
    "utf8",
  );
  expect(source).not.toContain("h-[5px] w-9");
});

test("NewRetellDialog uses shadcn Checkbox instead of raw checkbox input", async () => {
  render(
    <NewRetellDialog
      open
      onOpenChange={() => {}}
      candidates={[{ bookId: "b1", title: "Book One", marks: 3 }]}
      onConfirm={() => {}}
    />,
  );
  expect(document.body.querySelector('input[type="checkbox"]')).toBeNull();
  expect(document.body.querySelector('[data-slot="checkbox"]')).not.toBeNull();
});
