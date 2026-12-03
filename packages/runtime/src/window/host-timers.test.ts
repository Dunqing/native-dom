import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";
import { resetWindow } from "../window-reset.js";

it("stops counting a timer as pending however it is cleared", () => {
  // A Node Timeout handle, its id (which docs/migration.md recommends) and the id as a
  // string all clear the timer; so do the Timeout's own close() and [Symbol.dispose](),
  // and, as in Chromium, the other clear function.
  const ways: Array<[string, (window: Window, handle: NodeJS.Timeout) => void]> = [
    ["handle", (window, handle) => window.clearTimeout(handle as unknown as number)],
    ["id", (window, handle) => window.clearTimeout(Number(handle))],
    ["string id", (window, handle) => window.clearTimeout(String(Number(handle)) as never)],
    ["close()", (_window, handle) => handle.close()],
    ["[Symbol.dispose]()", (_window, handle) => handle[Symbol.dispose]()],
    ["clearInterval", (window, handle) => window.clearInterval(handle as unknown as number)]
  ];
  for (const [name, clear] of ways) {
    const window = new Window();
    const timeout = window.setTimeout(() => {}, 1000) as unknown as NodeJS.Timeout;
    const interval = window.setInterval(() => {}, 1000) as unknown as NodeJS.Timeout;
    clear(window, timeout);
    clear(window, interval);
    expect([name, resetWindow(window)]).toMatchObject([name, { timeouts: 0, intervals: 0 }]);
    window.close();
  }
});

it("does not run queued microtasks after the window closes", async () => {
  const window = new Window();
  let called = false;

  window.queueMicrotask(() => {
    called = true;
  });
  window.close();
  await Promise.resolve();

  expect(called).toBe(false);
});
