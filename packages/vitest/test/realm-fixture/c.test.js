import { expect, it } from "vitest";

it("gets a fresh realm for a third file in the same worker", () => {
  expect(globalThis.leakedByA).toBeUndefined();
  document.body.append(document.createElement("div"));
  expect(document.querySelectorAll("div")).toHaveLength(1);
});
