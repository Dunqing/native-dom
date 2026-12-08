/** @vitest-environment node */
// Chromium mode runs every file in the browser whatever its environment docblock says, so a
// suite moved from happy-dom or jsdom keeps them: nativeDomBrowser() ignores them the same way.
import { expect, test } from "vitest";

test("an environment docblock doesn't replace the browser's DOM", () => {
  expect(typeof document).toBe("object");
  expect(navigator.userAgent).toContain("Chrome");
});
