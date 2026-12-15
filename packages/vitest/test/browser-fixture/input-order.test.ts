// When input events run relative to each other and to the page's tasks, checked against
// Chromium 158 with Playwright 1.66 (page.locator() actions on the same markup).
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";

const id = (target: EventTarget | null) =>
  (target as Element | null)?.id || (target as any)?.localName;

function record(types: string[], log: string[]) {
  const signal = AbortSignal.timeout(5000);
  for (const type of types) {
    document.addEventListener(type, (event) => log.push(`${type}@${id(event.target)}`), {
      capture: true,
      signal
    });
  }
}

test("a key sent before a click goes first", async () => {
  document.body.innerHTML = '<button id="target">target</button>';
  const log: string[] = [];
  record(["keydown", "pointerdown"], log);
  await Promise.all([userEvent.keyboard("{Shift}"), page.getByRole("button").click()]);
  expect(log).toEqual(["keydown@body", "pointerdown@target"]);
});

test("clicks sent together run one after the other, in the order they were sent", async () => {
  document.body.innerHTML = '<button id="trigger" data-testid="trigger">open</button>';
  const log: string[] = [];
  record(["pointerdown", "pointerup", "click"], log);
  const outside = id(document.elementFromPoint(window.innerWidth - 1, 1));
  // The trigger's locator looks its element up; the outside click's element is known.
  await Promise.all([
    page.getByTestId("trigger").click({ force: true }),
    page
      .elementLocator(document.documentElement)
      .click({ force: true, position: { x: window.innerWidth - 1, y: 1 } })
  ]);
  expect(log).toEqual([
    "pointerdown@trigger",
    "pointerup@trigger",
    "click@trigger",
    `pointerdown@${outside}`,
    `pointerup@${outside}`,
    `click@${outside}`
  ]);
});

test("a timer that pointerdown queues runs after the click", async () => {
  document.body.innerHTML = '<button id="target">target</button>';
  const log: string[] = [];
  record(["pointerdown", "pointerup", "click"], log);
  const target = document.getElementById("target")!;
  target.addEventListener("pointerdown", () => setTimeout(() => log.push("timer"), 0));
  target.addEventListener("pointerdown", () => queueMicrotask(() => log.push("microtask")));
  await page.getByRole("button").click();
  expect(log).toEqual([
    "pointerdown@target",
    "microtask",
    "pointerup@target",
    "click@target",
    "timer"
  ]);
});

test("timers already due run before an action's input", async () => {
  document.body.innerHTML = '<input id="field">';
  const field = document.getElementById("field") as HTMLInputElement;
  field.focus();
  const log: string[] = [];
  record(["keydown"], log);
  setTimeout(() => log.push("timer"), 5);
  const start = performance.now();
  while (performance.now() - start < 10);
  await userEvent.keyboard("a");
  expect(log).toEqual(["timer", "keydown@field"]);
});

test("a caret move's selectionchange and a due timer run before the keyup", async () => {
  document.body.innerHTML = '<input id="field" value="abc">';
  const field = document.getElementById("field") as HTMLInputElement;
  field.focus();
  field.setSelectionRange(3, 3);
  await new Promise((done) => setTimeout(done, 5));
  const log: string[] = [];
  record(["keydown", "keyup"], log);
  document.addEventListener("selectionchange", () => log.push("selectionchange"), {
    signal: AbortSignal.timeout(5000)
  });
  field.addEventListener("keydown", () => setTimeout(() => log.push("timer"), 0), { once: true });
  await userEvent.keyboard("{ArrowLeft}");
  expect(log).toEqual(["keydown@field", "timer", "selectionchange", "keyup@field"]);
  expect(field.selectionStart).toBe(2);
});
