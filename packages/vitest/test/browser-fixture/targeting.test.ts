// Where pointer actions aim, what they scroll and which hit counts, against Playwright in
// Chromium 158. The cases and the Chromium results are the t256 audit's input-layer
// probes (research/audit/2026-12-03-t256/repro/input-layer/ on the research branch:
// probes*.mjs, out*-chromium.json), run there with a body margin of 0; the expectations
// below are written relative to the boxes so they don't depend on it.
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

// Needs a binding built with the `layout` feature; without it boxes have no size.
const hasLayout = () => document.documentElement.getBoundingClientRect().width > 0;
const layoutTest = test.skipIf(!hasLayout());

afterEach(() => scrollTo(0, 0));

let abort = new AbortController();
afterEach(() => {
  abort.abort();
  abort = new AbortController();
});

/** Logs `click@<id>` for each click the document sees, as the probes do. */
function logClicks() {
  const log: string[] = [];
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target as Element;
      log.push(`click@${target.id || target.localName}`);
      // Keep links from navigating.
      if (target.closest("a")) event.preventDefault();
    },
    { capture: true, signal: abort.signal }
  );
  return log;
}

const at = (event: MouseEvent) => ({ x: event.clientX, y: event.clientY });
const inside = (p: { x: number; y: number }, r: DOMRect) =>
  p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;

// I01: Chromium clicks the middle of the first line ("click@t 91,9"); the bounding box's
// middle falls between the lines' ends here, on the div.
layoutTest("a click on a wrapped inline aims at its first line", async () => {
  document.body.innerHTML = `<div style="width:200px;font:16px/20px monospace"><span id=t>aaaa bbbb cccc dddd eeee ffff gg</span></div>`;
  const span = document.getElementById("t")!;
  const lines = span.getClientRects();
  expect(lines.length).toBe(2);
  let point = { x: 0, y: 0 };
  span.addEventListener("click", (event) => (point = at(event)));
  const log = logClicks();
  await page.getByText("aaaa bbbb cccc dddd eeee ffff gg").click({ timeout: 1000 });
  expect(log).toEqual(["click@t"]);
  expect(inside(point, lines[0])).toBe(true);
});

// I01: Chromium "click@t 96,8"; wrapped links are common at Vitest's 414 px viewport.
layoutTest("a link that wraps onto two lines is clicked", async () => {
  document.body.innerHTML = `<p style="width:200px;margin:0"><a id=t href="#x">some long link text that wraps onto two lines</a></p>`;
  const log = logClicks();
  await page.getByRole("link").click({ timeout: 1000 });
  expect(log).toEqual(["click@t"]);
});

// I01: Chromium ["click@l 96,9"] then the label's activation of the checkbox ("click@c").
layoutTest("a label that wraps is clicked and activates its control", async () => {
  document.body.innerHTML = `<div style="width:160px"><label id=t for=c>I accept the terms and conditions</label><input id=c type=checkbox></div>`;
  const log = logClicks();
  await page.getByText("I accept the terms and conditions").click({ timeout: 1000 });
  expect(log).toEqual(["click@t", "click@c"]);
  expect((document.getElementById("c") as HTMLInputElement).checked).toBe(true);
});

// I01: the label has no box of its own, so its first quad is the checkbox's. Chromium:
// ["click@c 10,9"], one click, so an ancestor's click handler runs once.
layoutTest("a label around a checkbox is clicked on the checkbox, once", async () => {
  document.body.innerHTML = `<div id=w><label id=t><input type=checkbox id=c> Accept the terms</label></div>`;
  const log = logClicks();
  await page.getByText("Accept the terms").click({ timeout: 1000 });
  expect(log).toEqual(["click@c"]);
  expect((document.getElementById("c") as HTMLInputElement).checked).toBe(true);
});

// Chromium: ["click@ib 20,20"], the inline-block that starts the link.
layoutTest("a link that starts with an inline-block is clicked on it", async () => {
  document.body.innerHTML = `<a id=t href="#x"><span id=ib style="display:inline-block;width:40px;height:40px"></span> text here</a>`;
  const log = logClicks();
  await page.getByRole("link").click({ timeout: 1000 });
  expect(log).toEqual(["click@ib"]);
});

const scroller = `<div id=sc style="height:100px;overflow:auto">${Array.from(
  { length: 10 },
  (_, i) => `<div id=i${i} style="height:50px">item ${i}</div>`
).join("")}</div><p>after</p>`;

