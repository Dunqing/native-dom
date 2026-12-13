import { CSSStyleDeclaration as RuntimeStyle } from "@native-dom/runtime";
import { expect, it } from "vitest";

it("doesn't see the other file's globals or document", () => {
  expect(globalThis.leakedByA).toBeUndefined();
  expect(RuntimeStyle).toBe(CSSStyleDeclaration);
  const proto = RuntimeStyle.prototype;
  const get = Object.getOwnPropertyDescriptor(proto, "marginTop").get;
  expect(get).toBe(Object.getOwnPropertyDescriptor(proto, "margin-top").get);
  expect(get.fixtureTouched).toBeUndefined();
  get.fixtureTouched = true;
  expect(document.getElementById("a")).toBeNull();
  expect(document.body.childNodes.length).toBe(0);
});
