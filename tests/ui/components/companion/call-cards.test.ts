import { expect, test } from "bun:test";
import { withCard, withoutCard } from "../../../../src/ui/components/companion/call-cards";

test("two results open side by side; one opened again keeps its place", () => {
  let cards = withCard([], { number: 1, text: "a" });
  cards = withCard(cards, { number: 2, text: "b" });
  cards = withCard(cards, { number: 1, text: "a" });
  expect(cards).toEqual([{ number: 1, text: "a" }, { number: 2, text: "b" }]);
});

test("closing one leaves the other open", () => {
  const cards = withoutCard([{ number: 1, text: "a" }, { number: 2, text: "b" }], 1);
  expect(cards).toEqual([{ number: 2, text: "b" }]);
});
