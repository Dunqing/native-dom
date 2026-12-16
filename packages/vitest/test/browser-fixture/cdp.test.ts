// cdp() and userEvent.dragAndDrop, checked against headless Chromium 158 (Playwright's
// CDP session and page.dragAndDrop on the same markup).
import { expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

const markup = `<style>#a,#b,#c{position:absolute;top:50px;width:100px;height:100px}
#a{left:50px} #b{left:200px} #c{left:50px;top:200px;touch-action:none}</style>
<div id=a></div><div id=b></div><div id=c></div>`;

const types =
  "pointerover pointerenter pointerdown pointermove pointerup pointercancel pointerout pointerleave gotpointercapture lostpointercapture touchstart touchmove touchend touchcancel mouseover mouseenter mousedown mousemove mouseup mouseout mouseleave click dragstart drag dragenter dragover dragleave drop dragend".split(
    " "
  );

/** Events at #a, #b and #c, as `type@id`, with the details named in `detail`. */
function record(detail?: (event: any) => string) {
  const log: string[] = [];
  for (const type of types) {
    document.addEventListener(
      type,
      (event: any) => {
        const id = event.target?.id;
        if (!id) return;
        log.push(`${type}@${id}${detail ? ` ${detail(event)}` : ""}`);
      },
      true
    );
  }
  return log;
}

const send = (method: string, params?: unknown) => (cdp() as any).send(method, params);
const touch = (type: string, touchPoints: { x: number; y: number }[]) =>
  send("Input.dispatchTouchEvent", { type, touchPoints });

test("a touch tap sends pointer, touch, then the tap's mouse events and click", async () => {
  // The mouse rests where the worker's previous file left it. Resting over #a, it gets
  // boundary events at the next frame, before or after the touchstart, and the tap then sends
  // no mouseover, in Chromium 158 too. So the mouse starts off the markup.
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  document.body.innerHTML = markup;
  const log = record((e) =>
    e.type.startsWith("touch")
      ? `${e.changedTouches[0].identifier} ${e.changedTouches[0].clientX},${e.changedTouches[0].clientY} ${e.touches.length} ${e.cancelable}`
      : e.pointerType
        ? `${e.pointerType} ${e.isPrimary} ${e.button}/${e.buttons} ${e.width} ${e.pressure} ${e.isTrusted}`
        : `${e.button}/${e.buttons} ${e.detail} ${e.isTrusted}`
  );
  await touch("touchStart", [{ x: 100, y: 100 }]);
  await touch("touchEnd", []);
  expect(log).toEqual([
    "pointerover@a touch true 0/1 2 1 true",
    "pointerenter@a touch true 0/1 2 1 true",
    "pointerdown@a touch true 0/1 2 1 true",
    "touchstart@a 0 100,100 1 true",
    "gotpointercapture@a touch true 0/0 1 0 true",
    "pointerup@a touch true 0/0 1 0 true",
    "lostpointercapture@a touch true 0/0 1 0 true",
    "pointerout@a touch true 0/0 1 0 true",
    "pointerleave@a touch true 0/0 1 0 true",
    "touchend@a 0 100,100 0 true",
    "mouseover@a 0/0 0 true",
    "mouseenter@a 0/0 0 true",
    "mousemove@a 0/0 0 true",
    "mousedown@a 0/1 1 true",
    "mouseup@a 0/0 1 true",
    "click@a touch false 0/0 1 0 true"
  ]);
});

test("a touch drag the browser pans cancels the pointer after the first touchmove", async () => {
  document.body.innerHTML = markup;
  const log = record((e) =>
    e.type.startsWith("touch") ? `${e.changedTouches[0].clientX} ${e.cancelable}` : `${e.clientX}`
  );
  await touch("touchStart", [{ x: 100, y: 100 }]);
  // Within the touch slop: a pointermove, but no touchmove.
  await touch("touchMove", [{ x: 105, y: 100 }]);
  await touch("touchMove", [{ x: 150, y: 100 }]);
  await touch("touchMove", [{ x: 250, y: 100 }]);
  await touch("touchEnd", [{ x: 250, y: 100 }]);
  expect(log.filter((entry) => !/enter|over/.test(entry))).toEqual([
    "pointerdown@a 100",
    "touchstart@a 100 true",
    "gotpointercapture@a 105",
    "pointermove@a 105",
    "pointermove@a 150",
    "touchmove@a 150 true",
    "pointercancel@a 0",
    "lostpointercapture@a 0",
    "pointerout@a 0",
    "pointerleave@a 0",
    "touchmove@a 250 false",
    "touchend@a 250 false"
  ]);
});

test("touch-action: none keeps the pointer; a cancelled touchstart stops the tap", async () => {
  document.body.innerHTML = markup;
  const log = record((e) => (e.type.startsWith("touch") ? `${e.cancelable}` : ""));
  await touch("touchStart", [{ x: 100, y: 250 }]);
  await touch("touchMove", [{ x: 250, y: 100 }]);
  await touch("touchEnd", [{ x: 250, y: 100 }]);
  expect(log.filter((entry) => !/enter|over|capture|out|leave/.test(entry))).toEqual([
    "pointerdown@c ",
    "touchstart@c true",
    "pointermove@c ",
    "touchmove@c true",
    "pointerup@c ",
    "touchend@c false"
  ]);

  log.length = 0;
  document.querySelector("#a")!.addEventListener("touchstart", (e) => e.preventDefault());
  await touch("touchStart", [{ x: 100, y: 100 }]);
  await touch("touchEnd", []);
  expect(log.filter((entry) => /^(touch|mouse|click)/.test(entry))).toEqual([
    "touchstart@a true",
    "touchend@a true"
  ]);
});

// Chromium 158 (Playwright's tap) keeps the selection a control's focus handler sets, and
// otherwise puts the caret at the tap: the end of the value here. Each case taps a control
// that was never focused. Had it focus when the button took it, Chromium would restore its
// selection and the tap would keep it (docs/design/editing.md).
test("a tap keeps the selection the control's focus handlers set", async () => {
  const results: unknown[] = [];
  for (const select of [true, false]) {
    document.body.innerHTML = `<button id=b>B</button>
    <input id=i value="hello world" style="position:absolute;left:50px;top:50px;width:200px">`;
    const input = document.getElementById("i") as HTMLInputElement;
    input.onfocus = select ? () => input.select() : null;
    input.setSelectionRange(0, 11);
    document.getElementById("b")!.focus();
    getSelection()!.selectAllChildren(document.getElementById("b")!);
    await touch("touchStart", [{ x: 150, y: 60 }]);
    await touch("touchEnd", []);
    const { anchorNode, anchorOffset, type } = getSelection()!;
    results.push([document.activeElement!.id, input.selectionStart, input.selectionEnd]);
    // The page's selection moves to the input, also when the input keeps its own.
    results.push([anchorNode!.nodeName, anchorOffset, type, getSelection()!.toString()]);
  }
  expect(results).toEqual([
    ["i", 0, 11],
    ["BODY", 2, "Range", "hello world"],
    ["i", 11, 11],
    ["BODY", 2, "Caret", ""]
  ]);
});

// Chromium 158: a tap into a focused text control keeps a selection it lands in (the end of
// the value here), as a right press does, and otherwise puts the caret at the tap. Taps a
// second apart, so Chromium doesn't take two for a double tap.
test("a tap into a focused control keeps a selection it lands in", async () => {
  const results: unknown[] = [];
  for (const [start, end] of [
    [6, 11],
    [0, 5]
  ]) {
    document.body.innerHTML = `<input id=i value="hello world"
      style="position:absolute;left:50px;top:50px;width:200px">`;
    const input = document.getElementById("i") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(start!, end!);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await touch("touchStart", [{ x: 150, y: 60 }]);
    await touch("touchEnd", []);
    results.push([input.selectionStart, input.selectionEnd, getSelection()!.toString()]);
  }
  expect(results).toEqual([
    [6, 11, "world"],
    [11, 11, ""]
  ]);
});

test("CDP mouse input is trusted and clicks the common ancestor", async () => {
  document.body.innerHTML = markup;
  const log = record((e) => `${e.button}/${e.buttons} ${e.detail} ${e.isTrusted}`);
  const clicks: string[] = [];
  document.addEventListener("click", (e) => clicks.push((e.target as Element).localName));
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 100, y: 100 });
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: 100,
    y: 100,
    button: "left",
    buttons: 1,
    clickCount: 1
  });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 250, y: 100, buttons: 1 });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: 250,
    y: 100,
    button: "left",
    clickCount: 1
  });
  expect(log.filter((entry) => /down|up/.test(entry))).toEqual([
    "pointerdown@a 0/1 0 true",
    "mousedown@a 0/1 1 true",
    "pointerup@b 0/0 0 true",
    "mouseup@b 0/0 1 true"
  ]);
  expect(clicks).toEqual(["body"]);
  // Without a button, a press presses nothing.
  log.length = 0;
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 250, y: 100 });
  expect(log).toEqual([]);
});

