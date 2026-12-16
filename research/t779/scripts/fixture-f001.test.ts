import { test, expect } from "vitest";
test("f001", () => {
  document.body.innerHTML = "<div id=a><span>x001</span></div>";
  expect(document.querySelector("#a span")!.textContent).toBe("x001");
});
