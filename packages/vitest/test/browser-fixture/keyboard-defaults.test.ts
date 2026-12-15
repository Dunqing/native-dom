// Keyboard default actions on form controls and caret moves, against Chromium 158: each
// case's result was recorded with Playwright's keyboard.press in Chromium 158 on Linux
// (t256 repro/input-layer I08 and follow-up probes). See docs/design/editing.md.
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";

let log: string[] = [];
const $ = (id: string): any => document.getElementById(id);
const listen = (id: string, types: string[]) => {
  for (const type of types) {
    $(id).addEventListener(type, (e: any) =>
      log.push(`${id}:${type}${e.inputType !== undefined ? `/${e.inputType}/${e.data}` : ""}`)
    );
  }
};
const press = (chord: string) => {
  const keys = chord.split("+");
  const last = keys.pop()!;
  return userEvent.keyboard(
    keys.map((k) => `{${k}>}`).join("") +
      `{${last}}` +
      keys
        .reverse()
        .map((k) => `{/${k}}`)
        .join("")
  );
};
function setUp(html: string) {
  document.body.innerHTML = html;
  log = [];
}

afterEach(() => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  document.body.innerHTML = "";
});

test("arrows step a radio group, wrapping past disabled radios", async () => {
  setUp(
    `<input type=radio name=r id=r1 checked><input type=radio name=r id=r2 disabled><input type=radio name=r id=r3>`
  );
  for (const id of ["r1", "r2", "r3"]) listen(id, ["focus", "click", "input", "change"]);
  $("r1").focus();
  log = [];
  await press("ArrowUp");
  expect([log, document.activeElement!.id, $("r3").checked]).toEqual([
    ["r3:focus", "r3:click", "r3:input", "r3:change"],
    "r3",
    true
  ]);
  await press("ArrowDown");
  expect([document.activeElement!.id, $("r1").checked]).toEqual(["r1", true]);
  // Control+Arrow leaves the group as it is.
  await press("Control+ArrowDown");
  expect($("r1").checked).toBe(true);
});

test("arrows, Home and End step a closed select over its enabled options", async () => {
  setUp(`<select id=s><option>a</option><option disabled>b</option><option>c</option></select>`);
  listen("s", ["input", "change"]);
  $("s").focus();
  const values: string[] = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowUp", "ArrowRight", "End", "Home"]) {
    await press(key);
    values.push($("s").value);
  }
  expect(values).toEqual(["c", "c", "a", "c", "c", "a"]);
  expect(log).toEqual(Array(4).fill(["s:input", "s:change"]).flat());
  // A modifier leaves it alone.
  await press("Shift+ArrowDown");
  await press("Control+ArrowDown");
  expect($("s").value).toBe("a");
});

test("arrows, Home, End and PageDown step a range input", async () => {
  setUp(`<input type=range id=g min=0 max=10 value=5><input type=range id=r dir=rtl>`);
  listen("g", ["input", "change"]);
  $("g").focus();
  const values: string[] = [];
  for (const key of ["ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End", "PageDown"]) {
    await press(key);
    values.push($("g").value);
  }
  expect(values).toEqual(["6", "7", "6", "0", "10", "9"]);
  expect(log).toEqual(Array(6).fill(["g:input", "g:change"]).flat());
  // Right goes down in right-to-left text.
  $("r").focus();
  await press("ArrowRight");
  expect($("r").value).toBe("49");
});

test("ArrowUp and ArrowDown step a number input after beforeinput", async () => {
  setUp(`<input type=number id=n value=1><input type=number id=m value=5 max=5>`);
  listen("n", ["beforeinput", "input", "change"]);
  listen("m", ["beforeinput", "input", "change"]);
  $("n").focus();
  await press("ArrowUp");
  expect([log, $("n").value]).toEqual([["n:beforeinput/insertText/2", "n:input", "n:change"], "2"]);
  await press("Shift+ArrowUp");
  expect($("n").value).toBe("3");
  log = [];
  $("m").focus();
  await press("ArrowUp");
  expect([log, $("m").value]).toEqual([[], "5"]);
  $("n").addEventListener("beforeinput", (e: Event) => e.preventDefault());
  $("n").focus();
  await press("ArrowDown");
  expect($("n").value).toBe("3");
});

test("Escape clears a search field", async () => {
  setUp(`<input type=search id=t value=abc><input type=search id=e>`);
  listen("t", ["input", "search", "change"]);
  listen("e", ["input", "search", "change"]);
  $("t").focus();
  await press("Escape");
  $("e").focus();
  await press("Escape");
  expect([log, $("t").value]).toEqual([["t:input", "t:search"], ""]);
});