test("HeapProfiler.collectGarbage collects, and other methods throw", async () => {
  let ref: WeakRef<object> | undefined;
  (() => {
    ref = new WeakRef({ big: Array.from({ length: 1000 }, () => 0) });
  })();
  await new Promise((done) => setTimeout(done, 0));
  await expect(send("HeapProfiler.collectGarbage")).resolves.toEqual({});
  expect(ref!.deref()).toBeUndefined();
  // A removed element goes in the same call, as in Chromium 158.
  let removed: WeakRef<Element> | undefined;
  (() => {
    const element = document.createElement("div");
    document.body.append(element);
    element.remove();
    removed = new WeakRef(element);
  })();
  await new Promise((done) => setTimeout(done, 0));
  await send("HeapProfiler.collectGarbage");
  expect(removed!.deref()).toBeUndefined();
  await expect(send("Page.navigate", { url: "about:blank" })).rejects.toThrow(
    /cdp\(\)\.send\("Page\.navigate"\).*needs a real browser/
  );
  await expect(send("Input.dispatchTouchEvent", { type: "nope", touchPoints: [] })).rejects.toThrow(
    "Unexpected event type 'nope'"
  );
  // Events: accepted, never emitted.
  const session = cdp() as any;
  const listener = () => {};
  expect(session.on("Page.loadEventFired", listener)).toBe(session);
  expect(session.off("Page.loadEventFired", listener)).toBe(session);
});

