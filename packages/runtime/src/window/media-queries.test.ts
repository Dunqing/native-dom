import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vite-plus/test";
import {
  CSSMediaRule,
  type CSSStyleRule,
  type CSSStyleSheet,
  type MediaQueryList,
  type MediaQueryListEvent,
  Window
} from "../index.js";
import { EMULATE_DEVICE_SYMBOL, HAPPY_DOM_API } from "../internal-symbols.js";
import { resetWindow } from "../window-reset.js";
import { EventTarget, eventListenersFor } from "../events/event.js";
import { typeTableGet } from "../type-table.js";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;
setFlagsFromString("--no-expose-gc");

it("supports media queries and owned timers", async () => {
  const window = new Window();
  const mediaQuery = window.matchMedia("(min-width: 1px)");
  const narrowQuery = window.matchMedia("(max-width: 1px)");
  const landscapeQuery = window.matchMedia("(orientation: landscape)");
  const printQuery = window.matchMedia("print and (min-width: 1px)");
  const changes: string[] = [];
  let fired = false;

  mediaQuery.addListener((event) => changes.push(event.type));
  mediaQuery.dispatchEvent(new window.MediaQueryListEvent("change", { media: mediaQuery.media }));
  window.setTimeout(() => {
    fired = true;
  }, 0);
  window.close();
  await new Promise((resolve) => globalThis.setTimeout(resolve, 5));

  expect(mediaQuery.matches).toBe(true);
  expect(narrowQuery.matches).toBe(false);
  expect(landscapeQuery.matches).toBe(true);
  expect(printQuery.matches).toBe(false);
  expect(changes).toEqual(["change"]);
  expect(fired).toBe(false);
});

it("applies sheet media from the window's own state, not a stubbed matchMedia", () => {
  const window = new Window({ width: 1024, height: 768 });
  const { document } = window;
  document.body.innerHTML =
    '<style media="(min-width: 1025px)">p { color: red }</style>' +
    '<style media="(max-width: 1024px)">p { background-color: green }</style><p>x</p>';
  const adopted = new window.CSSStyleSheet({ media: "(min-width: 2000px)" });
  adopted.replaceSync("p { outline-color: red }");
  document.adoptedStyleSheets = [adopted];
  const paragraph = document.querySelector("p")!;
  const read = () => {
    const style = window.getComputedStyle(paragraph);
    return [style.color, style.backgroundColor, style.outlineColor];
  };
  const expected = read();
  expect(expected[1]).toBe("rgb(0, 128, 0)");
  expect(expected[0]).not.toBe("rgb(255, 0, 0)");
  expect(expected[2]).not.toBe("rgb(255, 0, 0)");

  for (const matches of [true, false]) {
    const stub = vi.fn((media: string) => ({ media, matches }));
    window.matchMedia = stub as unknown as typeof window.matchMedia;
    // Invalidate the pushed sheets so the media lists are evaluated again.
    document.head.append(document.createElement("style"));
    expect(read()).toEqual(expected);
    expect(stub).not.toHaveBeenCalled();
  }
  // The Vitest environments make defaultView the global object, where tests stub
  // matchMedia (vi.stubGlobal): that doesn't change the sheets either.
  const stub = vi.fn((media: string) => ({ media, matches: true }));
  const vitestGlobal = { matchMedia: stub };
  Object.defineProperty(document, "defaultView", { configurable: true, get: () => vitestGlobal });
  document.head.append(document.createElement("style"));
  expect(read()).toEqual(expected);
  expect(stub).not.toHaveBeenCalled();
  Object.defineProperty(document, "defaultView", { value: window });
});

it("updates media query lists on Happy DOM viewport changes", () => {
  const window = new Window({ width: 1024, height: 768 });
  const query = window.matchMedia("(min-width: 1025px)");
  const printWindow = new Window({
    settings: { device: { mediaType: "print", prefersColorScheme: "dark" } }
  });
  let changed: MediaQueryListEvent | null = null;

  query.addEventListener("change", (event) => {
    changed = event as MediaQueryListEvent;
  });
  window[HAPPY_DOM_API].setInnerWidth(1025);
  const changedEvent = changed as MediaQueryListEvent | null;

  expect(query.media).toBe("(min-width: 1025px)");
  expect(query.matches).toBe(true);
  expect(changedEvent?.matches).toBe(true);
  expect(printWindow.matchMedia("print and (prefers-color-scheme: dark)").matches).toBe(true);
});

