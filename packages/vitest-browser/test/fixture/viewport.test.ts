// The window starts at Vitest's browser.viewport (default 414x896), as the
// tester iframe does in Chromium, not at native-dom's own 1024x768.
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";

const hasLayout = () => document.documentElement.getBoundingClientRect().width > 0;
const layoutTest = test.skipIf(!hasLayout());

test("the window starts at Vitest's default viewport", () => {
  expect([window.innerWidth, window.innerHeight]).toEqual([414, 896]);
  expect(window.matchMedia("(max-width: 414px) and (min-height: 896px)").matches).toBe(true);
});

layoutTest("an element below y=768 can be clicked", async () => {
  document.body.innerHTML = `<button style="position: fixed; top: 800px; left: 0">Low</button>`;
  const button = document.querySelector("button")!;
  let clicks = 0;
  button.addEventListener("click", () => clicks++);
  await userEvent.click(button, { timeout: 1000 });
  expect(clicks).toBe(1);
});

test("page.viewport() resizes the window", async () => {
  await page.viewport(1280, 720);
  expect([window.innerWidth, window.innerHeight]).toEqual([1280, 720]);
});