test("dragAndDrop presses on the source and releases on the target", async () => {
  document.body.innerHTML = markup;
  const log = record();
  await userEvent.dragAndDrop(
    page.elementLocator(document.querySelector("#a")!),
    page.elementLocator(document.querySelector("#b")!)
  );
  expect(log.filter((entry) => !/enter|leave|over|out/.test(entry))).toEqual([
    "pointermove@a",
    "mousemove@a",
    "pointerdown@a",
    "mousedown@a",
    "pointermove@b",
    "mousemove@b",
    "pointerup@b",
    "mouseup@b"
  ]);
});

test("dragAndDrop runs HTML drag and drop from a draggable source", async () => {
  document.body.innerHTML = markup;
  const a = document.querySelector<HTMLElement>("#a")!;
  const b = document.querySelector<HTMLElement>("#b")!;
  a.setAttribute("draggable", "true");
  a.addEventListener("dragstart", (e) => e.dataTransfer!.setData("text/plain", "hi"));
  let dropped = "";
  b.addEventListener("dragover", (e) => e.preventDefault());
  b.addEventListener("drop", (e) => (dropped = e.dataTransfer!.getData("text/plain")));
  const log = record((e) => `${e.clientX} ${e.dataTransfer?.dropEffect ?? ""}`);
  await userEvent.dragAndDrop(a, b);
  expect(
    log.filter((entry) => !/^(pointer|mouse)(enter|leave|over|out|move)@/.test(entry))
  ).toEqual([
    "pointerdown@a 100 ",
    "mousedown@a 100 ",
    "dragstart@a 100 none",
    "pointercancel@b 0 ",
    "drag@a 250 none",
    "dragenter@b 250 copy",
    "dragover@b 250 copy",
    "drop@b 250 copy",
    "dragend@a 250 copy"
  ]);
  expect(dropped).toBe("hi");
});