it("applies prefers-reduced-motion stylesheet rules from the device setting", () => {
  const css =
    "div { transition-duration: 1s } " +
    "@media (prefers-reduced-motion: reduce) { div { transition-duration: 0s } } " +
    "@media (prefers-reduced-motion: no-preference) { div { color: rgb(1, 2, 3) } }";
  const styled = (window: Window) => {
    const style = window.document.createElement("style");
    style.textContent = css;
    window.document.head.append(style);
    const div = window.document.createElement("div");
    window.document.body.append(div);
    return { style, computed: window.getComputedStyle(div) };
  };
  const reduced = styled(new Window({ settings: { device: { prefersReducedMotion: "reduce" } } }));
  const plain = styled(new Window());

  expect(reduced.computed.transitionDuration).toBe("0s");
  expect(reduced.computed.color).toBe("rgb(0, 0, 0)");
  expect(plain.computed.transitionDuration).toBe("1s");
  expect(plain.computed.color).toBe("rgb(1, 2, 3)");
  const { sheet } = reduced.style as unknown as { sheet: { cssRules: CSSMediaRule[] } };
  expect(sheet.cssRules[1].media.mediaText).toBe("(prefers-reduced-motion: reduce)");
});

it("applies a prefers-reduced-motion setting changed after the sheets were read", () => {
  // As Vuetify's browser tests do: the setting changes after the app's styles loaded.
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style");
  style.textContent =
    "div { transition-duration: 1s } " +
    "@media (prefers-reduced-motion: reduce) { div { transition-duration: 0s } }";
  document.head.append(style);
  const read = () => {
    const div = document.createElement("div");
    document.body.append(div);
    return window.getComputedStyle(div).transitionDuration;
  };
  expect(read()).toBe("1s");
  const settings = window[HAPPY_DOM_API].settings as { device: Record<string, unknown> };
  settings.device = { ...settings.device, prefersReducedMotion: "reduce" };
  expect(read()).toBe("0s");
  settings.device = { ...settings.device, prefersReducedMotion: "no-preference" };
  expect(read()).toBe("1s");
  const { sheet } = style as unknown as { sheet: { cssRules: CSSMediaRule[] } };
  expect(sheet.cssRules[1].media.mediaText).toBe("(prefers-reduced-motion: reduce)");
});

it("keeps held rule objects in their sheet when the device settings change", () => {
  // As JSS and MUI v4 makeStyles do: they hold a rule and edit its style later. The
  // element's style was read before the change, so its cached style must not answer.
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style");
  style.textContent =
    "div { margin-left: 1px } " + "@media (prefers-reduced-motion: reduce) { div { color: red } }";
  document.head.append(style);
  const div = document.createElement("div");
  document.body.append(div);
  const { sheet } = style as unknown as {
    sheet: CSSStyleSheet & { cssRules: (CSSStyleRule & CSSMediaRule)[] };
  };
  const rule = sheet.cssRules[0];
  const media = sheet.cssRules[1];
  rule.style.setProperty("margin-left", "3px");
  expect(window.getComputedStyle(div).getPropertyValue("margin-left")).toBe("3px");
  const settings = window[HAPPY_DOM_API].settings as { device: Record<string, unknown> };
  settings.device = { ...settings.device, prefersReducedMotion: "reduce" };
  expect(window.getComputedStyle(div).color).toBe("rgb(255, 0, 0)");
  expect(window.getComputedStyle(div).getPropertyValue("margin-left")).toBe("3px");
  expect(sheet.cssRules[0]).toBe(rule);
  expect(sheet.cssRules[1]).toBe(media);
  expect(rule.parentStyleSheet).toBe(sheet);
  expect(media.cssRules[0].parentStyleSheet).toBe(sheet);
  expect(media.media.mediaText).toBe("(prefers-reduced-motion: reduce)");
  rule.style.setProperty("margin-left", "5px");
  expect(window.getComputedStyle(div).getPropertyValue("margin-left")).toBe("5px");
  (media.cssRules[0] as CSSStyleRule).style.setProperty("color", "blue");
  expect(window.getComputedStyle(div).color).toBe("rgb(0, 0, 255)");
  settings.device = { ...settings.device, prefersReducedMotion: "no-preference" };
  expect(window.getComputedStyle(div).color).toBe("rgb(0, 0, 0)");
  expect(sheet.cssRules[1]).toBe(media);
});

