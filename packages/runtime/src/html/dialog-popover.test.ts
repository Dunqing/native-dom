import { expect, it } from "vite-plus/test";
import { Element, HTMLDetailsElement, HTMLDialogElement, Window } from "../index.js";

it("matches :modal and :open as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<style>dialog { width: 1px } :modal { width: 2px } details:open { width: 3px }</style>" +
    "<dialog id=a></dialog><dialog id=b></dialog><details id=c><summary>s</summary></details>";
  const a = document.getElementById("a") as HTMLDialogElement;
  const b = document.getElementById("b") as HTMLDialogElement;
  const details = document.getElementById("c") as HTMLDetailsElement;
  const width = (element: Element) => window.getComputedStyle(element).width;
  expect(a.matches(":modal")).toBe(false);
  expect(document.querySelector(":open")).toBeNull();

  const detached = document.createElement("dialog");
  expect(() => detached.showModal()).toThrow(
    expect.objectContaining({ name: "InvalidStateError" })
  );
  expect(detached.open).toBe(false);

  a.showModal();
  expect(a.matches(":modal")).toBe(true);
  expect(a.matches(":open")).toBe(true);
  expect(document.querySelectorAll(":modal")).toHaveLength(1);
  expect(width(a)).toBe("2px");
  expect(width(b)).toBe("1px");
  a.showModal();
  expect(() => a.show()).toThrow(expect.objectContaining({ name: "InvalidStateError" }));
  b.show();
  expect(b.matches(":open")).toBe(true);
  expect(b.matches(":modal")).toBe(false);
  expect(() => b.showModal()).toThrow(expect.objectContaining({ name: "InvalidStateError" }));

  a.close();
  expect(a.matches(":modal")).toBe(false);
  expect(a.matches(":open")).toBe(false);
  expect(width(a)).toBe("1px");

  // As Chromium 158, removing the open attribute keeps the modal flag; close() or
  // removing the dialog clears it.
  a.showModal();
  a.removeAttribute("open");
  expect(a.matches(":modal")).toBe(true);
  a.setAttribute("open", "");
  a.close();
  expect(a.matches(":modal")).toBe(false);
  a.showModal();
  a.remove();
  document.body.append(a);
  expect(a.matches(":modal")).toBe(false);
  expect(a.matches(":open")).toBe(true);

  expect(width(details)).toBe("auto");
  details.open = true;
  expect(details.matches(":open")).toBe(true);
  expect(width(details)).toBe("3px");
  details.open = false;
  expect(details.matches(":open")).toBe(false);
  expect(width(details)).toBe("auto");
  expect(document.createElement("select").matches(":open")).toBe(false);
});

it("queues a details toggle event for each change of its open attribute, as Chromium does", async () => {
  const window = new Window();
  const { document } = window;
  const details = document.createElement("details");
  document.body.append(details);
  const events: string[] = [];
  details.addEventListener("toggle", (event) => {
    const { oldState, newState } = event as unknown as { oldState: string; newState: string };
    events.push(`${event.constructor.name} ${oldState}->${newState}`);
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  details.setAttribute("open", "");
  expect(events).toEqual([]);
  await settle();
  details.setAttribute("open", "again");
  await settle();
  details.removeAttribute("open");
  await settle();
  details.toggleAttribute("OPEN");
  await settle();
  // Changes before the event fires coalesce into one that keeps the first old state.
  details.open = false;
  details.open = true;
  await settle();
  expect(events).toEqual([
    "ToggleEvent closed->open",
    "ToggleEvent open->closed",
    "ToggleEvent closed->open",
    "ToggleEvent open->open"
  ]);
});
