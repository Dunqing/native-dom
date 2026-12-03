import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vite-plus/test";
import plugin, { BROWSER_ONLY_SIGNALS, requireBrowserReason } from "../index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const rule = requireBrowserReason as unknown as Parameters<RuleTester["run"]>[1];

const PW = `import { test, expect } from "@playwright/experimental-ct-react";\n`;
const E2E = `import { test, expect } from "@playwright/test";\n`;
const VB = `import { page } from "vitest/browser";\nimport { test, expect } from "vitest";\n`;
const missing = { messageId: "missingReason" };
const short = { messageId: "shortReason" };

describe("plugin", () => {
  it("exposes the rule under the native-dom name", () => {
    expect(plugin.meta.name).toBe("native-dom");
    expect(plugin.rules["require-browser-reason"]).toBe(requireBrowserReason);
    expect(BROWSER_ONLY_SIGNALS).toContain("getBoundingClientRect");
    expect(BROWSER_ONLY_SIGNALS).not.toContain("goto");
    expect(BROWSER_ONLY_SIGNALS).not.toContain("toBeVisible");
  });
});

tester.run("require-browser-reason", rule, {
  valid: [
    {
      name: "a type-only specifier does not make a browser test file",
      code: `import { type Locator } from "vitest/browser";\nimport { test, expect } from "vitest";\ntest("a", () => { expect(1).toBe(1); });`
    },
    {
      name: "signal in a helper declared after the test",
      code: `${VB}test("a", () => { expect(width()).toBe(10); });
function width() { return document.body.getBoundingClientRect().width; }`
    },
    {
      name: "non-browser file is ignored",
      code: `import { test, expect } from "vitest";\ntest("adds", () => { expect(1 + 1).toBe(2); });`
    },
    {
      name: "end-to-end file is ignored by default",
      code: `${E2E}test("nav", async ({ page }) => { await page.goto("/"); });`
    },
    {
      name: "end-to-end file with a signal under e2e",
      code: `${E2E}test("box", async ({ page }) => { await page.locator("a").boundingBox(); });`,
      options: [{ e2e: true }]
    },
    {
      name: "mount fixture with a signal",
      code: `import { test } from "./fixtures";\ntest("w", async ({ mount }) => { const c = await mount("x"); await c.screenshot(); });`
    },
    {
      name: "lowercase SVG geometry in Vitest browser mode",
      code: `${VB}test("icon", () => { const box = document.querySelector("svg").getBBox(); expect(box.width).toBe(16); });`
    },
    {
      name: "SVG path length",
      code: `${VB}test("path", () => { expect(path.getTotalLength()).toBeGreaterThan(0); });`
    },
    {
      name: "call body whose arguments use a signal",
      code: `${VB}test("w", run({ check: () => document.body.offsetWidth }));`
    },
    {
      name: "call body whose function in the file uses a signal",
      code: `${PW}function measured(opts) { return async ({ page }) => { await page.mouse.click(opts.x, 0); }; }
      test("clicks", measured({ x: 1 }));`
    },
    {
      name: "type-only Playwright import does not make a browser file",
      code: `import type { Page } from "@playwright/test";\ntest("x", () => {});`
    },
    {
      name: "signal in the test body",
      code: `${PW}test("box", async ({ page }) => { await page.locator("a").boundingBox(); });`
    },
    {
      name: "signal in a nested callback",
      code: `${PW}test("w", async ({ page }) => {
        await test.step("measure", async () => {
          await page.evaluate(() => document.body.offsetWidth);
        });
      });`
    },
    {
      name: "computed member signal",
      code: `${PW}test("w", async ({ page }) => { await page.evaluate(() => document.body["scrollTop"]); });`
    },
    {
      name: "new ResizeObserver in Vitest browser mode",
      code: `${VB}test("resize", () => { new ResizeObserver(() => {}); });`
    },
    {
      name: "@vitest/browser/context import with a viewport signal",
      code: `import { page } from "@vitest/browser/context";\ntest("v", async () => { await page.viewport(400, 300); });`
    },
    {
      name: "signal in a hook covers every test",
      code: `${PW}test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 320, height: 640 }); });
      test("a", async ({ page }) => { await page.goto("/"); });
      test("b", async ({ page }) => { await page.goto("/b"); });`
    },
    {
      name: "signal in a top-level helper covers every test",
      code: `${PW}async function clickAt(page, x, y) { await page.mouse.click(x, y); }
      test("a", async ({ page }) => { await clickAt(page, 1, 2); });`
    },
    {
      name: "test-level line comment",
      code: `${PW}// browser-required: full checkout flow against the dev server
      test("checkout", async ({ page }) => { await page.goto("/checkout"); });`
    },
    {
      name: "test-level block comment",
      code: `${PW}/**
       * browser-required: exercises the real service worker
       * registered by the app shell.
       */
      test("offline", async ({ page }) => { await page.goto("/"); });`
    },
    {
      name: "describe-level comment",
      code: `${PW}// browser-required: end-to-end smoke tests of the deployed app
      test.describe("smoke", () => {
        test("home", async ({ page }) => { await page.goto("/"); });
        test.describe("nested", () => {
          test("about", async ({ page }) => { await page.goto("/about"); });
        });
      });`
    },
    {
      name: "plain describe-level comment in Vitest browser mode",
      code: `${VB}/* browser-required: real clipboard permissions */
      describe("clipboard", () => { it("copies", async () => { await navigator.clipboard.writeText("x"); }); });`
    },
    {
      name: "file-level comment above the imports",
      code: `// browser-required: these are full-app end-to-end flows
      ${PW}test("a", async ({ page }) => { await page.goto("/"); });
      test("b", async ({ page }) => { await page.goto("/b"); });`
    },
    {
      name: "file-level comment above a non-test first statement",
      code: `${PW}// browser-required: these are full-app end-to-end flows
      const url = "/";
      test("a", async ({ page }) => { await page.goto(url); });
      test("b", async ({ page }) => { await page.goto(url); });`
    },
    {
      name: "assumeBrowser with a signal",
      code: `test("w", () => { expect(el.clientWidth).toBe(10); });`,
      options: [{ assumeBrowser: true }]
    },
    {
      name: "additionalSignals",
      code: `${PW}test("drag", async ({ page }) => { await page.dragAndDrop("#a", "#b"); });`,
      options: [{ additionalSignals: ["dragAndDrop"] }]
    },
    {
      name: "minReasonLength can be lowered",
      code: `${PW}// browser-required: e2e
      test("a", async ({ page }) => { await page.goto("/"); });`,
      options: [{ minReasonLength: 3 }]
    },
    {
      name: "describe, hooks, step, use, extend, and fn-less calls are not tests",
      code: `${PW}test.use({ locale: "en" });
      const it2 = test.extend({});
      test.describe.configure({ mode: "serial" });
      test.describe("group", () => {
        test.beforeAll(async () => {});
        test.afterEach(async () => {});
      });
      describe("group", () => { beforeEach(() => {}); afterAll(() => {}); });
      test.skip(true, "not on CI");
      test.fixme("later");`
    },
    {
      name: "signal in a function body followed by a timeout",
      code: `${VB}test("w", () => { expect(document.body.offsetWidth).toBe(0); }, 10_000);`
    },
    {
      name: "named function body that uses a signal",
      code: `${PW}async function body({ page }) { await page.mouse.click(1, 2); }
      test("clicks", body);`
    },
    {
      name: "helper reached transitively through another helper",
      code: `${PW}const measure = (page) => page.locator("a").boundingBox();
      async function check(page) { await measure(page); }
      test("a", async ({ page }) => { await check(page); });`
    },
    {
      name: "test.use object key covers the file",
      code: `${PW}test.use({ viewport: { width: 320, height: 640 } });
      test("a", async ({ page }) => { await page.goto("/"); });`
    },
    {
      name: "global matchMedia call",
      code: `${VB}test("dark", () => { expect(matchMedia("(prefers-color-scheme: dark)").matches).toBe(false); });`
    },
    {
      name: "hook signal covers the tests in its describe",
      code: `${PW}test.describe("mobile", () => {
        test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 320, height: 640 }); });
        test("a", async ({ page }) => { await page.goto("/"); });
        test.describe("nested", () => { test("b", async ({ page }) => { await page.goto("/"); }); });
      });`
    },
    {
      name: "a condition and message are not a test body",
      code: `${PW}test.skip(isCI, reason);`
    },
    {
      name: "test.each with a signal",
      code: `${VB}test.each([1, 2])("w %i", (n) => { expect(document.body.offsetHeight).toBe(n); });`
    }
  ],
  invalid: [
    {
      name: "Playwright test without a signal or reason",
      code: `${PW}test("renders", async ({ page }) => { await page.goto("/"); await expect(page.getByText("Hi")).toHaveText("Hi"); });`,
      errors: [{ ...missing, line: 2, column: 0 }]
    },
    {
      name: "Vitest browser-mode test without a signal",
      code: `${VB}test("click", async () => { document.body.innerHTML = "<button>Go</button>"; });`,
      errors: [missing]
    },
    {
      name: "Playwright component testing import",
      code: `import { test } from "@playwright/experimental-ct-react";\ntest("mounts", async ({ mount }) => { await mount("x"); });`,
      errors: [missing]
    },
    {
      name: "end-to-end file under e2e",
      code: `${E2E}test("nav", async ({ page }) => { await page.goto("/"); });`,
      options: [{ e2e: true }],
      errors: [{ ...missing, line: 2 }]
    },
    {
      name: "mount fixture makes a component test file without a browser import",
      code: `import { test, expect } from "./fixtures";
test("mounts", async ({ mount }) => { const c = await mount("x"); await expect(c).toHaveText("x"); });`,
      errors: [{ ...missing, line: 2 }]
    },
    {
      name: "mount fixture in a plain @playwright/test file",
      code: `${E2E}test("mounts", async ({ mount }) => { await mount("x"); });`,
      errors: [missing]
    },
    {
      name: "call body without a signal",
      code: `${VB}test("renders", run({ html: "<p>x</p>" }));`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "call body whose function in the file uses no signal",
      code: `${PW}function navigates(url) { return async ({ page }) => { await page.goto(url); }; }
test("home", navigates("/"));`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "assumeBrowser applies without a browser import",
      code: `import { test } from "./fixtures";\ntest("a", async ({ page }) => { await page.goto("/"); });`,
      options: [{ assumeBrowser: true }],
      errors: [missing]
    },
    {
      name: "page.goto alone is not a signal",
      code: `${PW}test("nav", async ({ page }) => { await page.goto("/"); });`,
      errors: [missing]
    },
    {
      name: "toBeVisible alone is not a signal",
      code: `${PW}test("vis", async ({ page }) => { await expect(page.getByRole("button")).toBeVisible(); });`,
      errors: [missing]
    },
    {
      name: "a signal in one test does not cover another",
      code: `${PW}test("a", async ({ page }) => { await page.screenshot(); });
test("b", async ({ page }) => { await page.goto("/"); });`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "a comment above one test does not cover the next",
      code: `${PW}// browser-required: full checkout flow against the dev server
test("a", async ({ page }) => { await page.goto("/"); });
test("b", async ({ page }) => { await page.goto("/"); });`,
      errors: [{ ...missing, line: 4 }]
    },
    {
      name: "comment above the first test is not file-level",
      code: `// browser-required: full checkout flow against the dev server
test("a", async ({ page }) => { await page.goto("/"); });
test("b", async ({ page }) => { await page.goto("/"); });`,
      options: [{ assumeBrowser: true }],
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "comment must start with the marker",
      code: `${PW}// see browser-required: this does not count
test("a", async ({ page }) => { await page.goto("/"); });`,
      errors: [missing]
    },
    {
      name: "empty reason",
      code: `${PW}// browser-required:
test("a", async ({ page }) => { await page.goto("/"); });`,
      errors: [{ ...short, line: 2, column: 0 }]
    },
    {
      name: "short reason",
      code: `${PW}test.describe("g", () => {
  /* browser-required: e2e */
  test("a", async ({ page }) => { await page.goto("/"); });
});`,
      errors: [{ ...short, line: 3 }]
    },
    {
      name: "only, skip, fixme, fail, concurrent forms",
      code: `${PW}test.only("a", async () => {});
test.skip("b", async () => {});
test.fixme("c", async () => {});
test.fail("d", async () => {});
it.concurrent("e", async () => {});
test.describe.only("g", () => { it.only("f", () => {}); });`,
      errors: [
        { ...missing, line: 2 },
        { ...missing, line: 3 },
        { ...missing, line: 4 },
        { ...missing, line: 5 },
        { ...missing, line: 6 },
        { ...missing, line: 7 }
      ]
    },
    {
      name: "each forms",
      code: `${VB}test.each([1, 2])("a %i", (n) => { expect(n).toBe(n); });
it.each\`
  a
  \${1}
\`("b $a", ({ a }) => { expect(a).toBe(1); });
describe.each([1])("g %i", () => { it("c", () => {}); });`,
      errors: [
        { ...missing, line: 3 },
        { ...missing, line: 4 },
        { ...missing, line: 8 }
      ]
    },
    {
      name: "function body followed by a timeout",
      code: `import { test } from "vitest";
import "vitest/browser";
test("renders", async () => { document.body.innerHTML = "<p>x</p>"; }, 10_000);`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "options object before the function body",
      code: `${PW}test("tagged", { tag: "@slow" }, async ({ page }) => { await page.goto("/"); });`,
      errors: [missing]
    },
    {
      name: "named function body without a signal",
      code: `${PW}async function body({ page }) { await page.goto("/"); }
test("navigates", body);`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "imported function body",
      code: `${PW}import { body } from "./bodies";
test("navigates", body);`,
      errors: [missing]
    },
    {
      name: "local binding named like a signal",
      code: `${PW}test("label", async ({ page }) => { const viewport = "desktop"; await page.goto("/"); await expect(page.getByText(viewport)).toBeVisible(); });`,
      errors: [missing]
    },
    {
      name: "imported ResizeObserver polyfill",
      code: `${VB}import ResizeObserver from "resize-observer-polyfill";
test("r", () => { new ResizeObserver(() => {}); });`,
      errors: [{ ...missing, line: 4 }]
    },
    {
      name: "a helper nobody calls excuses nothing",
      code: `${PW}const unused = (el: Element) => el.getBoundingClientRect();
test("a", async ({ page }) => { await page.goto("/a"); });`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "loose code outside tests, hooks, and helpers excuses nothing",
      code: `${PW}const width = document.body.offsetWidth;
test("a", async ({ page }) => { await page.goto("/a"); });`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "a hook in a describe covers only that describe",
      code: `${PW}test.describe("mobile", () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 320, height: 640 }); });
  test("a", async ({ page }) => { await page.goto("/"); });
});
test("b", async ({ page }) => { await page.goto("/"); });`,
      errors: [{ ...missing, line: 6 }]
    },
    {
      name: "signal names in type positions do not count",
      code: `${PW}test("a", async () => { let r: ResizeObserver | undefined; expect(r).toBeUndefined(); });`,
      errors: [missing]
    },
    {
      name: "a Vitest browser renderer makes a browser test file",
      code: `import { render } from "vitest-browser-react";\nimport { test, expect } from "vitest";\ntest("a", async () => { await render(null); expect(1).toBe(1); });`,
      errors: [{ ...missing, line: 3 }]
    },
    {
      name: "a dynamic import of vitest/browser makes a browser test file",
      code: `import { test, expect } from "vitest";\ntest("a", async () => { const { page } = await import("vitest/browser"); expect(page).toBeDefined(); });`,
      errors: [{ ...missing, line: 2 }]
    },
    {
      name: "trailing comment on the previous statement is not a reason",
      code: `${VB}const a = 1; // browser-required: needs real focus order across frames
test("a", () => { expect(a).toBe(1); });`,
      errors: [{ ...missing, line: 4 }]
    }
  ]
});
