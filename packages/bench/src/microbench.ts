import { Window as HappyWindow } from "happy-dom";
import { JSDOM } from "jsdom";
import { Window as NativeWindow } from "@native-dom/runtime";
import { bench, type BenchResult } from "./index.js";

const rows = Array.from(
  { length: 250 },
  (_, index) => `<li class="item" data-index="${index}"><button id="b${index}">Row ${index}</button></li>`
).join("");
const html = `<main id="app"><ul>${rows}</ul></main>`;
const iterations = 100;

const results: BenchResult[] = [
  bench("native parse + serialize body", () => {
    for (let i = 0; i < iterations; i++) {
      const window = new NativeWindow(html);
      window.document.body.innerHTML;
    }
  }),
  bench("happy-dom parse + serialize body", () => {
    for (let i = 0; i < iterations; i++) {
      const window = new HappyWindow();
      window.document.body.innerHTML = html;
      window.document.body.innerHTML;
    }
  }),
  bench("jsdom parse + serialize body", () => {
    for (let i = 0; i < iterations; i++) {
      const dom = new JSDOM(html);
      dom.window.document.body.innerHTML;
    }
  }),
  bench("native querySelectorAll .item", () => {
    const window = new NativeWindow(html);
    for (let i = 0; i < iterations; i++) {
      window.document.querySelectorAll(".item").length;
    }
  }),
  bench("happy-dom querySelectorAll .item", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = html;
    for (let i = 0; i < iterations; i++) {
      window.document.querySelectorAll(".item").length;
    }
  }),
  bench("jsdom querySelectorAll .item", () => {
    const dom = new JSDOM(html);
    for (let i = 0; i < iterations; i++) {
      dom.window.document.querySelectorAll(".item").length;
    }
  })
];

for (const result of results) {
  console.log(`${result.name}: ${result.milliseconds.toFixed(2)}ms`);
}

