import { expect, it } from "vitest";

it("doesn't see the other file's globals or document", () => {
  expect(globalThis.leakedByA).toBeUndefined();
  expect(document.getElementById("a")).toBeNull();
  expect(document.body.childNodes.length).toBe(0);
});
