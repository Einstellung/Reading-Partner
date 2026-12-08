import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import CoverBand, { placeholderToneClass } from "../../../../src/ui/components/shelf/CoverBand";
import { singleCoverTile } from "../../../../src/ui/components/shelf/topic-shelf";

test("placeholderToneClass deterministically picks semantic tones without hex or dark:", () => {
  const titles = [
    "Designing Data-Intensive Applications.pdf",
    "深入理解计算机系统.pdf",
    "Thinking in Systems.epub",
    "The Art of Doing Science and Engineering.pdf",
    "Crafting Interpreters.pdf",
    "Structure and Interpretation of Computer Programs.pdf",
  ];

  const classes = titles.map((t) => placeholderToneClass(t));
  for (let i = 0; i < titles.length; i++) {
    expect(placeholderToneClass(titles[i])).toBe(classes[i]);
    expect(classes[i]).not.toContain("#");
    expect(classes[i]).not.toContain("dark:");
  }

  expect(new Set(classes).size).toBeGreaterThan(1);
});

test("CoverBand empty state has no spine overlay; non-empty initial render respects reduced motion", () => {
  const emptyHtml = renderToStaticMarkup(<CoverBand tiles={[]} />);
  expect(emptyHtml).toContain("border-dashed");
  expect(emptyHtml).not.toContain("data-cover-spine");

  const tile = singleCoverTile({
    path: "/books/sicp.pdf",
    name: "sicp.pdf",
    addedAt: 1,
  });
  const initialHtml = renderToStaticMarkup(<CoverBand tiles={tile} />);
  expect(initialHtml).toContain("motion-reduce:animate-none");
  expect(initialHtml).not.toContain("data-cover-spine");
});
