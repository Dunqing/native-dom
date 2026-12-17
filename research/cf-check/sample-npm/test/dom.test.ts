import { expect, it } from "vitest";
it("dom", ({ task }) => {
  const rt = ({ ua: globalThis.navigator?.userAgent, doc: typeof document, node: (globalThis as any).process?.versions?.node ?? null }); task.meta.rt = rt; console.log("DOM-RT", JSON.stringify(rt));
  const el = document.createElement("div");
  el.style.color = "red";
  document.body.append(el);
  let clicks = 0;
  el.addEventListener("click", () => clicks++);
  el.dispatchEvent(new Event("click"));
  expect(getComputedStyle(el).color).toMatch(/red|255, 0, 0/);
  expect(clicks).toBe(1);
});
