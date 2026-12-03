// One copy of each package for a dependency left to Node (index.test.ts sets up node_modules,
// resolve.alias, optimizeDeps.include and the client's "browser" condition).
import { expect, test } from "vitest";
import * as aliased from "aliased";
import * as conditional from "conditional";
import * as prebundled from "prebundled";
import { sub } from "aliased/sub.js";
import * as throughUsesAliased from "through-uses-aliased";
import * as usesAliased from "uses-aliased";
import * as usesAliasedSub from "uses-aliased-sub";
import * as usesConditional from "uses-conditional";
import * as usesPrebundled from "uses-prebundled";

test("a package Vite resolves with other export conditions", () => {
  expect(conditional.build).toBe("browser");
  expect(usesConditional.copy).toBe(conditional.copy);
});

test("an aliased package", () => {
  expect(aliased.from).toBe("source");
  expect(usesAliased.copy).toBe(aliased.copy);
});

test("an aliased package a dependency reaches through another", () => {
  expect(throughUsesAliased.copy).toBe(aliased.copy);
});

test("an aliased subpath", () => {
  expect(usesAliasedSub.sub).toBe(sub);
});

test("a pre-bundled package", () => {
  expect(usesPrebundled.copy).toBe(prebundled.copy);
});
