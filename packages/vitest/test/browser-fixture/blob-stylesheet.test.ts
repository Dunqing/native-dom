// A blob: link's sheet loads in browser mode, where defaultView is the page's global and
// not the runtime's Window, as in Chromium 158.
import { expect, test } from "vitest";

test("a blob: link's sheet loads and applies", async () => {
  const url = URL.createObjectURL(new Blob(["p { position: absolute }"], { type: "text/css" }));
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = url;
  const event = new Promise((resolve) => {
    link.onload = () => resolve("load");
    link.onerror = () => resolve("error");
  });
  document.head.append(link);
  document.body.innerHTML = "<p>x</p>";
  expect(link.sheet).toBe(null);
  expect(await event).toBe("load");
  expect(getComputedStyle(document.querySelector("p")!).position).toBe("absolute");
  link.remove();
  URL.revokeObjectURL(url);
});
