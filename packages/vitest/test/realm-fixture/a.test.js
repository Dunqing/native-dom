import { expect, it } from "vitest";

it("runs in its own realm, with that realm's DOM classes", () => {
  expect(Object.prototype.toString.call(window)).toBe("[object Window]");
  expect(Object.hasOwn(window, Symbol.toStringTag)).toBe(false);
  expect(Object.prototype.toString.call({})).toBe("[object Object]");
  globalThis.leakedByA = true;
  document.body.innerHTML = "<p id=a>a</p>";
  const p = document.getElementById("a");
  expect(p).toBeInstanceOf(HTMLElement);
  expect(Object.getPrototypeOf(p.getAttributeNames())).toBe(Array.prototype);
  let error;
  try {
    document.createElement("1");
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(DOMException);
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("InvalidCharacterError");
});
