// The mouse rests where the last move left it, across tests, and Chromium hit-tests it again
// when what is under it changes (its fake mouse move). Each case's events were recorded in
// Chromium 158 with Playwright's page.mouse on the same markup, with a requestAnimationFrame
// loop to place them among frames.
import { expect, test } from "vitest";
import { cdp } from "vitest/browser";

const $ = (id: string): any => document.getElementById(id);
const name = (target: EventTarget | null) =>
  target === document ? "document" : (target as Element | null)?.id || (target as any)?.localName;
const box = "position:absolute;left:0;top:0;width:100px;height:100px";

const types = [
  "pointerover",
  "pointerenter",
  "pointerout",
  "pointerleave",
  "pointermove",
  "mouseover",
  "mouseenter",
  "mouseout",
  "mouseleave",
  "mousemove",
  "scroll"
];

/** Mouse and scroll events anywhere in the document, as `type target relatedTarget`. */
function record() {
  const log: string[] = [];
  const signal = AbortSignal.timeout(5000);
  for (const type of types) {
    document.addEventListener(
      type,
      (event: any) =>
        log.push(
          type === "scroll"
            ? `scroll ${name(event.target)}`
            : `${type} ${name(event.target)} ${name(event.relatedTarget)}`
        ),
      { capture: true, signal }
    );
  }
  return log;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
// Logs each of `count` frames' callbacks, then waits a few more frames.
async function frames(log: string[], count = 2) {
  for (let i = 1; i <= count; i++) {
    await frame();
    log.push(`frame ${i}`);
  }
  for (let i = 0; i < 3; i++) await frame();
}

const moveTo = (x: number, y: number) =>
  (cdp() as any).send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });

test("a replaced hovered element hands the hover to what is under the mouse, before the next frame's callbacks", async () => {
  document.body.innerHTML = `<div id=a style="${box}"></div>`;
  await moveTo(50, 50);
  const log = record();
  const c = document.createElement("div");
  c.id = "c";
  c.style.cssText = box;
  $("a").replaceWith(c);
  await frames(log);
  expect(log).toEqual([
    "pointerover c body",
    "pointerenter c body",
    "mouseover c body",
    "mouseenter c body",
    "frame 1",
    "frame 2"
  ]);
  expect(c.matches(":hover")).toBe(true);
});

test("the mouse stays over the element the last test left it on", async () => {
  expect($("c").matches(":hover")).toBe(true);
  const log = record();
  document.body.innerHTML = `<div id=d style="${box}"></div>`;
  await frames(log, 1);
  expect(log).toEqual([
    "pointerover d body",
    "pointerenter d body",
    "mouseover d body",
    "mouseenter d body",
    "frame 1"
  ]);
});

test("a layout change moves the hover at the start of the frame after it", async () => {
  document.body.innerHTML = `<div id=a style="${box}"></div>`;
  await moveTo(50, 50);
  const log = record();
  $("a").style.width = "10px";
  await frames(log);
  expect(log).toEqual([
    "frame 1",
    "pointerout a body",
    "pointerleave a body",
    "pointerover body a",
    "mouseout a body",
    "mouseleave a body",
    "mouseover body a",
    "frame 2"
  ]);
  expect($("a").matches(":hover")).toBe(false);
});

test("a transform counts as a layout change", async () => {
  document.body.innerHTML = `<div id=a style="${box}"></div>`;
  await moveTo(50, 50);
  const log = record();
  $("a").style.transform = "translateX(200px)";
  await frames(log);
  expect(log).toEqual([
    "frame 1",
    "pointerout a body",
    "pointerleave a body",
    "pointerover body a",
    "mouseout a body",
    "mouseleave a body",
    "mouseover body a",
    "frame 2"
  ]);
});

test("a CSS animation that moves a box from under the mouse moves the hover", async () => {
  document.body.innerHTML = `<style>@keyframes go { to { left: 300px } }
    .go { animation: go 200ms linear forwards }</style><div id=a style="${box}"></div>`;
  await moveTo(50, 50);
  const log = record();
  $("a").classList.add("go");
  await $("a").getAnimations()[0].finished;
  await frames([], 1);
  expect(log).toEqual([
    "pointerout a body",
    "pointerleave a body",
    "pointerover body a",
    "mouseout a body",
    "mouseleave a body",
    "mouseover body a"
  ]);
});

test("pointer-events, visibility and color changes keep the hover", async () => {
  document.body.innerHTML = `<div id=a style="${box}"></div>`;
  await moveTo(50, 50);
  const log = record();
  $("a").style.pointerEvents = "none";
  await frames(log);
  $("a").style.pointerEvents = "";
  $("a").style.visibility = "hidden";
  await frames(log);
  $("a").style.visibility = "";
  $("a").style.background = "blue";
  await frames(log);
  expect(log).toEqual(["frame 1", "frame 2", "frame 1", "frame 2", "frame 1", "frame 2"]);
  expect($("a").matches(":hover")).toBe(true);
});

test("once the hovered element is removed, its parent under the mouse gets over events from itself", async () => {
  document.body.innerHTML = `<div id=a style="${box}"></div>`;
  await moveTo(50, 50);
  const log = record();
  $("a").remove();
  await frames(log, 1);
  expect(log).toEqual(["pointerover body body", "mouseover body body", "frame 1"]);
  expect(document.body.matches(":hover")).toBe(true);
});

test("a scroll moves the hover in the next frame, before its scroll event", async () => {
  document.body.innerHTML = `<div id=a style="height:100px"></div><div id=b style="height:2000px"></div>`;
  await moveTo(50, 50);
  const log = record();
  window.scrollTo(0, 100);
  await frames(log, 1);
  window.scrollTo(0, 0);
  expect(log).toEqual([
    "pointerout a b",
    "pointerleave a b",
    "pointerover b a",
    "pointerenter b a",
    "mouseout a b",
    "mouseleave a b",
    "mouseover b a",
    "mouseenter b a",
    "scroll document",
    "frame 1"
  ]);
});

test("the boundary events carry the held buttons", async () => {
  document.body.innerHTML = `<div id=a style="${box}"></div>`;
  await moveTo(50, 50);
  await (cdp() as any).send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: 50,
    y: 50,
    button: "left",
    clickCount: 1
  });
  const seen: string[] = [];
  document.addEventListener(
    "pointerover",
    (event) => seen.push(`${name(event.target)} ${event.buttons} ${event.pressure}`),
    { capture: true, signal: AbortSignal.timeout(5000) }
  );
  const c = document.createElement("div");
  c.id = "c";
  c.style.cssText = box;
  $("a").replaceWith(c);
  await frames([], 1);
  await (cdp() as any).send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: 50,
    y: 50,
    button: "left",
    clickCount: 1
  });
  expect(seen).toEqual(["c 1 0.5"]);
});
