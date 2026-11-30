// Timers return integer ids in browser mode, as in Chromium, not Node's Timeout objects.
import { expect, test } from "vitest";

test("setTimeout and setInterval return integer ids", () => {
  const timeout = setTimeout(() => {}, 1000);
  const interval = setInterval(() => {}, 1000);
  try {
    expect(typeof timeout).toBe("number");
    expect(typeof interval).toBe("number");
    expect(typeof window.setTimeout(() => {}, 0)).toBe("number");
  } finally {
    clearTimeout(timeout);
    clearInterval(interval);
  }
});
