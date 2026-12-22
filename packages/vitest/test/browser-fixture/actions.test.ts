// Input and actionability cases, checked against @vitest/browser-playwright in Chromium.
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";

const name = (target: EventTarget | null) =>
  target instanceof Element ? target.id || target.localName : String(target);

function record(types: string[], elements: Element[]) {
  const log: string[] = [];
  for (const el of elements) {
    for (const type of types) {
      el.addEventListener(type, (event) => {
        if (event.target !== el) return;
        const related = (event as MouseEvent).relatedTarget;
        log.push(`${name(el)}:${type}${related === undefined ? "" : `(${name(related)})`}`);
      });
    }
  }
  return log;
}

test("a click after a hover leaves the hovered element first", async () => {
  document.body.innerHTML = `<button id=a>A</button><button id=b>B</button>`;
  const [a, b] = document.querySelectorAll("button");
  await page.getByRole("button", { name: "A" }).hover();
  const log = record(
    [
      "pointerover",
      "pointerout",
      "pointerenter",
      "pointerleave",
      "mouseover",
      "mouseout",
      "mouseenter",
      "mouseleave"
    ],
    [a!, b!]
  );
  await page.getByRole("button", { name: "B" }).click();
  expect(log).toEqual([
    "a:pointerout(b)",
    "a:pointerleave(b)",
    "b:pointerover(a)",
    "b:pointerenter(a)",
    "a:mouseout(b)",
    "a:mouseleave(b)",
    "b:mouseover(a)",
    "b:mouseenter(a)"
  ]);
});

test("click, dblClick and tripleClick send Chromium's click counts", async () => {
  document.body.innerHTML = `<button>B</button>`;
  const button = document.querySelector("button")!;
  const log: string[] = [];
  for (const type of ["mousedown", "mouseup", "click", "dblclick"]) {
    button.addEventListener(type, (event) => log.push(`${type}${(event as MouseEvent).detail}`));
  }
  const locator = page.getByRole("button");
  await locator.click();
  await locator.click();
  expect(log.splice(0)).toEqual([
    "mousedown1",
    "mouseup1",
    "click1",
    "mousedown1",
    "mouseup1",
    "click1"
  ]);
  await locator.dblClick();
  expect(log.splice(0)).toEqual([
    "mousedown1",
    "mouseup1",
    "click1",
    "mousedown2",
    "mouseup2",
    "click2",
    "dblclick2"
  ]);
  await locator.tripleClick();
  expect(log.splice(0)).toEqual([
    "mousedown1",
    "mouseup1",
    "click1",
    "mousedown2",
    "mouseup2",
    "click2",
    "dblclick2",
    "mousedown3",
    "mouseup3",
    "click3"
  ]);
});

test("clicks carry the held modifiers and activate controls", async () => {
  document.body.innerHTML = `<label for=box>Check</label><input id=box type=checkbox><input id=text value=abc>`;
  const checkbox = document.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  const label = document.querySelector("label")!;
  const keys: string[] = [];
  label.addEventListener("click", (event) => {
    if (event.target === label) keys.push(`shift:${event.shiftKey}`);
  });
  checkbox.addEventListener("click", (event) => keys.push(`ctrl:${event.ctrlKey}`));
  await page.getByText("Check").click({ modifiers: ["Shift"] });
  expect(checkbox.checked).toBe(true);
  await userEvent.keyboard("{Control>}");
  await page.getByRole("checkbox").click();
  await userEvent.keyboard("{/Control}");
  expect(checkbox.checked).toBe(false);
  expect(keys).toEqual(["shift:true", "ctrl:false", "ctrl:true"]);

  const text = document.querySelector<HTMLInputElement>("#text")!;
  await page.getByRole("textbox").click();
  expect(document.activeElement).toBe(text);
  expect([text.selectionStart, text.selectionEnd]).toEqual([3, 3]);
});

