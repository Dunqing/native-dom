import { expect, test, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";

test("clicks and types through locators", async () => {
  document.body.innerHTML = `<label>Name <input></label><button>Save</button><p id=out></p>`;
  const button = document.querySelector("button")!;
  const events: string[] = [];
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    button.addEventListener(type, () => events.push(type));
  }
  await page.getByRole("textbox", { name: "Name" }).fill("Ada");
  await page.getByRole("button", { name: "Save" }).click();
  await userEvent.type(page.getByRole("textbox"), "!");
  expect(document.querySelector("input")!.value).toBe("Ada!");
  expect(events).toEqual(["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
  await expect.element(page.getByRole("button")).toBeInTheDocument();
});

test("viewport resizes the window", async () => {
  await page.viewport(400, 300);
  expect([innerWidth, innerHeight]).toEqual([400, 300]);
  expect(matchMedia("(max-width: 500px)").matches).toBe(true);
});

test("unknown commands need a browser", async () => {
  await expect((commands as any).nope()).rejects.toThrow(/needs a real browser/);
});

// Needs a binding built with the `layout` feature; without it boxes have no size.
const hasLayout = () => document.documentElement.getBoundingClientRect().width > 0;

test.skipIf(!hasLayout())("clicks land on the element hit at the center", async () => {
  document.body.innerHTML = `<button style="width: 100px; height: 40px">Under</button>
    <div id=overlay style="position: fixed; inset: 0"></div>`;
  const hits: string[] = [];
  document.addEventListener("click", (event) => hits.push((event.target as Element).localName));
  await expect(page.getByRole("button").click({ timeout: 300 })).resolves.toBeUndefined();
  expect(hits).toEqual(["div"]);
  await expect.element(page.getByRole("button")).toBeVisible();
});
