import { expect, test } from "bun:test";
import { errName } from "../../../src/platform/std/errors";

test("a thrown value is named by its name property, not its constructor", () => {
  class Named extends Error {
    constructor() {
      super("x");
      this.name = "NamedError";
    }
  }
  class Unnamed extends Error {}
  expect(errName(new Named())).toBe("NamedError");
  // A production build renames the class; the name property is what survives.
  expect(errName(new Unnamed())).toBe("Error");
  expect(errName(new TypeError("x"))).toBe("TypeError");
  expect(errName("oops")).toBe("string");
  expect(errName(undefined)).toBe("undefined");
});