test("a click on an SVG icon inside a submit button submits its form", async () => {
  // Chromium 158 hit-tests the icon and activates the button around it.
  document.body.innerHTML = `<form><button id=send><svg id=icon width=24 height=24><rect width=24 height=24></rect></svg></button></form>`;
  const icon = document.getElementById("icon")!;
  const clicked: boolean[] = [];
  document.addEventListener("click", (event) => clicked.push(icon.contains(event.target as Node)));
  const submitters: string[] = [];
  document.querySelector("form")!.addEventListener("submit", (event) => {
    submitters.push(name(event.submitter));
    event.preventDefault();
  });
  await userEvent.click(icon);
  expect(clicked).toEqual([true]);
  expect(submitters).toEqual(["send"]);
});

test("a right click sends contextmenu after mousedown and auxclick", async () => {
  document.body.innerHTML = `<button>B</button>`;
  const button = document.querySelector("button")!;
  const log: string[] = [];
  for (const type of ["mousedown", "contextmenu", "mouseup", "click", "auxclick"]) {
    button.addEventListener(type, (event) => log.push(`${type}${(event as MouseEvent).button}`));
  }
  await page.getByRole("button").click({ button: "right" });
  expect(log).toEqual(["mousedown2", "contextmenu2", "mouseup2", "auxclick2"]);
});

// Chromium 158 logs: a right or middle press focuses as a left press does, a right press
// before contextmenu, and a cancelled mousedown doesn't. A right press keeps the selection.
test("right and middle presses focus", async () => {
  document.body.innerHTML = `<div id=menu tabindex=-1>Menu</div><button id=b>B</button>
    <div id=kept tabindex=0>Kept</div><p id=plain>Plain text</p><input id=i value="hello">`;
  const log: string[] = [];
  for (const type of ["mousedown", "focusin", "contextmenu"]) {
    document.addEventListener(type, (event) => log.push(`${type}:${name(event.target)}`), true);
  }
  document.getElementById("kept")!.addEventListener("mousedown", (e) => e.preventDefault());
  await page.getByText("Menu").click({ button: "right" });
  expect(log).toEqual(["mousedown:menu", "focusin:menu", "contextmenu:menu"]);
  await page.getByRole("button").click({ button: "middle" });
  expect(document.activeElement!.id).toBe("b");
  await page.getByText("Kept").click({ button: "right" });
  expect(document.activeElement!.id).toBe("b");
  await page.getByText("Plain text").click({ button: "right" });
  expect(document.activeElement).toBe(document.body);

  const input = document.getElementById("i") as HTMLInputElement;
  input.focus();
  input.select();
  await page.getByRole("textbox").click({ button: "right" });
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);
  await page.getByRole("textbox").click({ button: "middle" });
  expect([input.selectionStart, input.selectionEnd]).toEqual([5, 5]);

  // Into an unfocused control, a right press focuses it and puts the caret at the press (the
  // end here), whatever it had selected: Chromium 158 gives 11 in all four cases.
  document.body.innerHTML = `<button id=b>B</button><input id=i value="hello world">
    <textarea id=t>hello world</textarea>`;
  const carets: unknown[] = [];
  for (const id of ["i", "t", "i", "t"]) {
    const control = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
    control.setSelectionRange(0, carets.length < 2 ? 0 : 5);
    document.getElementById("b")!.focus();
    await page.elementLocator(control).click({ button: "right" });
    carets.push([document.activeElement!.id, control.selectionStart, control.selectionEnd]);
  }
  expect(carets).toEqual([
    ["i", 11, 11],
    ["t", 11, 11],
    ["i", 11, 11],
    ["t", 11, 11]
  ]);
  // Into a focused control, a right press keeps a selection it lands in, at the end here:
  // Chromium 158 keeps [0, 11] and [6, 11] and moves [0, 5] to the caret at 11.
  const kept: unknown[] = [];
  for (const id of ["i", "t"]) {
    const control = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
    for (const [start, end] of [
      [0, 11],
      [6, 11],
      [0, 5]
    ]) {
      control.focus();
      control.setSelectionRange(start!, end!);
      await page.elementLocator(control).click({ button: "right" });
      kept.push([id, control.selectionStart, control.selectionEnd]);
    }
  }
  expect(kept).toEqual([
    ["i", 0, 11],
    ["i", 6, 11],
    ["i", 11, 11],
    ["t", 0, 11],
    ["t", 6, 11],
    ["t", 11, 11]
  ]);
  // A selection the control's focus handlers set during a left or right press stays,
  // wherever the press lands, as in Chromium 158, also when it was already selected (the left
  // press after the right one); a collapsed one doesn't. Either way the page's selection
  // moves to the control: Chromium's getSelection() is then a caret before it, with the
  // control's selected text and the type that text gives.
  const selected: unknown[] = [];
  for (const id of ["i", "t"]) {
    const control = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
    for (const [button, start, end] of [
      ["right", 0, 11],
      ["left", 0, 11],
      ["right", 0, 5],
      ["right", 2, 2]
    ] as const) {
      control.onfocus = () => control.setSelectionRange(start, end);
      document.getElementById("b")!.focus();
      getSelection()!.selectAllChildren(document.getElementById("b")!);
      await page.elementLocator(control).click({ button });
      const { anchorNode, anchorOffset, type } = getSelection()!;
      selected.push([id, button, control.selectionStart, control.selectionEnd]);
      selected.push([name(anchorNode), anchorOffset, type, getSelection()!.toString()]);
    }
    control.onfocus = null;
  }
  expect(selected).toEqual([
    ["i", "right", 0, 11],
    ["body", 1, "Range", "hello world"],
    ["i", "left", 0, 11],
    ["body", 1, "Range", "hello world"],
    ["i", "right", 0, 5],
    ["body", 1, "Range", "hello"],
    ["i", "right", 11, 11],
    ["body", 1, "Caret", ""],
    ["t", "right", 0, 11],
    ["body", 3, "Range", "hello world"],
    ["t", "left", 0, 11],
    ["body", 3, "Range", "hello world"],
    ["t", "right", 0, 5],
    ["body", 3, "Range", "hello"],
    ["t", "right", 11, 11],
    ["body", 3, "Caret", ""]
  ]);
  // Double right and middle presses leave the caret there too: only left ones select a word.
  const field = document.getElementById("i") as HTMLInputElement;
  for (const button of ["right", "middle"] as const) {
    document.getElementById("b")!.focus();
    await page.elementLocator(field).dblClick({ button });
    expect([field.selectionStart, field.selectionEnd]).toEqual([11, 11]);
  }
});

