// The phone shell's navigation stack: the floor that never pops, the unwind
// that turns a named destination back into a back, and what stays on screen
// under Settings.

import { expect, test } from "bun:test";
import {
  back,
  backIsAvailable,
  baseScreen,
  canGoBack,
  goTo,
  HOME,
  INITIAL_STACK,
  push,
  resolveBack,
  screen,
  top,
  type NavStack,
  type PhoneScreen,
} from "../../../../src/ui/components/phone/nav-stack";


function kinds(stack: NavStack): string[] {
  return stack.map((s) => s.kind);
}

test("the stack starts at home and home is the floor", () => {
  expect(kinds(INITIAL_STACK)).toEqual(["home"]);
  expect(canGoBack(INITIAL_STACK)).toBe(false);
  expect(back(INITIAL_STACK)).toBe(INITIAL_STACK);
  expect(top(INITIAL_STACK)).toEqual(HOME);
});

test("push then back returns the stack it came from", () => {
  const s1 = push(INITIAL_STACK, screen("library"));
  const s2 = push(s1, { kind: "topic", topicId: "t1" });
  expect(canGoBack(s2)).toBe(true);
  expect(kinds(back(s2))).toEqual(["home", "library"]);
  expect(kinds(back(back(s2)))).toEqual(["home"]);
  expect(back(back(back(s2)))).toEqual(INITIAL_STACK);
});

test("a lesson is an entry like any other and back leaves it", () => {
  const lesson: PhoneScreen = {
    kind: "lesson",
    bookId: "h1",
    name: "BERT",
    topicId: "t1",
    path: "/books/bert.pdf",
  };
  const s = push(push(INITIAL_STACK, { kind: "topic", topicId: "t1" }), lesson);
  expect(top(s)).toBe(lesson);
  expect(backIsAvailable(s, false)).toBe(true);
  expect(kinds(back(s))).toEqual(["home", "topic"]);
  // Settings over a lesson keeps the lesson underneath it, the way it does the
  // reader: the conversation is not unmounted to show a panel.
  expect(baseScreen(push(s, screen("settings")))).toBe(lesson);
});

test("goTo pushes a destination that is not on the stack", () => {
  const s = goTo(INITIAL_STACK, screen("library"));
  expect(kinds(s)).toEqual(["home", "library"]);
  expect(kinds(goTo(s, screen("settings")))).toEqual(["home", "library", "settings"]);
});

test("goTo unwinds to a destination already on the stack instead of stacking it", () => {
  const s = goTo(goTo(INITIAL_STACK, screen("library")), { kind: "topic", topicId: "t1" });
  expect(kinds(goTo(s, screen("library")))).toEqual(["home", "library"]);
  // And the deepest screen unwinding to home is the same as backing out of all
  // of it.
  expect(kinds(goTo(s, screen("home")))).toEqual(["home"]);
});

test("goTo unwinds to the nearest copy when a kind appears twice", () => {
  const s: NavStack = [
    HOME,
    screen("library"),
    { kind: "topic", topicId: "t1" },
    screen("library"),
    { kind: "topic", topicId: "t2" },
  ];
  expect(kinds(goTo(s, screen("library")))).toEqual(["home", "library", "topic", "library"]);
});

test("a topic is pushed with its id and back drops it", () => {
  const s = push(push(INITIAL_STACK, screen("library")), { kind: "topic", topicId: "t1" });
  expect(top(s)).toEqual({ kind: "topic", topicId: "t1" });
  expect(kinds(back(s))).toEqual(["home", "library"]);
  // Opening a second one from the list stacks it: unwinding by kind would keep
  // the first topic's id, which is the wrong topic.
  const s2 = push(back(s), { kind: "topic", topicId: "t2" });
  expect((top(s2) as Extract<PhoneScreen, { kind: "topic" }>).topicId).toBe("t2");
});

test("Settings is an entry, and the screen under it keeps drawing", () => {
  const s = push(push(INITIAL_STACK, screen("library")), screen("settings"));
  expect(top(s).kind).toBe("settings");
  expect(baseScreen(s).kind).toBe("library");
  expect(kinds(back(s))).toEqual(["home", "library"]);
});

test("baseScreen falls back to home when nothing but Settings is open", () => {
  expect(baseScreen([HOME, screen("settings")]).kind).toBe("home");
  expect(baseScreen([screen("settings")]).kind).toBe("home");
});

test("back closes an open overlay before it touches the stack", () => {
  const deep: NavStack = [HOME, screen("library"), { kind: "topic", topicId: "t1" }];
  expect(resolveBack(deep, false)).toBe("pop");
  expect(resolveBack(deep, true)).toBe("dismissOverlay");
});

test("the library, a topic and a book are entries like any other (docs/70)", () => {
  const stack: NavStack = push(
    push(push(INITIAL_STACK, screen("library")), { kind: "topic", topicId: "t1" }),
    { kind: "reader", bookId: "b1", name: "A book" },
  );
  expect(kinds(stack)).toEqual(["home", "library", "topic", "reader"]);
  // Leaving the book is a pop, not a mode being left.
  expect(resolveBack(stack, false)).toBe("pop");
  expect(kinds(back(stack))).toEqual(["home", "library", "topic"]);
  expect(kinds(back(back(back(stack))))).toEqual(["home"]);
});

test("a second topic stacks rather than unwinding onto the first", () => {
  // goTo unwinds to a screen already on the stack, which is right for the info
  // screens and wrong for one that carries which topic it is: the shelf pushes.
  const one: NavStack = push(push(INITIAL_STACK, screen("library")), {
    kind: "topic",
    topicId: "t1",
  });
  const two = push(one, { kind: "topic", topicId: "t2" });
  expect(kinds(two)).toEqual(["home", "library", "topic", "topic"]);
  expect((top(two) as { topicId: string }).topicId).toBe("t2");
  expect((top(back(two)) as { topicId: string }).topicId).toBe("t1");
});

test("settings over the reader keeps the book on screen", () => {
  const reading: NavStack = push(INITIAL_STACK, {
    kind: "reader",
    bookId: "b1",
    name: "A book",
  });
  expect(baseScreen(push(reading, screen("settings"))).kind).toBe("reader");
});

test("an overlay on the floor is still something to go back from", () => {
  expect(resolveBack(INITIAL_STACK, false)).toBe("none");
  expect(resolveBack(INITIAL_STACK, true)).toBe("dismissOverlay");
  expect(backIsAvailable(INITIAL_STACK, false)).toBe(false);
  expect(backIsAvailable(INITIAL_STACK, true)).toBe(true);
  expect(backIsAvailable([HOME, screen("library")], false)).toBe(true);
});
