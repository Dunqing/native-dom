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

test("fill types into email and number inputs and sets date-like values", async () => {
  document.body.innerHTML = `<input id=email type=email><input id=num type=number><input id=date type=date><input id=range type=range><input id=color type=color><input id=cb type=checkbox><select id=sel><option>a</option></select>`;
  const field = (id: string) => document.getElementById(id) as HTMLInputElement;
  const fill = (id: string, value: string) =>
    page.elementLocator(field(id)).fill(value, { timeout: 300 });
  const log: string[] = [];
  for (const type of ["input", "change"]) {
    field("date").addEventListener(type, () => log.push(type));
  }
  await fill("email", "a@b.co");
  await fill("num", "12");
  await fill("date", "2020-01-02");
  await fill("range", "70");
  await fill("color", "#ff0000");
  expect(["email", "num", "date", "range", "color"].map((id) => field(id).value)).toEqual([
    "a@b.co",
    "12",
    "2020-01-02",
    "70",
    "#ff0000"
  ]);
  expect(log).toEqual(["input", "change"]);
  // Typing after fill appends, as the caret is at the end.
  await userEvent.type(field("email"), "m");
  await userEvent.type(field("num"), "3");
  expect([field("email").value, field("num").value]).toEqual(["a@b.com", "123"]);
  await expect(fill("num", "abc")).rejects.toThrow(/input\[type=number\]/);
  await expect(fill("date", "nope")).rejects.toThrow(/Malformed value/);
  await expect(fill("cb", "a")).rejects.toThrow(/"checkbox" cannot be filled/);
  await expect(fill("sel", "a")).rejects.toThrow(/not an <input>/);
});

test("fill is one insertText edit and leaving fires change", async () => {
  document.body.innerHTML = `<input id=a><input id=max maxlength=3><button>x</button><div id=ce contenteditable>old</div>`;
  const a = document.getElementById("a") as HTMLInputElement;
  const log: string[] = [];
  for (const type of ["beforeinput", "input", "change", "select", "blur"]) {
    a.addEventListener(type, (event: any) => log.push(`${type}:${event.inputType ?? ""}`));
  }
  await page.elementLocator(a).fill("one");
  await page.getByRole("button").click();
  expect(log).toEqual(["beforeinput:insertText", "input:insertText", "change:", "blur:"]);

  // The edit replaces the whole value, selected first; Chromium then fires one
  // select, from that selection.
  log.length = 0;
  let selected: number[] = [];
  a.addEventListener("beforeinput", () => (selected = [a.selectionStart!, a.selectionEnd!]), {
    once: true
  });
  await page.elementLocator(a).clear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(selected).toEqual([0, 3]);
  expect([a.value, ...log]).toEqual([
    "",
    "beforeinput:deleteContentForward",
    "input:deleteContentForward",
    "select:"
  ]);
  await page.elementLocator(a).fill("one");
  await page.getByRole("button").click();

  // Refocusing without an edit fires no second change.
  log.length = 0;
  a.focus();
  await page.getByRole("button").click();
  expect(log).toEqual(["blur:"]);

  // user-event's own change on blur after typing isn't doubled.
  log.length = 0;
  await userEvent.type(a, "!");
  await page.elementLocator(a).fill("two");
  await page.getByRole("button").click();
  expect(log.filter((entry) => entry === "change:")).toHaveLength(1);

  const max = document.getElementById("max") as HTMLInputElement;
  await page.elementLocator(max).fill("abcdef");
  expect(max.value).toBe("abc");

  // A canceled beforeinput keeps the value.
  max.addEventListener("beforeinput", (event) => event.preventDefault());
  await page.elementLocator(max).fill("xyz");
  expect(max.value).toBe("abc");

  const ce = document.getElementById("ce")!;
  await page.elementLocator(ce).fill("new");
  expect(ce.innerHTML).toBe("new");
});

test("fill on an empty input fires no select, and clear on one only beforeinput", async () => {
  document.body.innerHTML = `<input id=a><button>x</button>`;
  const a = document.getElementById("a") as HTMLInputElement;
  const log: string[] = [];
  for (const type of ["beforeinput", "input", "select"]) {
    a.addEventListener(type, (event: any) => log.push(`${type}:${event.inputType ?? ""}`));
  }
  await page.elementLocator(a).clear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(log).toEqual(["beforeinput:deleteContentForward"]);
  log.length = 0;
  await page.elementLocator(a).fill("one");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(log).toEqual(["beforeinput:insertText", "input:insertText"]);
});

test("fill on a textarea fires an input per line and line break, as Chromium", async () => {
  document.body.innerHTML = `<textarea></textarea>`;
  const textarea = document.querySelector("textarea")!;
  const log: Array<[string, string, string | null, string]> = [];
  for (const type of ["beforeinput", "input"]) {
    textarea.addEventListener(type, (event: any) =>
      log.push([type, event.inputType, event.data, textarea.value])
    );
  }
  const fill = async (value: string) => {
    log.length = 0;
    await page.elementLocator(textarea).fill(value);
    return log.map(([type, inputType, data]) => [type, inputType, data]);
  };
  expect(await fill("a\nb\n\nc")).toEqual([
    ["beforeinput", "insertText", "a\nb\n\nc"],
    ["input", "insertText", "a"],
    ["input", "insertText", null],
    ["input", "insertText", "b"],
    ["input", "insertText", null],
    ["input", "insertText", null],
    ["input", "insertText", "c"]
  ]);
  // Every input sees the whole new value.
  expect(
    log.filter(([type]) => type === "input").every(([, , , value]) => value === "a\nb\n\nc")
  ).toBe(true);
  expect(await fill("one\r\ntwo\n")).toEqual([
    ["beforeinput", "insertText", "one\r\ntwo\n"],
    ["input", "insertText", "one"],
    ["input", "insertText", null],
    ["input", "insertText", "two"],
    ["input", "insertText", null]
  ]);
  expect(await fill("\n")).toEqual([
    ["beforeinput", "insertText", "\n"],
    ["input", "insertLineBreak", null]
  ]);
  expect(await fill("ab")).toEqual([
    ["beforeinput", "insertText", "ab"],
    ["input", "insertText", "ab"]
  ]);
});