test("a press places the caret in editable content under user-select: none", async () => {
  document.body.innerHTML = `<div style="user-select: none">
    <div id=ce contenteditable><p>first</p><p id=p>second text</p></div><p id=plain>plain</p></div>
    <p id=text>some text</p><button id=b>b</button>`;
  getSelection()!.removeAllRanges();
  const caret = () => {
    const { anchorNode, anchorOffset, type } = getSelection()!;
    return [anchorNode?.textContent, anchorOffset, type];
  };
  const log: string[] = [];
  document.addEventListener("selectstart", (event) => {
    log.push(`selectstart at ${name(event.target)}, trusted ${event.isTrusted}`);
  });
  await page.elementLocator(document.getElementById("p")!).click();
  expect(caret()).toEqual(["second text", 11, "Caret"]);
  expect(document.activeElement!.id).toBe("ce");
  // Outside editable content, user-select: none still keeps the selection where it was, and
  // a press that doesn't move the selection fires no selectstart.
  await page.elementLocator(document.getElementById("plain")!).click();
  await page.elementLocator(document.getElementById("b")!).click();
  expect(caret()).toEqual(["second text", 11, "Caret"]);
  // A canceled selectstart leaves the selection where it was.
  const cancel = (event: Event) => event.preventDefault();
  document.addEventListener("selectstart", cancel, { once: true });
  await page.elementLocator(document.getElementById("text")!).click();
  expect(caret()).toEqual(["second text", 11, "Caret"]);
  await page.elementLocator(document.getElementById("text")!).click();
  expect(caret()).toEqual(["some text", 9, "Caret"]);
  expect(log).toEqual([
    "selectstart at p, trusted true",
    "selectstart at text, trusted true",
    "selectstart at text, trusted true"
  ]);
});

