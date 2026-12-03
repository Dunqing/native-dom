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
  expect(() => (window.scroll as (value: number) => void)(10)).toThrow(
    "Failed to execute 'scroll' on 'Window': The provided value is not of type 'ScrollToOptions'."
  );

  window.scrollTo({ left: 100, top: 120, behavior: "smooth" });
  expect(window.scrollX).toBe(15);
  expect(window.scrollY).toBe(40);
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(window.scrollX).toBe(100);
  expect(window.scrollY).toBe(120);
});
