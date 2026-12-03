import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vite-plus/test";
import plugin, { noRealDelay } from "../index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const rule = noRealDelay as unknown as Parameters<RuleTester["run"]>[1];

const VT = `import { test, it, expect, vi, beforeEach, afterEach, describe } from "vitest";\n`;
const delay = { messageId: "realDelay" };

describe("plugin", () => {
  it("exposes no-real-delay", () => {
    expect(plugin.rules["no-real-delay"]).toBe(noRealDelay);
  });
});

tester.run("no-real-delay", rule, {
  valid: [
    {
      name: "delay below minMs",
      code: `${VT}test("a", async () => { await new Promise((r) => setTimeout(r, 10)); });`
    },
    {
      name: "setTimeout without a delay",
      code: `${VT}test("a", async () => { await new Promise((r) => setTimeout(r)); });`
    },
    {
      name: "minMs can be raised",
      code: `${VT}test("a", async () => { await new Promise((r) => setTimeout(r, 100)); });`,
      options: [{ minMs: 200 }]
    },
    {
      name: "delay outside tests and hooks",
      code: `${VT}export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      async function settle() { await new Promise((r) => setTimeout(r, 500)); }`
    },
    {
      name: "timeout guard that rejects",
      code: `${VT}test("a", async () => {
        await new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000));
      });`
    },
    {
      name: "promise that also settles on an event",
      code: `${VT}test("a", async () => {
        await new Promise((resolve) => { emitter.once("done", resolve); setTimeout(resolve, 5000); });
      });`
    },
    {
      name: "Promise.race timeout guard",
      code: `${VT}test("a", async () => {
        await Promise.race([work(), new Promise((r) => setTimeout(r, 5000))]);
      });`
    },
    {
      name: "unawaited promise",
      code: `${VT}test("a", () => { const p = new Promise((r) => setTimeout(r, 500)); return p; });`
    },
    {
      name: "fake timers in the same test",
      code: `${VT}test("a", async () => {
        vi.useFakeTimers();
        const done = new Promise((r) => setTimeout(r, 1000));
        vi.advanceTimersByTime(1000);
        await new Promise((r) => setTimeout(r, 1000));
      });`
    },
    {
      name: "fake timers from a beforeEach",
      code: `${VT}describe("g", () => {
        beforeEach(() => { vi.useFakeTimers(); });
        afterEach(() => { vi.useRealTimers(); });
        it("a", async () => { await sleep(1000); });
      });
      async function sleep(ms: number) {}`
    },
    {
      name: "fake timers from a top-level call",
      code: `${VT}jest.useFakeTimers();
      test("a", async () => { await new Promise((r) => setTimeout(r, 1000)); });`
    },
    {
      name: "real-delay comment",
      code: `${VT}test("a", async () => {
        // real-delay: the debounce under test is implemented in native code
        await new Promise((r) => setTimeout(r, 300));
      });`
    },
    {
      name: "sleep with a non-numeric argument",
      code: `${VT}import { wait } from "./utils";
      test("a", async () => { await wait(() => expect(x).toBe(1)); });`
    },
    {
      name: "undeclared sleep is not a known delay",
      code: `${VT}test("a", async () => { await sleep(500); });`
    },
    {
      name: "member call named delay",
      code: `${VT}test("a", async () => { await queue.delay(500); });`
    },
    {
      name: "local setTimeout binding",
      code: `${VT}test("a", async () => { const setTimeout = (f: () => void, n: number) => f(); await new Promise((r) => setTimeout(r, 500)); });`
    },
    {
      name: "waitForTimeout below minMs",
      code: `import { test } from "@playwright/test";\ntest("a", async ({ page }) => { await page.waitForTimeout(20); });`
    },
    {
      name: "block-comment reason",
      code: `${VT}test("a", async () => {
  /* real-delay: the server under test enforces the delay with its own clock */
  await new Promise((r) => setTimeout(r, 1000));
});`
    },
    {
      name: "fake timers turned on in another describe's body",
      // Describe bodies all run before any test, so the call is in force
      // for every test in the file.
      code: `${VT}describe("fake", () => { vi.useFakeTimers(); });
describe("b", () => { test("a", async () => { await new Promise((r) => setTimeout(r, 500)); }); });`
    }
  ],
  invalid: [
    {
      name: "new Promise with setTimeout(r, N)",
      code: `${VT}test("a", async () => { await new Promise((r) => setTimeout(r, 500)); });`,
      errors: [{ ...delay, line: 2 }]
    },
    {
      name: "named resolve in a block executor",
      code: `${VT}it("a", async () => { await new Promise(function (resolve) { setTimeout(resolve, 1_000); }); });`,
      errors: [delay]
    },
    {
      name: "resolve wrapped in an arrow",
      code: `${VT}test("a", async () => { await new Promise<void>((resolve) => setTimeout(() => resolve(), 100)); });`,
      errors: [delay]
    },
    {
      name: "window.setTimeout and arithmetic",
      code: `${VT}test("a", async () => { await new Promise((r) => window.setTimeout(r, 2 * 1000)); });`,
      errors: [delay]
    },
    {
      name: "delay of unknown length",
      code: `${VT}test("a", async () => { await new Promise((r) => setTimeout(r, ms)); });`,
      errors: [delay]
    },
    {
      name: "const delay",
      code: `${VT}const DELAY = 250;
test("a", async () => { await new Promise((r) => setTimeout(r, DELAY)); });`,
      errors: [{ ...delay, line: 3 }]
    },
    {
      name: "node:timers/promises setTimeout",
      code: `${VT}import { setTimeout } from "node:timers/promises";
test("a", async () => { await setTimeout(100); });`,
      errors: [{ ...delay, line: 3 }]
    },
    {
      name: "aliased and namespace timers/promises",
      code: `${VT}import { setTimeout as nap } from "timers/promises";
import * as timers from "node:timers/promises";
test("a", async () => { await nap(100); await timers.setTimeout(100); });`,
      errors: [delay, delay]
    },
    {
      name: "local and imported sleep helpers",
      code: `${VT}import { delay } from "./utils";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
test("a", async () => { await sleep(500); await delay(100); });`,
      errors: [delay, delay]
    },
    {
      name: "delay in a hook",
      code: `${VT}beforeEach(async () => { await new Promise((r) => setTimeout(r, 500)); });`,
      errors: [delay]
    },
    {
      name: "page.waitForTimeout",
      code: `import { test } from "@playwright/test";\ntest("a", async ({ page }) => { await page.waitForTimeout(1000); });`,
      errors: [{ ...delay, line: 2 }]
    },
    {
      name: "waitForTimeout under fake timers is still real",
      code: `import { test } from "@playwright/test";\njest.useFakeTimers();\ntest("a", async ({ page }) => { await page.waitForTimeout(1000); });`,
      errors: [delay]
    },
    {
      name: "fake timers switched back to real",
      code: `${VT}test("a", async () => {
  vi.useFakeTimers();
  vi.useRealTimers();
  await new Promise((r) => setTimeout(r, 500));
});`,
      errors: [{ ...delay, line: 5 }]
    },
    {
      name: "fake timers after the delay",
      code: `${VT}test("a", async () => {
  await new Promise((r) => setTimeout(r, 500));
  vi.useFakeTimers();
});`,
      errors: [{ ...delay, line: 3 }]
    },
    {
      name: "fake timers in another describe",
      code: `${VT}describe("a", () => { beforeEach(() => { vi.useFakeTimers(); }); });
describe("b", () => { it("x", async () => { await new Promise((r) => setTimeout(r, 500)); }); });`,
      errors: [{ ...delay, line: 3 }]
    },
    {
      name: "toFake without setTimeout leaves timeouts real",
      code: `${VT}beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
test("a", async () => { await new Promise((r) => setTimeout(r, 500)); });`,
      errors: [{ ...delay, line: 3 }]
    },
    {
      name: "empty real-delay reason",
      code: `${VT}test("a", async () => {
  // real-delay:
  await new Promise((r) => setTimeout(r, 300));
});`,
      errors: [delay]
    },
    {
      name: "delay in a nested callback",
      code: `${VT}test("a", async () => { await act(async () => { await new Promise((r) => setTimeout(r, 100)); }); });`,
      errors: [delay]
    },
    {
      name: "trailing comment on the previous statement is not a reason",
      code: `${VT}test("a", async () => {
  const a = 1; // real-delay: waits for the server to flush
  await new Promise((r) => setTimeout(r, 500));
});`,
      errors: [{ ...delay, line: 4 }]
    },
    {
      name: "fake-timer options that leave timeouts real",
      code: `${VT}test("a", async () => { vi.useFakeTimers({ toNotFake: ["setTimeout"] }); await new Promise((r) => setTimeout(r, 500)); });
test("b", async () => { jest.useFakeTimers({ doNotFake: ["setTimeout"] }); await new Promise((r) => setTimeout(r, 500)); });
test("c", async () => { vi.useFakeTimers({ shouldAdvanceTime: true }); await new Promise((r) => setTimeout(r, 500)); });
test("d", async () => { jest.useFakeTimers({ advanceTimers: 1 }); await new Promise((r) => setTimeout(r, 500)); });`,
      errors: [
        { ...delay, line: 2 },
        { ...delay, line: 3 },
        { ...delay, line: 4 },
        { ...delay, line: 5 }
      ]
    },
    {
      name: "globalThis.setTimeout, also with optional chaining",
      code: `${VT}test("a", async () => { await new Promise((r) => globalThis.setTimeout(r, 500)); });
test("b", async () => { await new Promise((r) => globalThis?.setTimeout(r, 500)); });`,
      errors: [
        { ...delay, line: 2 },
        { ...delay, line: 3 }
      ]
    },
    {
      name: "it.fails",
      code: `${VT}it.fails("a", async () => { await new Promise((r) => setTimeout(r, 500)); });`,
      errors: [delay]
    },
    {
      name: "sleep declared after the test",
      code: `${VT}test("a", async () => { await sleep(500); });
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }`,
      errors: [{ ...delay, line: 2 }]
    }
  ]
});
