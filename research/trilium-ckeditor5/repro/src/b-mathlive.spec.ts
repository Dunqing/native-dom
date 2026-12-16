// (b) MathLive resolves to its SSR build under Node's export conditions.
import { expect, test } from "vitest";

test("mathlive defines <math-field>", async () => {
  const mathlive: Record<string, unknown> = await import("mathlive");
  console.log(
    "exports",
    Object.keys(mathlive).length,
    typeof mathlive.initVirtualKeyboardInCurrentBrowsingContext
  );
  expect(typeof mathlive.initVirtualKeyboardInCurrentBrowsingContext).toBe("function");
  expect(customElements.get("math-field")).toBeDefined();
});
