// The first parse of a large linked sheet doesn't reach the cascade (native-dom).
import raw from "ckeditor5/ckeditor5.css?raw";
import { expect, test } from "vitest";

async function check(href: string) {
  const el = document.createElement("link");
  el.rel = "stylesheet";
  el.href = href;
  await new Promise((res, rej) => {
    el.onload = res;
    el.onerror = rej;
    document.head.append(el);
  });
  document.body.innerHTML = `<div class="ck ck-reset_all ck-rounded-corners"><button class="ck ck-button ck-off ck-block-toolbar-button">x</button></div>`;
  const p = getComputedStyle(document.querySelector("button")!).position;
  el.remove();
  return p;
}
const data = (css: string) => "data:text/css;charset=utf-8," + encodeURIComponent(css);

test("large sheet, first parse of this text", async () => {
  expect(await check(data(raw + "\n/* unique 3 */"))).toBe("absolute");
});
test("large sheet, same text again", async () => {
  expect(await check(data(raw + "\n/* unique 3 */"))).toBe("absolute");
});
test("large sheet as <style>, first parse of this text", () => {
  const st = document.createElement("style");
  st.textContent = raw + "\n/* unique 4 */";
  document.head.append(st);
  document.body.innerHTML = `<div class="ck ck-reset_all ck-rounded-corners"><button class="ck ck-button ck-off ck-block-toolbar-button">x</button></div>`;
  const p = getComputedStyle(document.querySelector("button")!).position;
  st.remove();
  expect(p).toBe("absolute");
});