test("actions time out on elements that can't receive them", async () => {
  document.body.innerHTML = `<button id=none style="display: none">None</button>
    <button id=hidden style="visibility: hidden">Hidden</button>
    <button id=under style="width: 100px; height: 40px">Under</button>
    <div id=overlay style="position: fixed; inset: 0"></div>`;
  const hits: string[] = [];
  document.addEventListener("click", (event) => hits.push(name(event.target)));
  const options = { timeout: 300 };
  await expect(page.getByText("None").click(options)).rejects.toThrow();
  await expect(page.getByText("Hidden").click(options)).rejects.toThrow();
  await expect(page.getByText("Under").click(options)).rejects.toThrow();
  await expect(page.getByText("Under").dblClick(options)).rejects.toThrow();
  expect(hits).toEqual([]);
});

test("inert elements aren't hit, and an empty contenteditable can be filled", async () => {
  document.body.innerHTML = `<div inert><button id=inert>Inert</button></div>
    <button id=under style="width: 100px; height: 40px">Under</button>
    <div inert style="position: fixed; inset: 0"></div>
    <div id=ce contenteditable></div>`;
  const hits: string[] = [];
  document.addEventListener("click", (event) => hits.push(name(event.target)));
  // An inert subtree is skipped by hit testing (Chromium 158): the inert button
  // can't be clicked, and the inert overlay doesn't cover the one under it.
  await expect(page.getByText("Inert").click({ timeout: 300 })).rejects.toThrow();
  const under = document.getElementById("under")!.getBoundingClientRect();
  expect(document.elementFromPoint(under.left + 5, under.top + 5)?.id).toBe("under");
  await page.getByText("Under").click();
  expect(hits).toEqual(["under"]);

  // An empty editing host is one line tall, so fill() can act on it.
  const ce = document.getElementById("ce")!;
  expect(ce.getBoundingClientRect().height).toBeGreaterThan(0);
  await page.elementLocator(ce).fill("hi", { timeout: 300 });
  expect(ce.textContent).toBe("hi");
});

test("actions wait for the located element to become enabled", async () => {
  document.body.innerHTML = `<button disabled>Later</button><input disabled>
    <button disabled><span>Inner</span></button>`;
  const [later, inner] = [...document.querySelectorAll("button")];
  const input = document.querySelector("input")!;
  const clicks: string[] = [];
  later!.addEventListener("click", () => clicks.push("later"));
  setTimeout(() => {
    later!.disabled = false;
    input.disabled = false;
  }, 200);
  await page.getByRole("button", { name: "Later" }).click();
  await page.getByRole("textbox").fill("x");
  expect(clicks).toEqual(["later"]);
  expect(input.value).toBe("x");

  input.readOnly = true;
  await expect(page.getByRole("textbox").fill("y", { timeout: 300 })).rejects.toThrow();
  await expect(page.getByRole("textbox").clear({ timeout: 300 })).rejects.toThrow();
  expect(input.value).toBe("x");

  inner!.addEventListener("click", () => clicks.push("inner"));
  await expect(page.getByText("Inner").click({ timeout: 300 })).rejects.toThrow();
  expect(clicks).toEqual(["later"]);

  // force skips the checks; Chromium sends pointer events but no mouse events to a disabled control.
  const log: string[] = [];
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    inner!.addEventListener(type, () => log.push(type));
    later!.addEventListener(type, () => log.push(type));
  }
  await page.getByText("Inner").click({ force: true });
  later!.disabled = true;
  await page.getByRole("button", { name: "Later" }).click({ force: true });
  expect(log).toEqual(["pointerdown", "pointerup", "pointerdown", "pointerup"]);
  expect(clicks).toEqual(["later"]);
});

