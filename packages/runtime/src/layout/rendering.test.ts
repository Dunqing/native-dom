import { expect, it, vi } from "vite-plus/test";
import { Window } from "../index.js";
import { integerTimerIdsOption, type WindowOptions } from "../window-options.js";

it("runs idle callbacks after animation frames with a deadline", async () => {
  const window = new Window();
  const calls: string[] = [];
  // Resolved by the last callback, so the check below does not depend on
  // how many timer turns the frame and both idle periods take.
  let nextPeriod!: () => void;
  const ranNextPeriod = new Promise<void>((resolve) => (nextPeriod = resolve));
  window.requestAnimationFrame(() => calls.push("frame"));
  const cancelled = window.requestIdleCallback(() => calls.push("cancelled"));
  window.requestIdleCallback((deadline) => {
    calls.push(`idle ${deadline.didTimeout} ${deadline.timeRemaining() > 0}`);
    // Requested during an idle period, so it waits for the next one.
    window.requestIdleCallback(() => {
      calls.push("next period");
      nextPeriod();
    });
  });
  window.cancelIdleCallback(cancelled);
  expect(calls).toEqual([]);
  await ranNextPeriod;
  expect(calls).toEqual(["frame", "idle false true", "next period"]);
  expect(Object.prototype.toString.call(new window.IdleDeadline(0, false, performance))).toBe(
    "[object IdleDeadline]"
  );
  expect(() => window.requestIdleCallback("x" as never)).toThrow(TypeError);

  // Fake timers drive idle periods.
  vi.useFakeTimers();
  try {
    const faked: string[] = [];
    window.requestIdleCallback(() => faked.push("idle"));
    window.requestIdleCallback((deadline) => faked.push(`timeout ${deadline.didTimeout}`), {
      timeout: 5
    });
    expect(faked).toEqual([]);
    vi.advanceTimersByTime(0);
    expect(faked).toEqual(["idle", "timeout false"]);
  } finally {
    vi.useRealTimers();
  }

  // Closing the window drops pending callbacks.
  window.requestIdleCallback(() => calls.push("after close"));
  window.close();
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(calls).not.toContain("after close");
});

it("runs animation frames on the next task with frame semantics", async () => {
  const window = new Window();
  const calls: Array<[string, number]> = [];
  let nested = 0;
  const cancelled = window.requestAnimationFrame(() => calls.push(["cancelled", 0]));
  window.requestAnimationFrame((time) => {
    calls.push(["first", time]);
    // Requested during a frame: runs in the next one.
    window.requestAnimationFrame((nextTime) => calls.push(["nested", nextTime]));
    nested = window.requestAnimationFrame(() => calls.push(["cancelled-nested", 0]));
    window.cancelAnimationFrame(third);
  });
  const third = window.requestAnimationFrame(() => calls.push(["cancelled-in-frame", 0]));
  window.requestAnimationFrame((time) => {
    calls.push(["second", time]);
    throw new Error("frame errors are reported, not fatal");
  });
  window.requestAnimationFrame((time) => calls.push(["after-error", time]));
  window.cancelAnimationFrame(cancelled);
  const errors: unknown[] = [];
  window.addEventListener("error", (event) => errors.push((event as unknown as ErrorEvent).error));

  // The frame task was queued first, so it has run once this one runs.
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(calls.map(([name]) => name)).toEqual(["first", "second", "after-error"]);
  const frameTime = calls[0][1];
  expect(calls.every(([, time]) => time === frameTime)).toBe(true);
  expect(errors).toHaveLength(1);

  window.cancelAnimationFrame(nested);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(calls.map(([name]) => name)).toEqual(["first", "second", "after-error", "nested"]);
  expect(calls[3][1]).toBeGreaterThanOrEqual(frameTime);

  // Timer handles are Node's Timeout objects by default, and clear the timer they name.
  const fired: string[] = [];
  const nodeTimeout = window.setTimeout(() => fired.push("node timeout"), 0);
  const nodeInterval = window.setInterval(() => fired.push("node interval"), 0);
  expect(typeof (nodeTimeout as unknown as NodeJS.Timeout).unref).toBe("function");
  expect(typeof (nodeInterval as unknown as NodeJS.Timeout).unref).toBe("function");
  window.clearTimeout(nodeTimeout);
  window.clearInterval(nodeInterval);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(fired).toEqual([]);

  // The internal integer-id mode (browser mode's) returns integers, as Chromium does,
  // which clear the timer they name.
  const windowTimers = new Window({ [integerTimerIdsOption]: true } as WindowOptions);
  const timeout = windowTimers.setTimeout(() => fired.push("cleared timeout"), 0);
  const interval = windowTimers.setInterval(() => fired.push("cleared interval"), 0);
  expect([typeof timeout, typeof interval]).toEqual(["number", "number"]);
  expect(Number.isInteger(timeout) && timeout > 0 && timeout !== interval).toBe(true);
  windowTimers.clearTimeout(timeout);
  windowTimers.clearInterval(interval);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(fired).toEqual([]);
  windowTimers.close();

  // A zero-delay timeout set before a frame was requested runs first.
  const order: string[] = [];
  window.setTimeout(() => order.push("timeout"), 0);
  window.requestAnimationFrame(() => {
    order.push("frame");
    window.requestAnimationFrame(() => order.push("second frame"));
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(order).toEqual(["timeout", "frame", "second frame"]);

  // Also when a frame was already scheduled for rendering work before the timeout was
  // set: observe() asks for a rendering step (element-plus's dropdown opens on a
  // zero-delay timeout and expects it to run before the test's next frame).
  order.length = 0;
  new window.ResizeObserver(() => {}).observe(window.document.body);
  window.setTimeout(() => order.push("timeout"), 0);
  window.requestAnimationFrame(() => order.push("frame"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(order).toEqual(["timeout", "frame"]);

  // Nothing runs once the window is closed.
  window.requestAnimationFrame(() => calls.push(["closed", 0]));
  window.close();
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(calls).toHaveLength(4);
});
