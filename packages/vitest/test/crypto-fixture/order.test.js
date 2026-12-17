import { expect, it } from "vitest";

it("leaves another file's patch behind", () => {
  // A file before this one in the worker may have patched its own crypto.
  expect(Object.hasOwn(crypto, "getRandomValues")).toBe(false);
  crypto.getRandomValues = () => "patched";
  expect(crypto.getRandomValues()).toBe("patched");
});