it("evaluates nested and imported media again when the device settings change", () => {
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style");
  style.textContent =
    '@import "data:text/css,@media (prefers-color-scheme: dark) { p { color: green } }"; ' +
    '@import "data:text/css,span{color:blue}" (prefers-color-scheme: dark); ' +
    "@supports (display: grid) { @media (prefers-color-scheme: dark) { div { color: red } } } " +
    "b { @media (prefers-color-scheme: dark) { color: red } }";
  document.head.append(style);
  const read = (tag: string) => {
    const element = document.createElement(tag);
    document.body.append(element);
    return window.getComputedStyle(element).color;
  };
  expect([read("p"), read("span"), read("div"), read("b")]).toEqual(Array(4).fill("rgb(0, 0, 0)"));
  const settings = window[HAPPY_DOM_API].settings as { device: Record<string, unknown> };
  settings.device = { ...settings.device, prefersColorScheme: "dark" };
  expect([read("p"), read("span"), read("div"), read("b")]).toEqual([
    "rgb(0, 128, 0)",
    "rgb(0, 0, 255)",
    "rgb(255, 0, 0)",
    "rgb(255, 0, 0)"
  ]);
});

it("reports media query changes only relative to the last viewport change", () => {
  const window = new Window({ width: 1024, height: 768 });
  const late = window.matchMedia("(min-width: 1025px)");
  const handled = window.matchMedia("(min-width: 1025px)");
  const once = window.matchMedia("(min-width: 1025px)");
  const lateChanges: boolean[] = [];
  const handledChanges: boolean[] = [];
  const onceChanges: boolean[] = [];

  // No listener yet: the list still answers live, and the change to 1025
  // happened before anyone listened, so it is not reported later.
  window[HAPPY_DOM_API].setInnerWidth(1025);
  expect(late.matches).toBe(true);
  late.addEventListener("change", (event) =>
    lateChanges.push((event as MediaQueryListEvent).matches)
  );
  handled.onchange = (event) => handledChanges.push(event.matches);
  once.addEventListener(
    "change",
    (event) => onceChanges.push((event as MediaQueryListEvent).matches),
    { once: true }
  );
  window[HAPPY_DOM_API].setInnerWidth(1030);
  window[HAPPY_DOM_API].setInnerWidth(1000);
  window[HAPPY_DOM_API].setInnerWidth(1100);

  expect(lateChanges).toEqual([false, true]);
  expect(handledChanges).toEqual([false, true]);
  expect(onceChanges).toEqual([false]);

  handled.onchange = null;
  window[HAPPY_DOM_API].setInnerWidth(900);
  expect(handledChanges).toEqual([false, true]);
  expect(lateChanges).toEqual([false, true, false]);
});

it("stops watching resize after the last media query listener runs once or aborts", () => {
  const window = new Window({ width: 1024, height: 768 });
  const resizeCount = () => typeTableGet(eventListenersFor(window), "resize")?.length ?? 0;
  const before = resizeCount();
  const once = window.matchMedia("(min-width: 1025px)");
  const aborted = window.matchMedia("(min-width: 1025px)");
  const controller = new window.AbortController();
  const callback = vi.fn();
  once.addEventListener("change", callback, { once: true });
  aborted.addEventListener("change", callback, { signal: controller.signal });
  expect(resizeCount()).toBe(before + 2);
  controller.abort();
  expect(resizeCount()).toBe(before + 1);
  window[HAPPY_DOM_API].setInnerWidth(1030);
  expect(resizeCount()).toBe(before);
  expect(callback).toHaveBeenCalledTimes(1);
  window.close();
});

