import { setImmediate as nodeSetImmediate } from "node:timers";
import { expect, it, vi } from "vitest";

it("lets fake timers replace and restore setImmediate", () => {
  const real = setImmediate;
  vi.useFakeTimers({ toFake: ["setImmediate", "clearImmediate"] });
  try {
    expect(setImmediate).not.toBe(real);
    let ran = false;
    setImmediate(() => {
      ran = true;
    });
    vi.runAllTimers();
    expect(ran).toBe(true);
  } finally {
    vi.useRealTimers();
  }
  expect(setImmediate).toBe(real);
});

it("keeps the realm's setImmediate when Node's is assigned back", () => {
  const realm = setImmediate;
  globalThis.setImmediate = nodeSetImmediate;
  expect(globalThis.setImmediate).toBe(realm);
  expect(realm).not.toBe(nodeSetImmediate);
});