test("fill and selectOptions wait for the element to be visible", async () => {
  document.body.innerHTML = `<input style="display: none"><select style="display: none"><option>a</option><option>b</option></select>`;
  const input = document.querySelector("input")!;
  const select = document.querySelector("select")!;
  await expect(
    page.getByRole("textbox", { includeHidden: true }).fill("x", { timeout: 300 })
  ).rejects.toThrow();
  setTimeout(() => {
    input.style.display = "";
    select.style.display = "";
  }, 100);
  await page.getByRole("textbox").fill("y");
  await userEvent.selectOptions(page.getByRole("combobox"), "b");
  expect([input.value, select.value]).toEqual(["y", "b"]);
});

test("a click moves the mouse once, and repeated presses select a word, then the line", async () => {
  document.body.innerHTML = `<button>B</button><input value="12/25/2025">`;
  const moves: string[] = [];
  document.addEventListener("mousemove", (event) => moves.push(name(event.target)));
  await page.getByRole("button").click();
  await page.getByRole("button").dblClick();
  expect(moves).toEqual(["button", "button"]);

  const input = document.querySelector("input")!;
  await page.getByRole("textbox").dblClick();
  expect([input.selectionStart, input.selectionEnd]).toEqual([6, 10]);
  await page.getByRole("textbox").tripleClick();
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 10]);
});

test("a triple click selects an element's text, a click collapses the selection", async () => {
  document.body.innerHTML = `<div id=copy>123-456 abc</div>`;
  await page.getByText("123-456 abc").tripleClick();
  expect(getSelection()!.toString().trim()).toBe("123-456 abc");
  await page.getByText("123-456 abc").click();
  expect(getSelection()!.isCollapsed).toBe(true);
});

test("actions scroll the element into view first", async () => {
  document.body.innerHTML = `<div style="height: 2000px"></div><button>Below</button><div style="height: 2000px"></div>`;
  const clicks: string[] = [];
  document.querySelector("button")!.addEventListener("click", () => clicks.push("below"));
  await page.getByRole("button").click();
  expect(clicks).toEqual(["below"]);
  const r = document.querySelector("button")!.getBoundingClientRect();
  expect(r.top > 0 && r.bottom < document.documentElement.clientHeight).toBe(true);
  scrollTo(0, 0);
});

test("click at a position, as Playwright's position option", async () => {
  document.body.innerHTML = `<button style="margin: 20px; width: 100px; height: 40px">B</button>`;
  const button = document.querySelector("button")!;
  const rect = button.getBoundingClientRect();
  let at = "";
  button.addEventListener("click", (event) => {
    at = `${event.clientX - rect.left},${event.clientY - rect.top},${event.offsetX},${event.offsetY}`;
  });
  await page.getByRole("button").click({ position: { x: 3, y: 4 } });
  // Measured from the padding box: the default 2px border is outside it.
  expect(at).toBe("5,6,3,4");
});

// These go through a locator built on @vitest/browser/locators' public Locator (commands.ts).
test("element actions act on the element they are given", async () => {
  document.body.innerHTML = `<button id=save>Save</button><input id=name><select id=pick><option>a</option><option>b</option></select>`;
  const button = document.querySelector("button")!;
  const input = document.querySelector("input")!;
  const select = document.querySelector("select")!;
  const log = record(["click"], [button]);
  await userEvent.click(button);
  expect(log).toEqual(["save:click(null)"]);
  await userEvent.fill(input, "Ada");
  expect(input.value).toBe("Ada");
  await userEvent.selectOptions(select, select.options[1]);
  expect(select.value).toBe("b");
});

// Chromium mode fails as Playwright does: the element given is named by the
// selector generated when the action is called, so one detached after the call
// is waited for until the action timeout. (Before the call, generating the
// selector throws, in both.)
const locatorTimeout = (action: string, ms: number, locator: string) =>
  expect.objectContaining({
    name: "TimeoutError",
    message: expect.stringMatching(
      new RegExp(
        `^locator\\.${action}: Timeout ${ms}ms exceeded\\.\\nCall log:\\n.*waiting for .*${locator}`,
        "s"
      )
    )
  });