it("evaluates matchMedia with Stylo, agreeing with Chromium and the window's sheets", () => {
  const window = new Window({ width: 1280, height: 720 });
  const { document } = window;
  // Chromium 158 on a 1280x720 desktop viewport (t255's matchMedia probes, t251's C9).
  const queries: [string, boolean][] = [
    ["", true],
    ["tv", false],
    ["(min-width: 100px) or (max-width: 50px)", true],
    ["(not (max-width: 50px))", true],
    ["(min-width: 0)", true],
    ["(min-width: 20cm)", true],
    ["(min-width: calc(100px + 1em))", true],
    ["(aspect-ratio > 1/1)", true],
    ["(min-resolution: 1dppx)", true],
    ["(-webkit-min-device-pixel-ratio: 1)", true],
    ["(min-device-width: 100px)", true],
    ["(any-hover: hover)", true],
    ["(color)", true],
    ["(min-color: 8)", true],
    ["(color-gamut: p3)", false],
    ["(forced-colors: none)", true],
    ["not (forced-colors: active)", true],
    ["(prefers-contrast: no-preference)", true],
    ["(prefers-reduced-motion) or (hover: hover)", true],
    ["(scripting: enabled)", true],
    ["(update: fast)", true],
    ["(display-mode: browser)", true],
    ["(dynamic-range: standard)", true],
    ["(overflow-block: scroll)", true],
    ["(grid: 0)", true],
    ["(device-posture: continuous)", true],
    ["(inverted-colors: none)", false],
    ["not (min-width: 100px)", false]
  ];
  const element = document.createElement("div");
  document.body.append(element);
  for (const [query, matches] of queries) {
    const style = document.createElement("style");
    style.textContent = `@media ${query} { div { color: rgb(1, 2, 3) } }`;
    document.head.append(style);
    const sheet = window.getComputedStyle(element).color === "rgb(1, 2, 3)";
    style.remove();
    expect([query, window.matchMedia(query).matches, sheet]).toEqual([query, matches, matches]);
  }
  // `em` is the initial font size, not the root's.
  document.documentElement.style.fontSize = "32px";
  expect(window.matchMedia("(min-width: 80em)").matches).toBe(true);
  expect(window.matchMedia("(min-width: 81em)").matches).toBe(false);
});

it("serializes MediaQueryList.media as Chromium does", () => {
  const window = new Window();
  const media = (query: string) => window.matchMedia(query).media;
  expect(media("(MIN-WIDTH:100PX)")).toBe("(min-width: 100px)");
  expect(media("(aspect-ratio: 16/9)")).toBe("(aspect-ratio: 16 / 9)");
  expect(media("screen and")).toBe("not all");
  expect(media(", screen")).toBe("not all, screen");
  expect(media("(FORCED-COLORS:None) and (min-color:08)")).toBe(
    "(forced-colors: none) and (min-color: 8)"
  );
});

it("applies the device's color scheme and forced colors to matchMedia and sheets", () => {
  const window = new Window({
    settings: { device: { prefersColorScheme: "dark", forcedColors: "active" } }
  });
  const { document } = window;
  document.body.innerHTML =
    "<style>@media (prefers-color-scheme: dark) { p { color: rgb(1, 2, 3) } }" +
    "@media (forced-colors) { p { background-color: rgb(4, 5, 6) } }</style><p>x</p>";
  const style = window.getComputedStyle(document.querySelector("p")!);
  expect([style.color, style.backgroundColor]).toEqual(["rgb(1, 2, 3)", "rgb(4, 5, 6)"]);
  expect(window.matchMedia("(prefers-color-scheme: dark)").matches).toBe(true);
  expect(window.matchMedia("(forced-colors: active)").matches).toBe(true);
  const plain = new Window();
  expect(plain.matchMedia("(prefers-color-scheme: dark)").matches).toBe(false);
});

