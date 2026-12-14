import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";

test("window.focus returns to the hovered tester without moving the pointer", async () => {
  const parent = window.parent;
  const frame = window.frameElement as HTMLIFrameElement;
  expect(parent).not.toBe(window);
  expect(window.top).toBe(parent);
  expect(parent.document).not.toBe(document);
  expect(frame.contentWindow).toBe(window);
  expect(parent.frames[0]).toBe(window);
  expect(frame.contentDocument).toBe(document);

  const button = document.createElement("button");
  button.textContent = "hover";
  document.body.append(button);
  const input = parent.document.createElement("input");
  input.style.cssText = "position:fixed;left:-1000px";
  parent.document.body.append(input);
  const log: string[] = [];
  function record(this: Window, event: Event) {
    if (event.target === this && event.currentTarget === this) {
      log.push((this === window ? "tester " : "parent ") + event.type);
    }
  }
  for (const target of [parent, window]) {
    target.addEventListener("blur", record);
    target.addEventListener("focus", record);
  }
  try {
    input.focus();
    await userEvent.hover(button);
    expect(document.hasFocus()).toBe(false);
    expect(document.activeElement).toBe(document.body);
    expect(parent.document.activeElement).toBe(input);
    log.length = 0;
    window.focus();
    window.focus();
    expect(document.hasFocus()).toBe(true);
    expect(parent.document.activeElement).toBe(frame);
    expect(button.matches(":hover")).toBe(true);
    input.focus();
    expect(document.hasFocus()).toBe(false);
    expect(button.matches(":hover")).toBe(true);
    expect(log).toEqual(["parent blur", "tester focus", "tester blur", "parent focus"]);
    log.length = 0;
    await userEvent.keyboard("a");
    expect(log).toEqual(["parent blur", "tester focus"]);
    expect(document.hasFocus()).toBe(true);
  } finally {
    for (const target of [parent, window]) {
      target.removeEventListener("blur", record);
      target.removeEventListener("focus", record);
    }
    input.remove();
    button.remove();
  }
});
