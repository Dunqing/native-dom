import raw from "ckeditor5/ckeditor5.css?raw";
import { expect, test } from "vitest";
const strip = (css: string) => css.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
test("nokf-prewarm", async () => {
  getComputedStyle(document.body).position;
  const css =
    "x" === "kf"
      ? ".ck.ck-block-toolbar-button { position: absolute } @keyframes k { from { opacity: 0 } }"
      : strip(raw);
  const el = document.createElement("link");
  el.rel = "stylesheet";
  el.href = "data:text/css;charset=utf-8," + encodeURIComponent(css);
  await new Promise((res, rej) => {
    el.onload = res;
    el.onerror = rej;
    document.head.append(el);
  });
  document.body.innerHTML =
    '<div class="ck ck-reset_all ck-rounded-corners"><button class="ck ck-button ck-off ck-block-toolbar-button">x</button></div>';
  expect([
    getComputedStyle(document.querySelector("button")!).position,
    css.includes("@keyframes")
  ]).toEqual(["absolute", "x" === "kf"]);
});