it("rewrites media features only inside media query lists", () => {
  // t251 cssom case 4.
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<style>:root { --q: (prefers-color-scheme: dark) } " +
    '#a::before { content: "(prefers-reduced-motion: reduce)" } ' +
    '[data-x="(prefers-color-scheme: light)"] { color: rgb(255, 0, 0) }</style>' +
    '<div id=a data-x="(prefers-color-scheme: light)">x</div>';
  const a = document.getElementById("a")!;
  expect(window.getComputedStyle(document.documentElement).getPropertyValue("--q")).toBe(
    "(prefers-color-scheme: dark)"
  );
  expect(window.getComputedStyle(a, "::before").content).toBe('"(prefers-reduced-motion: reduce)"');
  expect(window.getComputedStyle(a).color).toBe("rgb(255, 0, 0)");
  const { sheet } = document.querySelector("style") as unknown as {
    sheet: { cssRules: { cssText: string }[] };
  };
  expect(sheet.cssRules[2].cssText).toContain('[data-x="(prefers-color-scheme: light)"]');
});

it("stops watching resize when the last listener leaves through a Proxy of the list", () => {
  // MediaQueryList's own methods need the list itself, as in Chromium; the base ones take a Proxy.
  const { addEventListener } = EventTarget.prototype;
  const window = new Window({ width: 1024, height: 768 });
  const resizeCount = () => typeTableGet(eventListenersFor(window), "resize")?.length ?? 0;
  const before = resizeCount();
  const removed = window.matchMedia("(min-width: 1025px)");
  const aborted = window.matchMedia("(min-width: 1025px)");
  const removedProxy = new Proxy(removed, {});
  const controller = new window.AbortController();
  const own = vi.fn();
  const callback = vi.fn();
  for (const list of [removed, aborted]) {
    list.addEventListener("change", own);
  }
  addEventListener.call(removedProxy, "change", callback);
  addEventListener.call(new Proxy(aborted, {}), "change", callback, {
    signal: controller.signal
  });
  for (const list of [removed, aborted]) {
    list.removeEventListener("change", own);
  }
  expect(resizeCount()).toBe(before + 2);

  removedProxy.removeEventListener("change", callback);
  expect(resizeCount()).toBe(before + 1);
  controller.abort();
  expect(resizeCount()).toBe(before);
  window.close();
});

it("stops watching resize when a signal aborts a listener whose Proxy was collected", async () => {
  const window = new Window({ width: 1024, height: 768 });
  const resizeCount = () => typeTableGet(eventListenersFor(window), "resize")?.length ?? 0;
  const before = resizeCount();
  const list = window.matchMedia("(min-width: 1025px)");
  const controller = new window.AbortController();
  const own = () => {};
  list.addEventListener("change", own);
  let proxy: MediaQueryList | undefined = new Proxy(list, {});
  const proxyRef = new WeakRef(proxy);
  EventTarget.prototype.addEventListener.call(proxy, "change", () => {}, {
    signal: controller.signal
  });
  proxy = undefined;
  list.removeEventListener("change", own);
  expect(resizeCount()).toBe(before + 1);
  // A WeakRef keeps its target until the current job ends.
  for (let attempt = 0; attempt < 5 && proxyRef.deref() !== undefined; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    gc();
  }
  expect(proxyRef.deref()).toBeUndefined();
  controller.abort();
  expect(resizeCount()).toBe(before);
  window.close();
});

it("fires change on observed lists when a reset clears browser mode's emulation", () => {
  // A reused realm's next file starts without the emulation, as after the viewport reset.
  const window = new Window();
  const list = window.matchMedia("(prefers-color-scheme: dark)");
  const changes: boolean[] = [];
  list.addEventListener("change", (event) => changes.push((event as MediaQueryListEvent).matches));
  window[EMULATE_DEVICE_SYMBOL]({ prefersColorScheme: "dark" });
  expect(list.matches).toBe(true);
  resetWindow(window);
  expect(changes).toEqual([true, false]);
  expect(list.matches).toBe(false);
  window.close();
});
