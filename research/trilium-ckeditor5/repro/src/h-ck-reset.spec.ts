// CKEditor's reset rule against `.ck.ck-block-toolbar-button`, with ckeditor5.css inlined.
import css from "ckeditor5/ckeditor5.css?raw";
import { expect, test } from "vitest";

test("ckeditor5.css: block toolbar button is absolute", () => {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  document.body.innerHTML = `<div class="ck ck-reset_all ck-rounded-corners"><button class="ck ck-button ck-off ck-block-toolbar-button">x</button></div>`;
  const s = getComputedStyle(document.querySelector("button")!);
  expect([s.position, s.display]).toEqual(["absolute", "flex"]);
});
