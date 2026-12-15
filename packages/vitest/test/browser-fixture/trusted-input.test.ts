// The provider's actions dispatch trusted events, as Chromium does for Playwright's input,
// while events page code creates stay untrusted. Checked in Chromium 158 with Playwright.
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";

const types = [
  "pointerdown",
  "mousedown",
  "click",
  "keydown",
  "keypress",
  "beforeinput",
  "input",
  "keyup",
  "change"
];

function record(root: Node) {
  const log: string[] = [];
  const controller = new AbortController();
  for (const type of types) {
    root.addEventListener(
      type,
      (event) => log.push(`${(event.target as Element).id}:${type}:${event.isTrusted}`),
      { capture: true, signal: controller.signal }
    );
  }
  return { log, stop: () => controller.abort() };
}

test("clicks, typing and key presses are trusted", async () => {
  document.body.innerHTML = `<input id=t><button id=b>B</button>`;
  const { log, stop } = record(document);
  await page.getByRole("textbox").click();
  await userEvent.keyboard("a");
  await userEvent.fill(document.getElementById("t")!, "xy");
  document.getElementById("b")!.focus();
  await userEvent.keyboard("{Enter}");
  stop();
  expect(new Set(log)).toEqual(
    new Set([
      "t:pointerdown:true",
      "t:mousedown:true",
      "t:click:true",
      "t:keydown:true",
      "t:keypress:true",
      "t:beforeinput:true",
      "t:input:true",
      "t:keyup:true",
      // Focus leaving the edited field commits it.
      "t:change:true",
      "b:keydown:true",
      "b:keypress:true",
      "b:click:true",
      "b:keyup:true"
    ])
  );
});

test("a key's click keeps click()'s in-progress flag", async () => {
  // A click listener that calls click() again fires nothing more, as in Chromium.
  document.body.innerHTML = `<button id=b>B</button>`;
  const button = document.getElementById("b")!;
  const clicks: boolean[] = [];
  button.addEventListener("click", (event) => {
    clicks.push(event.isTrusted);
    button.click();
  });
  button.focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard(" ");
  expect(clicks).toEqual([true, true]);
});

test("a key's default action on a form control fires trusted events", async () => {
  document.body.innerHTML = `<input id=r type=range>`;
  const range = document.getElementById("r")!;
  range.focus();
  const { log, stop } = record(range);
  await userEvent.keyboard("{ArrowRight}");
  stop();
  expect(log).toEqual(["r:keydown:true", "r:input:true", "r:change:true", "r:keyup:true"]);
});

test("selectOption and fill of a date input stay untrusted, as Playwright's injected script", async () => {
  document.body.innerHTML = `<input id=d type=date><select id=s><option>a</option><option>b</option></select>`;
  const { log, stop } = record(document);
  await userEvent.fill(document.getElementById("d")!, "2020-01-01");
  await userEvent.selectOptions(document.getElementById("s")!, "b");
  stop();
  expect(log.filter((entry) => !entry.includes("pointer") && !entry.includes("mouse"))).toEqual(
    expect.arrayContaining(["d:input:false", "d:change:false", "s:input:false", "s:change:false"])
  );
  expect(log.filter((entry) => /^[ds]:(input|change):true$/.test(entry))).toEqual([]);
});

test("events page code dispatches stay untrusted", async () => {
  document.body.innerHTML = `<button id=b>B</button>`;
  const button = document.getElementById("b")!;
  const { log, stop } = record(button);
  button.click();
  button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  // A provider action in progress doesn't lend its trust to the page's own events.
  button.addEventListener("pointerdown", () => button.dispatchEvent(new Event("change")), {
    once: true
  });
  await page.getByRole("button").click();
  stop();
  expect(log).toEqual([
    "b:click:false",
    "b:mousedown:false",
    "b:keydown:false",
    "b:pointerdown:true",
    "b:change:false",
    "b:mousedown:true",
    "b:click:true"
  ]);
  expect(new Event("x").isTrusted).toBe(false);
});
