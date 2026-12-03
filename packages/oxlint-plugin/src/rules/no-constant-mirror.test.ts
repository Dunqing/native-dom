import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vite-plus/test";
import plugin, { noConstantMirror } from "../index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const rule = noConstantMirror as unknown as Parameters<RuleTester["run"]>[1];

const VT = `import { test, expect } from "vitest";\nimport { DEFAULT_FLAGS, MAX_RETRIES, ROUTES, store, Config } from "./config";\n`;
const mirror = { messageId: "constantMirror" };

describe("plugin", () => {
  it("exposes no-constant-mirror", () => {
    expect(plugin.rules["no-constant-mirror"]).toBe(noConstantMirror);
  });
});

tester.run("no-constant-mirror", rule, {
  valid: [
    {
      name: "collection contents read after a call are runtime state",
      code: `${VT}import { EVENTS, emit } from "./events";
test("a", () => { emit("x"); expect(EVENTS.length).toBe(1); expect(EVENTS[0]).toBe("x"); });`
    },
    {
      name: "constant compared with a computed value",
      code: `${VT}test("a", () => { expect(MAX_RETRIES).toBe(retries()); });`
    },
    {
      name: "a computed value compared with a constant",
      code: `${VT}test("a", () => { expect(retries()).toBe(MAX_RETRIES); });`
    },
    {
      name: "constant declared in the test file",
      code: `${VT}const LOCAL_LIMIT = 3;\ntest("a", () => { expect(LOCAL_LIMIT).toBe(3); });`
    },
    {
      name: "lowercase and PascalCase subjects",
      code: `${VT}test("a", () => { expect(store).toEqual({}); expect(Config).toBe(1); });`
    },
    {
      name: "state reads",
      code: `${VT}test("a", () => {
        expect(ROUTES.state).toEqual({ ready: true });
        expect(DEFAULT_FLAGS.values.x).toBe(1);
        expect(ROUTES.current).toBe("/");
      });`
    },
    {
      name: "not, other matchers, and calls",
      code: `${VT}test("a", () => {
        expect(MAX_RETRIES).not.toBe(0);
        expect(MAX_RETRIES).toBeGreaterThan(0);
        expect(ROUTES.get("home")).toBe("/");
      });`
    },
    {
      name: "object literal with a computed value",
      code: `${VT}test("a", () => { expect(DEFAULT_FLAGS).toEqual({ share: make() }); });`
    },
    {
      name: "template with expressions",
      code: `${VT}test("a", () => { expect(ROUTES.home).toBe(\`/\${base}\`); });`
    }
  ],
  invalid: [
    {
      name: "imported constant and a number",
      code: `${VT}test("a", () => { expect(MAX_RETRIES).toBe(3); });`,
      errors: [{ ...mirror, line: 3, data: { name: "MAX_RETRIES" } }]
    },
    {
      name: "member chain rooted at an imported constant",
      code: `${VT}test("a", () => { expect(DEFAULT_FLAGS.agent_share).toBe(false); });`,
      errors: [{ ...mirror, data: { name: "DEFAULT_FLAGS.agent_share" } }]
    },
    {
      name: "object and array literals",
      code: `${VT}test("a", () => {
  expect(DEFAULT_FLAGS).toEqual({ agent_share: false, "beta-ui": true, limits: [1, -2] });
  expect(ROUTES["home"]).toStrictEqual(["/", \`/index\`, null, undefined]);
});`,
      errors: [
        { ...mirror, line: 4 },
        { ...mirror, line: 5 }
      ]
    },
    {
      name: "default and namespace imports, soft expect",
      code: `import { expect, test } from "vitest";
import API_VERSION from "./version";
import * as LIMITS from "./limits";
test("a", () => { expect.soft(API_VERSION).toBe("v2"); expect(LIMITS.MAX).toBe(10); });`,
      errors: [mirror, mirror]
    },
    {
      name: "collection contents with no call before the assertion",
      code: `${VT}import { COLORS } from "./colors";
test("a", () => { expect(COLORS.length).toBe(3); });`,
      errors: [{ ...mirror, line: 4 }]
    },
    {
      name: "a call before the assertion does not excuse other members",
      code: `${VT}import { LIMITS } from "./limits";
test("a", () => { render(); expect(LIMITS.max).toBe(5); });`,
      errors: [{ ...mirror, line: 4 }]
    }
  ]
});
