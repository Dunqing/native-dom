import { test, expect } from "vitest";
test("dom works", () => {
  document.body.innerHTML = '<button id="b" style="color: red">hi</button>';
  const b = document.getElementById("b");
  let clicked = 0;
  b.addEventListener("click", () => clicked++);
  b.click();
  expect(clicked).toBe(1);
  expect(b.textContent).toBe("hi");
  expect(getComputedStyle(b).color).toBe("rgb(255, 0, 0)");
  expect(navigator.userAgent).toContain("Chrome");
  expect(typeof process.versions.node).toBe("string");
});
