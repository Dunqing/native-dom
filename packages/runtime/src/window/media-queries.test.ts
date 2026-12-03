import { expect, it, vi } from "vite-plus/test";
import { CSSMediaRule, type MediaQueryListEvent, Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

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
