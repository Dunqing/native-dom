// Drag-to-select: a move with the left button held after a press selects from the press point
// to the mouse. Expected values are headless Chromium 160's on the same markup, driven with the
// same CDP mouse events (t894). The press itself puts the caret at the end of the pressed text
// here, where Chromium puts it at the press point (docs/compatibility.md, known gaps).
import { expect, test } from "vitest";
import { cdp } from "vitest/browser";

const send = (params: Record<string, unknown>) =>
  (cdp() as any).send("Input.dispatchMouseEvent", params);

const name = (node: Node | null) =>
  !node
    ? null
    : node.nodeType === 3
      ? `${(node.parentNode as Element).id}#text`
      : (node as Element).id || (node as Element).localName;

const describeSelection = () => {
  const selection = getSelection()!;
  return `${name(selection.anchorNode)} ${selection.anchorOffset} ${name(selection.focusNode)} ${selection.focusOffset}`;
};

/** Presses 2 px into #a, moves to the middle of #b, releases, then moves back unpressed. */
async function dragSelect(markup: string, button = "left", to?: { x: number; y: number }) {
  document.body.innerHTML = markup;
  // With no selection, a right press puts the caret at the press point in Chromium and keeps
  // the selection here, so a right drag starts from a caret there.
  if (button === "right") getSelection()!.collapse(document.getElementById("a")!.firstChild, 0);
  else getSelection()!.removeAllRanges();
  const a = document.getElementById("a")!.getBoundingClientRect();
  const b = document.getElementById("b")!.getBoundingClientRect();
  const press = { x: a.left + 2, y: a.top + a.height / 2 };
  const end = to ?? { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  const buttons = button === "left" ? 1 : 2;
  await send({ type: "mouseMoved", ...press });
  await send({ type: "mousePressed", button, buttons, clickCount: 1, ...press });
  await send({ type: "mouseMoved", button, buttons, ...end });
  const moved = describeSelection();
  await send({ type: "mouseReleased", button, buttons: 0, clickCount: 1, ...end });
  const released = describeSelection();
  await send({ type: "mouseMoved", ...press });
  return [moved, released, describeSelection()];
}

const paragraphs = `<p id=a style="margin:0;font:16px Arial">Wide first para</p>
  <p id=b style="margin:0;font:16px Arial">second para text</p>`;

test("a held left-button move selects from the press point, also with mousemove cancelled", async () => {
  const selected = "a#text 0 b#text 16";
  expect(await dragSelect(paragraphs)).toEqual([selected, selected, selected]);
  const cancel = (event: Event) => event.preventDefault();
  document.addEventListener("mousemove", cancel);
  try {
    expect(await dragSelect(paragraphs)).toEqual([selected, selected, selected]);
  } finally {
    document.removeEventListener("mousemove", cancel);
  }
});

test("a drag in an editor selects across its paragraphs and stays in its editing host", async () => {
  const editable = `<div contenteditable style="font:16px Arial"><p id=a>barbarbarbarbarbarba</p>
    <p id=b>bazbazbazbazbazbazba</p></div>`;
  expect((await dragSelect(editable))[1]).toBe("a#text 0 b#text 20");
  const outside = `<div style="font:16px Arial"><div contenteditable id=ed><p id=a>Wide text</p></div>
    <p id=b>outside text</p></div>`;
  expect((await dragSelect(outside))[1]).toBe("a#text 0 a#text 9");
  // Over the blank page below the editor.
  expect((await dragSelect(outside, "left", { x: 100, y: 600 }))[1]).toBe("a#text 0 a#text 9");
});

test("a drag from outside an editor into it ends at the editor's near edge", async () => {
  const font = `style="margin:0;font:16px Arial"`;
  const before = `<p id=a ${font}>Wide first para</p><div contenteditable id=ed ${font}><p id=b
    ${font}>second para text</p></div>`;
  expect((await dragSelect(before))[1]).toBe("a#text 0 ed 0");
  // Chromium 159 anchors this one at (a, 0), the same point.
  const after = `<div contenteditable id=ed ${font}><p id=b ${font}>second para text</p></div><p
    id=a ${font}>Wide first para</p>`;
  expect((await dragSelect(after))[1]).toBe("a#text 0 ed 1");
});

test("a press on editable text selects, also inside a draggable element", async () => {
  const inDraggable = `<div draggable=true style="font:16px Arial"><div contenteditable>
    <p id=a>Wide first para</p><p id=b>second para text</p></div></div>`;
  expect((await dragSelect(inDraggable))[1]).toBe("a#text 0 b#text 16");
  const draggableSpan = `<div contenteditable style="font:16px Arial"><p><span id=a draggable=true>Wide
    first para</span></p><p id=b>second para text</p></div>`;
  expect((await dragSelect(draggableSpan))[1]).toBe("a#text 0 b#text 16");
});

test("no drag selection after a cancelled selectstart, under user-select: none or with the right button", async () => {
  const cancel = (event: Event) => event.preventDefault();
  document.addEventListener("selectstart", cancel);
  try {
    expect((await dragSelect(paragraphs))[1]).toBe("null 0 null 0");
  } finally {
    document.removeEventListener("selectstart", cancel);
  }
  const none = `<div style="user-select:none;font:16px Arial"><p id=a>Wide first para</p>
    <p id=b>second para text</p></div>`;
  expect((await dragSelect(none))[1]).toBe("null 0 null 0");
  expect((await dragSelect(paragraphs, "right"))[1]).toBe("a#text 0 a#text 0");
});

test("a drag in an editor in a shadow tree selects in it and stays in its editing host", async () => {
  document.body.innerHTML = `<div id=host style="font:16px Arial"></div>
    <p id=after style="margin:0;font:16px Arial">after text</p>`;
  const root = document.getElementById("host")!.attachShadow({ mode: "open" });
  root.innerHTML = `<div contenteditable style="font:16px Arial"><p id=a style="margin:0">Wide
    first para</p><p id=b style="margin:0">second para text</p></div>`;
  const a = root.getElementById("a")!.getBoundingClientRect();
  const b = root.getElementById("b")!.getBoundingClientRect();
  const after = document.getElementById("after")!.getBoundingClientRect();
  const press = { x: a.left + 2, y: a.top + a.height / 2 };
  const composed = () => {
    const range = getSelection()!.getComposedRanges({ shadowRoots: [root] })[0];
    return `${name(range.startContainer)} ${range.startOffset} ${name(range.endContainer)} ${range.endOffset}`;
  };
  const results = [];
  for (const end of [
    { x: b.left + b.width / 2, y: b.top + b.height / 2 },
    { x: after.left + 20, y: after.top + after.height / 2 }
  ]) {
    getSelection()!.removeAllRanges();
    await send({ type: "mouseMoved", ...press });
    await send({ type: "mousePressed", button: "left", buttons: 1, clickCount: 1, ...press });
    await send({ type: "mouseMoved", button: "left", buttons: 1, ...end });
    await send({ type: "mouseReleased", button: "left", buttons: 0, clickCount: 1, ...end });
    results.push(composed());
  }
  expect(results).toEqual(["a#text 0 b#text 16", "a#text 0 b#text 16"]);
});

test("a drag from a shadow tree's editor to the right of its host ends at the editor's end", async () => {
  document.body.innerHTML = `<div id=wrap style="font:16px Arial"><div id=host
    style="display:inline-block;width:200px;vertical-align:top"></div></div>`;
  const host = document.getElementById("host")!;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<div contenteditable style="font:16px Arial"><p id=a style="margin:0">Wide
    first para</p><p id=b style="margin:0">second para text</p></div>`;
  const a = root.getElementById("a")!.getBoundingClientRect();
  const h = host.getBoundingClientRect();
  const press = { x: a.left + 2, y: a.top + a.height / 2 };
  const end = { x: h.right + 100, y: h.top + h.height / 2 };
  getSelection()!.removeAllRanges();
  await send({ type: "mouseMoved", ...press });
  await send({ type: "mousePressed", button: "left", buttons: 1, clickCount: 1, ...press });
  await send({ type: "mouseMoved", button: "left", buttons: 1, ...end });
  await send({ type: "mouseReleased", button: "left", buttons: 0, clickCount: 1, ...end });
  const range = getSelection()!.getComposedRanges({ shadowRoots: [root] })[0];
  expect(
    `${name(range.startContainer)} ${range.startOffset} ${name(range.endContainer)} ${range.endOffset}`
  ).toBe("a#text 0 b#text 16");
});

test("a drag into an editor after a handler shortened the pressed text doesn't throw", async () => {
  const font = `style="margin:0;font:16px Arial"`;
  document.body.innerHTML = `<p id=a ${font}>Wide first para</p><div contenteditable id=ed
    ${font}><p id=b ${font}>second para text</p></div>`;
  getSelection()!.removeAllRanges();
  const text = document.getElementById("a")!.firstChild as Text;
  const range = document.createRange();
  range.selectNodeContents(text);
  const a = range.getBoundingClientRect();
  const b = document.getElementById("b")!.getBoundingClientRect();
  const press = { x: a.right - 2, y: a.top + a.height / 2 };
  const end = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  await send({ type: "mouseMoved", ...press });
  await send({ type: "mousePressed", button: "left", buttons: 1, clickCount: 1, ...press });
  const shorten = () => {
    text.data = "W";
  };
  document.addEventListener("mousemove", shorten);
  try {
    await send({ type: "mouseMoved", button: "left", buttons: 1, ...end });
  } finally {
    document.removeEventListener("mousemove", shorten);
    await send({ type: "mouseReleased", button: "left", buttons: 0, clickCount: 1, ...end });
  }
  // Chromium 159 drops the drag here and collapses the selection at the mouse (b#text 16).
  expect(getSelection()!.focusNode).not.toBeNull();
});
