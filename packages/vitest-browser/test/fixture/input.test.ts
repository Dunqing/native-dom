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

test("keys after fill edit at the caret", async () => {
  document.body.innerHTML = `<input>`;
  const input = document.querySelector("input")!;
  await page.getByRole("textbox").fill("1234");
  expect([input.selectionStart, input.selectionEnd]).toEqual([4, 4]);
  await userEvent.keyboard("{Backspace}");
  expect(input.value).toBe("123");
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}5");
  expect(input.value).toBe("1523");
});

test("arrow keys, Home and End move and extend the caret as in Chromium", async () => {
  document.body.innerHTML = `<input value="abcdef"><textarea>one\ntwo three\nsix</textarea>`;
  const input = document.querySelector("input")!;
  const keys: string[] = [];
  input.addEventListener("keydown", (event) => keys.push(`${event.key}:${event.shiftKey}`));
  input.focus();
  input.setSelectionRange(2, 4);
  await userEvent.keyboard("{ArrowLeft}");
  expect([input.selectionStart, input.selectionEnd]).toEqual([2, 2]);
  await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
  expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([
    2,
    4,
    "forward"
  ]);
  await userEvent.keyboard("{Shift>}{Home}{/Shift}");
  expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([
    0,
    2,
    "backward"
  ]);
  await userEvent.keyboard("{ArrowDown}");
  expect([input.selectionStart, input.selectionEnd]).toEqual([6, 6]);
  await userEvent.keyboard("{ArrowUp}");
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 0]);
  expect(keys).toEqual([
    "ArrowLeft:false",
    "Shift:true",
    "ArrowRight:true",
    "ArrowRight:true",
    "Shift:true",
    "Home:true",
    "ArrowDown:false",
    "ArrowUp:false"
  ]);

  const textarea = document.querySelector("textarea")!;
  textarea.focus();
  textarea.setSelectionRange(6, 6);
  await userEvent.keyboard("{Home}");
  expect(textarea.selectionStart).toBe(4);
  await userEvent.keyboard("{End}");
  expect(textarea.selectionStart).toBe(13);
  await userEvent.keyboard("{ArrowDown}");
  expect(textarea.selectionStart).toBe(17);
  // Up keeps the column Down started from (9), as Chromium does.
  await userEvent.keyboard("{ArrowUp}");
  expect(textarea.selectionStart).toBe(13);
  await userEvent.keyboard("{ArrowUp}");
  expect(textarea.selectionStart).toBe(3);
  await userEvent.keyboard("{ArrowUp}");
  expect(textarea.selectionStart).toBe(0);

  // A page that cancels the keydown keeps the caret.
  input.addEventListener("keydown", (event) => event.preventDefault());
  input.focus();
  input.setSelectionRange(3, 3);
  await userEvent.keyboard("{ArrowLeft}{Home}");
  expect(input.selectionStart).toBe(3);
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
