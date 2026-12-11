import { expect, it } from "vitest";

it("cancels the realm's pending immediates at teardown", () => {
  // React's scheduler queues its work loop like this. The loop is always pending when the
  // realm is torn down, and must not run after teardown removed the window's globals.
  const tick = () => {
    void window.document;
    setImmediate(tick);
  };
  setImmediate(tick);
  expect(typeof setImmediate).toBe("function");
});
