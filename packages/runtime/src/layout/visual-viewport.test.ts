import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

it("exposes the visual viewport, tied to the window size and scroll", () => {
  const window = new Window();
  const viewport = window.visualViewport;
  expect(viewport).toBe(window.visualViewport);
  expect(viewport).toBeInstanceOf(window.VisualViewport);
  expect(Object.prototype.toString.call(viewport)).toBe("[object VisualViewport]");
  // It excludes scrollbars, so it matches the root element's client size.
  const root = window.document.documentElement;
  expect([viewport.width, viewport.height]).toEqual([root.clientWidth, root.clientHeight]);
  expect([viewport.scale, viewport.offsetLeft, viewport.offsetTop]).toEqual([1, 0, 0]);
  expect([viewport.pageLeft, viewport.pageTop]).toEqual([window.scrollX, window.scrollY]);
  expect(() => new window.VisualViewport()).toThrow(TypeError);

  const events: string[] = [];
  viewport.addEventListener("resize", () => events.push("resize listener"));
  viewport.onresize = () => events.push("onresize");
  viewport.onscroll = () => events.push("onscroll");
  window.resizeTo(500, 300);
  // The window's scroll doesn't move the visual viewport within the layout viewport, and a
  // resize event a page dispatches doesn't resize it (Chromium).
  window.dispatchEvent(new window.Event("scroll"));
  window.dispatchEvent(new window.Event("resize"));
  window.document.body.dispatchEvent(new window.Event("resize", { bubbles: true }));
  expect(events).toEqual(["resize listener", "onresize"]);
  expect(Object.keys(viewport)).toEqual([]);
});