test("fill on a contenteditable makes a div per line, as Chromium", async () => {
  document.body.innerHTML = `<div contenteditable>old<b>x</b></div>`;
  const host = document.querySelector("div")!;
  const log: Array<[string, string, string | null, string]> = [];
  for (const type of ["beforeinput", "input"]) {
    host.addEventListener(type, (event: any) =>
      log.push([type, event.inputType, event.data, host.innerHTML])
    );
  }
  const fill = async (value: string) => {
    log.length = 0;
    await page.elementLocator(host).fill(value);
    const selection = document.getSelection()!;
    return {
      html: host.innerHTML,
      events: log.map(([type, inputType, data]) => [type, inputType, data]),
      caret: `${selection.focusNode?.nodeName}@${selection.focusOffset}`
    };
  };
  expect(await fill("ab\n\ncd\n")).toEqual({
    html: "ab<div><br></div><div>cd</div><div><br></div>",
    events: [
      ["beforeinput", "insertText", "ab\n\ncd\n"],
      ["input", "insertText", "ab"],
      ["input", "insertText", null],
      ["input", "insertText", null],
      ["input", "insertText", "cd"],
      ["input", "insertText", null]
    ],
    caret: "DIV@0"
  });
  // Every input sees the whole new content.
  expect(
    log.filter(([type]) => type === "input").every(([, , , html]) => html === host.innerHTML)
  ).toBe(true);
  expect(await fill("\na")).toEqual({
    html: "<br><div>a</div>",
    events: [
      ["beforeinput", "insertText", "\na"],
      ["input", "insertText", null],
      ["input", "insertText", "a"]
    ],
    caret: "#text@1"
  });
  expect(await fill("\n")).toEqual({
    html: "<div><br></div><div><br></div>",
    events: [
      ["beforeinput", "insertText", "\n"],
      ["input", "insertParagraph", null]
    ],
    caret: "DIV@0"
  });
  host.addEventListener("beforeinput", (event) => event.preventDefault(), { once: true });
  expect((await fill("a\nb")).html).toBe("<div><br></div><div><br></div>");
});

// Chromium 158 with Playwright's input: a click that focuses hides the ring of a later
// focus(), a key press brings it back, and dispatched events count for neither.
test(":focus-visible follows the provider's input, not dispatched events", async () => {
  document.body.innerHTML = `<button id=a>a</button><button id=b>b</button><button id=c>c</button>`;
  const [a, b, c] = ["a", "b", "c"].map((id) => document.getElementById(id)!);
  const results: boolean[] = [];
  await page.getByRole("button", { name: "a" }).click();
  results.push(a.matches(":focus-visible"));
  b.focus();
  results.push(b.matches(":focus-visible"));
  c.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
  c.focus();
  results.push(c.matches(":focus-visible"));
  await userEvent.keyboard("x");
  a.focus();
  results.push(a.matches(":focus-visible"));
  await userEvent.keyboard("{Control}");
  b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  b.focus();
  results.push(b.matches(":focus-visible"));
  expect(results).toEqual([false, false, false, true, true]);
});

test("held keys are the client's: type() and keyboard() release each other's", async () => {
  const log: string[] = [];
  const signal = AbortSignal.timeout(5000);
  const key = (e: any) => log.push(`${e.type}:${e.key}${e.shiftKey ? "+shift" : ""}`);
  document.addEventListener("keydown", key, { capture: true, signal });
  document.addEventListener("keyup", key, { capture: true, signal });
  // Recorded with Vitest's Playwright provider in Chromium 158.
  document.body.innerHTML = `<input id=t>`;
  await userEvent.type(document.querySelector("input")!, "{Shift>}a", { skipAutoClose: true });
  await userEvent.keyboard("{/Shift}b");
  expect([log.splice(0), document.querySelector("input")!.value]).toEqual([
    [
      "keydown:Shift+shift",
      "keydown:a+shift",
      "keyup:a+shift",
      "keyup:Shift",
      "keydown:b",
      "keyup:b"
    ],
    "ab"
  ]);
  document.body.innerHTML = `<input id=t>`;
  await userEvent.keyboard("{Shift>}");
  await userEvent.type(document.querySelector("input")!, "a{/Shift}", { skipAutoClose: true });
  await userEvent.keyboard("{Shift>}b{/Shift}c");
  expect([log.splice(0), document.querySelector("input")!.value]).toEqual([
    [
      "keydown:Shift+shift",
      "keydown:a+shift",
      "keyup:a+shift",
      "keyup:Shift",
      "keydown:Shift+shift",
      "keydown:b+shift",
      "keyup:b+shift",
      "keyup:Shift",
      "keydown:c",
      "keyup:c"
    ],
    "abc"
  ]);
  // userEvent.cleanup() releases what the client holds.
  await userEvent.keyboard("{Shift>}");
  await userEvent.cleanup();
  expect(log.splice(0)).toEqual(["keydown:Shift+shift", "keyup:Shift"]);
});
