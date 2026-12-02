// Pre-bundled by the client optimizer (optimizeDeps.include), see index.test.ts.
import { expect, test } from "vitest";
import * as reexp from "reexp";

test("a pre-bundled package keeps @testing-library/dom's re-exports", () => {
  expect(reexp.own).toBe(true);
  expect(reexp.screen).toEqual({ build: "esm" });
  expect(typeof reexp.waitFor).toBe("function");
});
