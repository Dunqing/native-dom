// The tester page's style: body fills the viewport, as on Vitest's Chromium
// tester page, and the style element is as invisible as the tester page's
// (no id), so tests counting id'd elements see only their own.
import { expect, test } from "vitest";

test("the tester style has no id and body fills the viewport", () => {
  expect(document.querySelectorAll("[id]")).toHaveLength(0);
  const styles = document.head.querySelectorAll("style");
  expect(styles).toHaveLength(1);
  expect(styles[0].attributes).toHaveLength(0);
  expect(getComputedStyle(document.body).minHeight).toBe("896px");
  expect(getComputedStyle(document.body).marginTop).toBe("0px");
});

test("removing head content in one test", () => {
  document.head.innerHTML = "";
  expect(getComputedStyle(document.body).minHeight).not.toBe("896px");
});

test("restores the tester style once for the next test", () => {
  expect(document.head.querySelectorAll("style")).toHaveLength(1);
  expect(getComputedStyle(document.body).minHeight).toBe("896px");
});
