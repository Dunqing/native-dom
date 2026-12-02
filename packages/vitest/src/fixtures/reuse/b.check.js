import { appendFileSync } from "node:fs";
import { threadId } from "node:worker_threads";
import { expect, test } from "vitest";
import { call } from "./state.js";

test("the project's module state is fresh in every file", () => {
  appendFileSync(process.env.NATIVE_DOM_FIXTURE_OUT, `b:${process.pid}:${threadId}\n`);
  expect(call()).toBe(1);
});
