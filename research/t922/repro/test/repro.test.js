import * as libA from "lib-a";
import { expect, test } from "vitest";

test("lib-a re-exports lib-b's names", () => {
  expect(Object.keys(libA).sort()).toEqual(["render", "screen", "waitFor"]);
});