// I02: Chromium [["i8:click"], 375]: the item, hidden in its scroller, is centered there.
layoutTest("a click scrolls a nested scroll container to the element", async () => {
  document.body.innerHTML = scroller;
  const log: string[] = [];
  document.getElementById("i8")!.addEventListener("click", () => log.push("i8:click"));
  await page.getByText("item 8").click({ timeout: 1000 });
  expect(log).toEqual(["i8:click"]);
  expect(document.getElementById("sc")!.scrollTop).toBe(375);
});

// I02: Chromium [["i8:mouseenter"], 375].
layoutTest("a hover scrolls a nested scroll container to the element", async () => {
  document.body.innerHTML = scroller;
  const log: string[] = [];
  document.getElementById("i8")!.addEventListener("mouseenter", () => log.push("i8:mouseenter"));
  await page.getByText("item 8").hover({ timeout: 1000 });
  expect(log).toEqual(["i8:mouseenter"]);
  expect(document.getElementById("sc")!.scrollTop).toBe(375);
});

// I02: Chromium [["click 50,846"], 64] with a 896 px viewport and no body margin: a
// partly visible element comes in at the nearer edge; a hidden one is centered
// ([["click 50,448"], 1602]).
layoutTest("a partly visible element is scrolled to the nearer edge", async () => {
  document.body.innerHTML = `<div style="height:${document.documentElement.clientHeight - 36}px"></div><button id=b style="display:block;height:100px;width:100px">B</button><div style="height:2000px"></div>`;
  const log: string[] = [];
  document.getElementById("b")!.addEventListener("click", () => log.push("click"));
  await page.getByRole("button").click({ timeout: 1000 });
  expect(log).toEqual(["click"]);
  const r = document.getElementById("b")!.getBoundingClientRect();
  expect(r.bottom).toBe(document.documentElement.clientHeight);
});

// I05: Chromium ["cover:click"]: the hit is checked against the enclosing link.
layoutTest("a link's cover receives the click on the link's text", async () => {
  document.body.innerHTML = `<a href="#x" id=a style="position:relative;display:block;width:200px;height:50px"><span id=t>text</span><span id=cover style="position:absolute;inset:0"></span></a>`;
  const log = logClicks();
  await page.getByText("text").click({ timeout: 1000 });
  expect(log).toEqual(["click@cover"]);
});

// I05: Chromium [["b:click"], 875]: the first hit test lands on the header, and
// Playwright's retry scrolls with block "end", which brings the button to the bottom.
layoutTest("a button under a fixed header is scrolled out from under it", async () => {
  document.body.innerHTML = `<div id=h style="position:fixed;top:0;left:0;right:0;height:60px;background:#fff"></div><div style="height:2000px"></div><button id=b>B</button><div style="height:2000px"></div>`;
  const button = document.getElementById("b")!;
  scrollTo(0, button.offsetTop - 20);
  const log: string[] = [];
  button.addEventListener("click", () => log.push("b:click"));
  await page.getByRole("button").click({ timeout: 1000 });
  expect(log).toEqual(["b:click"]);
  expect(button.getBoundingClientRect().bottom).toBe(document.documentElement.clientHeight);
});

// Review t306: a culled inline that starts with a zero-size control or image still has its
// text fragments, and Playwright aims at the first one with an area. Chromium 158:
// ["t 47,16", "c 47,16"] (checked), ["label 47,16", "c 47,16"] (checked), ["a 23,16"].
layoutTest("a label that starts with a zero-size checkbox is clicked on its text", async () => {
  document.body.innerHTML = `<label id=t><input type=checkbox id=c style="width:0;height:0;margin:0;border:0;padding:0"> Accept zero</label>`;
  const log = logClicks();
  await page.getByText("Accept zero").click({ timeout: 1000 });
  expect(log).toEqual(["click@t", "click@c"]);
  expect((document.getElementById("c") as HTMLInputElement).checked).toBe(true);
});

layoutTest("a label that starts with a zero-size radio is clicked on its text", async () => {
  document.body.innerHTML = `<label><input type=radio id=c style="opacity:0;width:0;height:0"> Option A</label>`;
  const log = logClicks();
  await page.getByText("Option A").click({ timeout: 1000 });
  expect(log).toEqual(["click@label", "click@c"]);
  expect((document.getElementById("c") as HTMLInputElement).checked).toBe(true);
});

layoutTest("a link that starts with a zero-size image is clicked on its text", async () => {
  document.body.innerHTML = `<a id=t href="#x"><img style="width:0;height:0">Link</a>`;
  const log = logClicks();
  await page.getByRole("link").click({ timeout: 1000 });
  expect(log).toEqual(["click@t"]);
});
