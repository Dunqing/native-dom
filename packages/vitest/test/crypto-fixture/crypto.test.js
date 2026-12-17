import { expect, it } from "vitest";

// Node's Web Crypto loads on the page's first crypto read, not at setup.
const webcryptoLoaded = () =>
  typeof process === "undefined" || !process.moduleLoadList
    ? undefined
    : process.moduleLoadList.some((name) => /webcrypto/.test(name));

it("gives the page a crypto of its own, created on first read", () => {
  const before = webcryptoLoaded();
  const array = new Uint32Array(4);
  expect(crypto.getRandomValues(array)).toBe(array);
  expect(crypto).toBe(window.crypto);
  expect(crypto).toBeInstanceOf(Crypto);
  expect(Object.prototype.toString.call(crypto)).toBe("[object Crypto]");
  expect(typeof crypto.randomUUID()).toBe("string");
  expect(typeof crypto.subtle.digest).toBe("function");
  expect(() => crypto.getRandomValues(new Float64Array(2))).toThrow(
    expect.objectContaining({ name: "TypeMismatchError" })
  );
  expect(() => crypto.getRandomValues.call({}, new Uint8Array(2))).toThrow(TypeError);
  // Set when this file runs first in a forks or threads worker.
  if (process.env.CRYPTO_FIXTURE_FIRST) {
    expect(before).toBe(false);
    expect(webcryptoLoaded()).toBe(true);
  }
});