test("an element detached after the action is called times out as in Playwright", async () => {
  document.body.innerHTML = `<input id=a><button>Other</button>`;
  const input = document.querySelector("input")!;
  for (const [action, act] of [
    ["click", () => userEvent.click(input, { timeout: 200 } as any)],
    ["fill", () => userEvent.fill(input, "x", { timeout: 200 } as any)],
    ["hover", () => userEvent.hover(input, { timeout: 200 } as any)],
    ["click", () => page.elementLocator(input).click({ timeout: 200 })]
  ] as const) {
    document.body.prepend(input);
    const done = act();
    input.remove();
    await expect(done).rejects.toEqual(locatorTimeout(action, 200, `locator\\('\\[id="a"\\]'\\)`));
  }
});

test("a locator that matches nothing times out as in Playwright", async () => {
  document.body.innerHTML = `<button>Other</button>`;
  await expect(page.getByRole("textbox").fill("x", { timeout: 200 })).rejects.toEqual(
    locatorTimeout("fill", 200, `getByRole\\('textbox'\\)`)
  );
});

test("an element detached before the action is called fails at once, as in Chromium", () => {
  const button = document.createElement("button");
  expect(() => userEvent.click(button)).toThrow(TypeError);
});

test("moves carry movementX/Y from the previous move, in whole pixels", async () => {
  document.body.innerHTML = `<button id=a style="margin-left:10.6px">A</button><button id=b style="margin:3px 0 0 41px">B</button>`;
  const [a, b] = document.querySelectorAll("button");
  await page.getByRole("button", { name: "A" }).hover();
  const log: string[] = [];
  for (const type of ["pointerover", "pointermove", "mousemove", "pointerdown", "click"]) {
    document.addEventListener(type, (event) => {
      const { movementX, movementY } = event as MouseEvent;
      log.push(`${type} ${movementX} ${movementY}`);
    });
  }
  const center = (el: Element) => {
    const r = el.getBoundingClientRect();
    return [Math.trunc(r.left + r.width / 2), Math.trunc(r.top + r.height / 2)];
  };
  const [ax, ay] = center(a!);
  const [bx, by] = center(b!);
  await page.getByRole("button", { name: "B" }).click();
  const move = `${bx! - ax!} ${by! - ay!}`;
  expect(log).toEqual([
    "pointerover 0 0",
    `pointermove ${move}`,
    `mousemove ${move}`,
    "pointerdown 0 0",
    "click 0 0"
  ]);
});

// As in Chromium, actions wait while the pointer is locked: the root element intercepts
// Playwright's hit check. Forced ones go to the lock element at the position the lock froze.
test("while the pointer is locked, only forced input goes, to the lock element", async () => {
  document.body.innerHTML = `<button id=a>A</button><button id=b>B</button><div id=lock></div>`;
  const lock = document.getElementById("lock")!;
  let last: MouseEvent | undefined;
  const track = (event: Event) => (last = event as MouseEvent);
  document.addEventListener("pointermove", track);
  await page.getByRole("button", { name: "A" }).hover();
  document.removeEventListener("pointermove", track);
  const { clientX, clientY } = last!;
  await lock.requestPointerLock();
  expect(document.pointerLockElement).toBe(lock);
  const log: string[] = [];
  for (const type of ["pointerover", "pointermove", "pointerdown", "click"]) {
    document.addEventListener(type, (event) => {
      const e = event as MouseEvent;
      log.push(`${type} ${name(e.target)} ${e.clientX},${e.clientY} ${e.movementX !== 0}`);
    });
  }
  await expect(page.getByRole("button", { name: "B" }).click({ timeout: 300 })).rejects.toThrow(
    /html intercepts pointer events/
  );
  expect(log).toEqual([]);
  await page.getByRole("button", { name: "B" }).click({ force: true });
  expect(log).toEqual([
    `pointermove lock ${clientX},${clientY} true`,
    `pointerdown lock ${clientX},${clientY} false`,
    // Chromium's click carries whole pixels (pointer-events.test.ts).
    `click lock ${Math.floor(clientX)},${Math.floor(clientY)} false`
  ]);
  document.exitPointerLock();
});
