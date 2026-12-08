import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

it("supports window scroll APIs through the document element", async () => {
  const window = new Window();
  window.scroll(50, 60);
  expect(window.document.documentElement.scrollLeft).toBe(50);
  expect(window.document.documentElement.scrollTop).toBe(60);
  expect(window.scrollX).toBe(50);
  expect(window.pageXOffset).toBe(50);
  expect(window.scrollY).toBe(60);
  expect(window.pageYOffset).toBe(60);

  window.scrollTo({ left: 10 });
  expect(window.document.documentElement.scrollLeft).toBe(10);
  expect(window.document.documentElement.scrollTop).toBe(60);

  window.scrollBy({ left: 5, top: -20 });
  expect(window.scrollX).toBe(15);
  expect(window.scrollY).toBe(40);
  // Chromium 158 takes a single number as an empty ScrollToOptions instead of throwing.
  (window.scroll as (value: number) => void)(10);
  expect([window.scrollX, window.scrollY]).toEqual([15, 40]);

  window.scrollTo({ left: 100, top: 120, behavior: "smooth" });
  expect(window.scrollX).toBe(15);
  expect(window.scrollY).toBe(40);
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(window.scrollX).toBe(100);
  expect(window.scrollY).toBe(120);
});

it("reads page offsets from the scroll position, not a replaced scrollX or scrollY", () => {
  // scrollX and scrollY are [Replaceable]: assigning them doesn't scroll, and Chromium's
  // pageXOffset, MouseEvent.pageX and visualViewport.pageLeft keep the real position.
  const window = new Window();
  window.scroll(20, 40);
  const record = window as unknown as Record<string, unknown>;
  record.scrollX = 500;
  record.scrollY = "abc";
  expect([window.pageXOffset, window.pageYOffset]).toEqual([20, 40]);
  const event = new window.MouseEvent("click", { view: window, clientX: 3, clientY: 5 });
  expect([event.pageX, event.pageY, event.layerX, event.layerY]).toEqual([23, 45, 23, 45]);
  const viewport = window.visualViewport!;
  expect([viewport.pageLeft, viewport.pageTop]).toEqual([20, 40]);
});
