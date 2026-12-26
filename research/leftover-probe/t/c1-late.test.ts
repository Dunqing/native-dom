import timers from "node:timers"; import { test } from "vitest";
test("passes, leaves a timer that throws", () => { timers.setTimeout(() => { throw new Error("late error from c1"); }, 700); });
