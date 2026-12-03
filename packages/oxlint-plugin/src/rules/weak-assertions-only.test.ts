import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vite-plus/test";
import plugin, { weakAssertionsOnly } from "../index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const rule = weakAssertionsOnly as unknown as Parameters<RuleTester["run"]>[1];

const VT = `import { test, it, expect } from "vitest";\n`;
const weak = { messageId: "weakOnly" };

describe("plugin", () => {
  it("exposes weak-assertions-only", () => {
    expect(plugin.rules["weak-assertions-only"]).toBe(weakAssertionsOnly);
  });
});

tester.run("weak-assertions-only", rule, {
  valid: [
    {
      name: "a strong assertion next to a weak one",
      code: `${VT}test("a", () => { const r = parse("x"); expect(r).toBeDefined(); expect(r.name).toBe("x"); });`
    },
    {
      name: "assertion-free test is left to expect-expect",
      code: `${VT}test("a", () => { parse("x"); });`
    },
    {
      name: "call to a default assertion helper",
      code: `${VT}import { expectValidUser } from "./helpers";
      test("a", () => { const u = load(); expect(u).toBeDefined(); expectValidUser(u); });`
    },
    {
      name: "node assert members",
      code: `${VT}import assert from "node:assert";
      test("a", () => { expect(x).toBeTruthy(); assert.equal(x.a, 1); });`
    },
    {
      name: "configured helper pattern",
      code: `${VT}test("a", () => { expect(x).toBeDefined(); verifySnapshot(x); });`,
      options: [{ assertFunctionNames: ["verify*"] }]
    },
    {
      name: "dotted helper pattern with **",
      code: `${VT}test("a", () => { expect(x).toBeDefined(); request.get("/").expect(200); });`,
      options: [{ assertFunctionNames: ["request.**.expect"] }]
    },
    {
      name: "helper in the file with assertions",
      code: `${VT}function check(r) { expect(r.items).toHaveLength(2); }
      test("a", () => { const r = load(); expect(r).toBeDefined(); check(r); });`
    },
    {
      name: "helper in the file reached through another helper",
      code: `${VT}const inner = (r) => expect(r.id).toBe(1);
      const outer = (r) => inner(r);
      test("a", () => { expect(x).toBeTruthy(); outer(x); });`
    },
    {
      name: "toBeTruthy on a comparison",
      code: `${VT}test("a", () => { expect(a === b).toBeTruthy(); expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); });`
    },
    {
      name: "toBeTruthy on a predicate method",
      code: `${VT}test("a", () => { expect(list.includes("x")).toBeTruthy(); });`
    },
    {
      name: "toThrow with an expected error",
      code: `${VT}test("a", () => { expect(() => run()).toThrow("bad input"); });`
    },
    {
      name: "toBeNull and toBeUndefined are value checks",
      code: `${VT}test("a", () => { expect(find("x")).toBeNull(); expect(get("y")).toBeUndefined(); });`
    },
    {
      name: "chai-style property chain is not a weak matcher",
      code: `${VT}test("a", () => { expect(x).toBeDefined(); expect(y).to.be.empty; });`
    },
    {
      name: "Testing Library queries and DOM lookups",
      code: `${VT}test("a", async () => {
        expect(screen.getByText("Saved")).toBeDefined();
        expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
        expect(container.querySelector('[data-day="15"]')).not.toBeNull();
        expect(getByTestId("total")).not.toBeUndefined();
      });`
    },
    {
      name: "keyed and predicate lookups",
      code: `${VT}test("a", () => { expect(list.find((v) => v.id === 1)).toBeDefined(); expect(cache.get("k")).toBeTruthy(); expect(app.getScorer("s1")).toBeDefined(); });`
    },
    {
      name: "only not.toThrow states a contract",
      code: `${VT}test("accepts valid input", () => { expect(() => validate("a0")).not.toThrow(); });`
    },
    {
      name: "helper method matching the default patterns",
      code: `${VT}test("a", () => { editor.pointerMove(1, 2); expect(editor.state).toBeDefined(); editor.expectToBeIn("select.idle"); });`
    },
    {
      name: "rejects.toBeInstanceOf checks the error",
      code: `${VT}test("a", async () => { await expect(rm("/nope")).rejects.toBeInstanceOf(NotFoundError); });`
    },
    {
      name: "toBeInstanceOf with a custom class pins the implementation",
      code: `${VT}import { CustomToolB } from "./tools";
      class CustomSelectTool {}
      test("a", () => {
        expect(editor.root.children.b).toBeInstanceOf(CustomToolB);
        expect(editor.root.children.select).toBeInstanceOf(CustomSelectTool);
      });`
    },
    {
      name: "toBeInstanceOf with a local binding named like a built-in",
      code: `${VT}import { Map } from "immutable";
      test("a", () => { expect(fromJS({})).toBeInstanceOf(Map); });`
    },
    {
      name: "existence check on an in-file helper that does a DOM lookup",
      code: `${VT}const container = () => document.body;
      function button(name: string) { return container().querySelector(\`[data-testid="\${name}"]\`); }
      test("a", () => { open(); expect(button("ungroup")).not.toBeNull(); });`
    },
    {
      name: "existence check on an in-file helper that looks up through another helper",
      code: `${VT}const find = (id: string) => screen.queryByTestId(id);
      const watermark = async () => { render(); return find("watermark"); };
      test("a", async () => { expect(await watermark()).toBeTruthy(); });`
    },
    {
      name: "custom matcher",
      code: `${VT}test("a", () => { expect(x).toBeTruthy(); expect(x).toMatchUser({ id: 1 }); });`
    },
    {
      name: "helper declared after the test",
      code: `${VT}test("a", () => { const u = load(); expect(u).toBeDefined(); check(u); });
      function check(u: any) { expect(u.name).toBe("x"); }`
    },
    {
      name: "arrow helper declared after the test",
      code: `${VT}test("a", () => { const u = load(); expect(u).toBeDefined(); checkArrow(u); });
      const checkArrow = (u: any) => { expect(u.name).toBe("x"); };`
    },
    {
      name: "lookup through helpers declared after the test",
      code: `${VT}test("a", () => { expect(button("ok")).not.toBeNull(); });
      function button(name: string) { return find(name); }
      function find(name: string) { return document.querySelector(\`[data-name="\${name}"]\`); }`
    },
    {
      name: "null checks on lookups that return null for nothing",
      code: `${VT}test("a", () => {
        expect(document.querySelector(".x")).toBeTruthy();
        expect(document.getElementById("x")).not.toBeNull();
        expect(screen.queryByText("Saved")).not.toBeNull();
      });`
    },
    {
      name: "existence checks on queries that throw for nothing",
      code: `${VT}test("a", async () => {
        expect(screen.getAllByRole("row")).toBeDefined();
        expect(await screen.findByText("Saved")).toBeDefined();
      });`
    },
    {
      name: "lookup through optional chaining",
      code: `${VT}test("a", () => { expect(el?.querySelector(".a")).toBeTruthy(); });`
    },
    {
      name: "predicates outside the fixed list",
      code: `${VT}test("a", () => {
        expect(el.hasAttribute("disabled")).toBeTruthy();
        expect(a.isEqualNode(b)).toBeTruthy();
        expect(isValid(input)).toBeTruthy();
        expect(input.checkValidity()).toBeTruthy();
      });`
    },
    {
      name: "expect.any with a class of the file pins the implementation",
      code: `${VT}test("a", () => { expect(pick()).toEqual(expect.any(CustomTool)); });`
    },
    {
      name: "expect.poll with a value matcher",
      code: `${VT}test("a", async () => { await expect.poll(() => count()).toBe(3); });`
    }
  ],
  invalid: [
    {
      name: "only toBeDefined",
      code: `${VT}test("parses", () => { const r = parse("x"); expect(r).toBeDefined(); });`,
      errors: [{ ...weak, line: 2, column: 0 }]
    },
    {
      name: "mixed weak matchers",
      code: `${VT}it("loads", async () => {
  const r = await load();
  expect(r).toBeTruthy();
  expect(r.user).not.toBeNull();
  expect(r.items).not.toBeUndefined();
  expect(() => r.close()).not.toThrow();
  expect(r.error).toBeInstanceOf(Error);
});`,
      errors: [
        {
          ...weak,
          data: {
            matchers: "toBeTruthy, not.toBeNull, not.toBeUndefined, not.toThrow, toBeInstanceOf"
          }
        }
      ]
    },
    {
      name: "typeof checks",
      code: `${VT}test("exports", () => {
  expect(typeof api.run).toBe("function");
  expect(typeof api.stop === "function").toBe(true);
});`,
      errors: [{ ...weak, data: { matchers: "typeof" } }]
    },
    {
      name: "resolves and soft forms",
      code: `${VT}test("a", async () => { await expect(load()).resolves.toBeDefined(); expect.soft(x).toBeTruthy(); });`,
      errors: [weak]
    },
    {
      name: "expect itself is not a helper",
      code: `${VT}test("a", () => { expect.assertions(1); expect(x).toBeDefined(); });`,
      errors: [weak]
    },
    {
      name: "not.toThrow next to another weak matcher",
      code: `${VT}test("a", () => { expect(() => run()).not.toThrow(); expect(run()).toBeDefined(); });`,
      errors: [{ ...weak, data: { matchers: "not.toThrow, toBeDefined" } }]
    },
    {
      name: "get without a key is not a lookup",
      code: `${VT}test("a", () => { expect(config.get()).toBeDefined(); expect(om.getTokenCounter()).toBeDefined(); });`,
      errors: [weak]
    },
    {
      name: "toBeTruthy on a helper result without a lookup",
      code: `${VT}function getGeometry(shape) { return util.getGeometry(shape); }
test("a", () => { const geom = getGeometry(shape); expect(geom).toBeTruthy(); expect(compute()).toBeDefined(); });`,
      errors: [weak]
    },
    {
      name: "existence check on an in-file helper without a lookup",
      code: `${VT}const make = () => ({ id: 1 });
test("a", () => { expect(make()).toBeDefined(); });`,
      errors: [{ ...weak, line: 3 }]
    },
    {
      name: "toBeInstanceOf with built-in constructors",
      code: `${VT}test("a", () => { expect(a).toBeInstanceOf(Map); expect(b).toBeInstanceOf(TypeError); expect(c).toBeInstanceOf(Uint8Array); });`,
      errors: [{ ...weak, data: { matchers: "toBeInstanceOf" } }]
    },
    {
      name: "toBeInstanceOf on a lookup is still weak",
      code: `${VT}test("a", () => { expect(document.querySelector("p")).toBeInstanceOf(HTMLElement); });`,
      errors: [weak]
    },
    {
      name: "helper in the file without assertions does not count",
      code: `${VT}const load = () => ({ id: 1 });
test("a", () => { expect(load()).toBeDefined(); });`,
      errors: [{ ...weak, line: 3 }]
    },
    {
      name: "weak assertion in a nested callback",
      code: `${VT}test("a", async () => { await act(async () => { expect(x).toBeDefined(); }); });`,
      errors: [weak]
    },
    {
      name: "test modifiers and each",
      code: `${VT}test.each([1, 2])("a %i", (n) => { expect(make(n)).toBeDefined(); });
it.only("b", () => { expect(x).toBeTruthy(); });`,
      errors: [
        { ...weak, line: 2 },
        { ...weak, line: 3 }
      ]
    },
    {
      name: "helper declared in the test but never called",
      code: `${VT}test("a", () => {
  const check = (r: any) => expect(r.x).toBe(1);
  expect(x).toBeDefined();
});`,
      errors: [weak]
    },
    {
      name: "existence checks that a lookup's empty result passes",
      code: `${VT}test("a", () => { expect(document.querySelector(".x")).toBeDefined(); });
test("b", () => { expect(screen.queryAllByRole("row")).toBeDefined(); });
test("c", () => { expect(document.querySelectorAll("li")).toBeTruthy(); });
test("d", () => { expect(screen.queryByText("x")).not.toBeUndefined(); });`,
      errors: [
        { ...weak, line: 2 },
        { ...weak, line: 3 },
        { ...weak, line: 4 },
        { ...weak, line: 5 }
      ]
    },
    {
      name: "a lookup that cannot fail does not exempt the test",
      code: `${VT}test("a", () => { expect(parse("x")).toBeDefined(); expect(document.querySelector(".x")).toBeDefined(); });`,
      errors: [{ ...weak, data: { matchers: "toBeDefined" } }]
    },
    {
      name: "toBeTypeOf",
      code: `${VT}test("a", () => { expect(parse("x")).toBeTypeOf("object"); });`,
      errors: [{ ...weak, data: { matchers: "toBeTypeOf" } }]
    },
    {
      name: "expect.any with a built-in and expect.anything",
      code: `${VT}test("a", () => { expect(parse("x")).toEqual(expect.any(Object)); });
test("b", () => { expect(parse("x")).toStrictEqual(expect.anything()); });`,
      errors: [
        { ...weak, line: 2, data: { matchers: "expect.any" } },
        { ...weak, line: 3, data: { matchers: "expect.anything" } }
      ]
    },
    {
      name: "expect.poll with an existence matcher",
      code: `${VT}test("a", async () => { await expect.poll(() => load()).toBeTruthy(); });`,
      errors: [weak]
    },
    {
      name: "test.fails, test.for, skipIf, and runIf",
      code: `${VT}test.fails("a", () => { expect(x).toBeDefined(); });
test.for([1])("b %i", (n) => { expect(make(n)).toBeDefined(); });
test.skipIf(ci)("c", () => { expect(x).toBeDefined(); });
it.runIf(ci)("d", () => { expect(x).toBeDefined(); });`,
      errors: [
        { ...weak, line: 2 },
        { ...weak, line: 3 },
        { ...weak, line: 4 },
        { ...weak, line: 5 }
      ]
    }
  ]
});