test("Control+Arrow, Control+Home and PageDown move the caret in text controls", async () => {
  setUp(
    `<input id=i value="foo bar baz"><textarea id=t>ab\ncd\nef</textarea>` +
      `<textarea id=p rows=4>a\nb\nc\nd\ne\nf\ng\nh\ni</textarea>`
  );
  const caret = async (id: string, from: number, key: string) => {
    $(id).focus();
    $(id).setSelectionRange(from, from);
    await press(key);
    return [$(id).selectionStart, $(id).selectionEnd, $(id).selectionDirection];
  };
  // A collapsed caret's direction reads "forward" in Chromium off macOS.
  const NONE = navigator.platform.startsWith("Mac") ? "none" : "forward";
  // On Linux Control+Right stops at the end of a word, Control+Left at its start.
  expect(await caret("i", 1, "Control+ArrowRight")).toEqual([3, 3, NONE]);
  expect(await caret("i", 3, "Control+ArrowRight")).toEqual([7, 7, NONE]);
  expect(await caret("i", 9, "Control+ArrowLeft")).toEqual([8, 8, NONE]);
  expect(await caret("i", 11, "Control+Shift+ArrowLeft")).toEqual([8, 11, "backward"]);
  expect(await caret("t", 1, "Control+End")).toEqual([8, 8, NONE]);
  expect(await caret("t", 4, "Control+Shift+Home")).toEqual([0, 4, "backward"]);
  // A page is the rows less one: three lines down.
  expect((await caret("p", 0, "PageDown"))[0]).toBe(6);
  expect((await caret("i", 0, "PageDown"))[0]).toBe(0);
});

test("arrows, Control+Arrow and Home move the caret in an editing host", async () => {
  setUp(`<div id=e contenteditable>ab cd ef</div>`);
  const e = $("e");
  e.focus();
  const selection = getSelection()!;
  selection.collapse(e.firstChild, 2);
  await press("ArrowLeft");
  await userEvent.keyboard("x");
  expect(e.textContent).toBe("axb cd ef");
  e.textContent = "ab cd ef";
  selection.collapse(e.firstChild, 1);
  await press("Control+ArrowRight");
  expect(selection.focusOffset).toBe(2);
  selection.collapse(e.firstChild, 7);
  await press("Control+ArrowLeft");
  expect(selection.focusOffset).toBe(6);
  await press("Home");
  expect(selection.focusOffset).toBe(0);
  selection.collapse(e.firstChild, 1);
  await press("Shift+ArrowRight");
  await press("Shift+ArrowRight");
  expect([selection.anchorOffset, selection.focusOffset, selection.toString()]).toEqual([
    1,
    3,
    "b "
  ]);
  // Left collapses a selection to its start.
  await press("ArrowLeft");
  expect([selection.anchorOffset, selection.focusOffset]).toEqual([1, 1]);
});

test("Enter submits from a checkbox, radio or range, not from a color or select", async () => {
  setUp(
    `<form id=f><input type=checkbox id=c><input type=radio id=r><input type=range id=g>` +
      `<input type=color id=k><select id=s><option>a</option></select><button id=go>go</button></form>`
  );
  $("f").addEventListener("submit", (e: Event) => {
    e.preventDefault();
    log.push("submit");
  });
  listen("go", ["click"]);
  for (const id of ["c", "r", "g", "k", "s"]) {
    $(id).focus();
    await press("Enter");
    log.push(`after ${id}`);
  }
  expect(log).toEqual([
    "go:click",
    "submit",
    "after c",
    "go:click",
    "submit",
    "after r",
    "go:click",
    "submit",
    "after g",
    "after k",
    "after s"
  ]);
  expect($("c").checked).toBe(false);
});

test("Space clicks a button or checkbox with a modifier held", async () => {
  setUp(`<button id=b>B</button><input type=checkbox id=c>`);
  listen("b", ["click"]);
  $("b").focus();
  for (const modifier of ["Shift", "Control", "Alt", "Meta"]) await press(`${modifier}+Space`);
  $("c").focus();
  await press("Shift+Space");
  expect([log, $("c").checked]).toEqual([["b:click", "b:click", "b:click", "b:click"], true]);
});

// Chromium 158 (Playwright, a 100px scroller over a 2000px page, after a click in it):
// [40, 0], [127, 0], [900, 0], [900, 40], [0, 40]. Nothing is focused, so the keys scroll
// from the pressed node, and a scroller at its end hands the scroll to the viewport.
test("arrows, PageDown, End and Home scroll the scroller last pressed", async () => {
  setUp(
    `<div id=s style="height:100px;width:200px;overflow:auto"><div id=in style="height:1000px">x</div></div><div style="height:2000px">tall</div>`
  );
  document.documentElement.scrollTop = 0;
  await userEvent.click($("in"), { position: { x: 50, y: 50 } });
  const positions: number[][] = [];
  for (const key of ["ArrowDown", "PageDown", "End", "ArrowDown", "Home"]) {
    await press(key);
    positions.push([$("s").scrollTop, window.scrollY]);
  }
  window.scrollTo(0, 0);
  expect(positions).toEqual([
    [40, 0],
    [127, 0],
    [900, 0],
    [900, 40],
    [0, 40]
  ]);
});

// Chromium 158: [0, 0]. A body with overflow: hidden locks the viewport (its overflow
// goes to the viewport), and keys in an email field stay there.
test("keys don't scroll a locked viewport or out of a text field", async () => {
  setUp(
    `<div id=d style="height:100px">x</div><input id=e type=email value=foo><div style="height:3000px"></div>`
  );
  window.scrollTo(0, 0);
  document.body.style.overflow = "hidden";
  await userEvent.click($("d"), { position: { x: 5, y: 5 } });
  await press("PageDown");
  const locked = window.scrollY;
  document.body.style.overflow = "";
  $("e").focus();
  await press("ArrowDown");
  await press("End");
  const fromField = window.scrollY;
  window.scrollTo(0, 0);
  expect([locked, fromField]).toEqual([0, 0]);
});
