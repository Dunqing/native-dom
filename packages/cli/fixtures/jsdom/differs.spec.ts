import { expect, it } from "vitest";

const onJsdom = () => navigator.userAgent.includes("jsdom");

it("reports the jsdom user agent", () => {
  expect(navigator.userAgent).toContain("jsdom");
});

it("measures a collapsed element", () => {
  if (onJsdom()) return;
  document.body.innerHTML = '<div style="width: 0px; height: 0px; overflow: hidden">x</div>';
  expect(document.body.firstElementChild!.getBoundingClientRect().width).toBeGreaterThan(0);
});

it("fails everywhere", () => {
  expect(1).toBe(2);
});
