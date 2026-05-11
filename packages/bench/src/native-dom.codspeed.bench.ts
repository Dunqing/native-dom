import { bench, describe, type BenchOptions } from "vite-plus/test";
import { Window as NativeWindow } from "@native-dom/runtime";

const rows = Array.from(
  { length: 250 },
  (_, index) =>
    `<li class="item" data-index="${index}"><button id="b${index}">Row ${index}</button></li>`
).join("");
const html = `<main id="app"><ul>${rows}</ul></main>`;
const mixedRows = Array.from(
  { length: 250 },
  (_, index) =>
    `<li class="item ${index % 2 === 0 ? "selected" : "other"}" data-index="${index}"><button id="m${index}">Row ${index}</button></li>`
).join("");
const mixedHtml = `<main id="app"><ul>${mixedRows}</ul></main>`;
const localBenchOptions = {
  iterations: 5,
  time: 100,
  warmupIterations: 2,
  warmupTime: 20
} satisfies BenchOptions;

let sink = 0;

describe("native-dom core paths", () => {
  bench(
    "parse and serialize body",
    () => {
      const window = new NativeWindow(html);
      sink += window.document.body.innerHTML.length;
    },
    localBenchOptions
  );

  bench(
    "querySelectorAll warm",
    () => {
      const window = new NativeWindow(html);
      for (let index = 0; index < 100; index++) {
        sink += window.document.querySelectorAll(".item").length;
      }
    },
    localBenchOptions
  );

  bench(
    "querySelectorAll after class mutation",
    () => {
      const window = new NativeWindow(html);
      const marker = window.document.createElement("div");
      window.document.body.appendChild(marker);
      for (let index = 0; index < 100; index++) {
        marker.className = index % 2 === 0 ? "item" : "other";
        sink += window.document.querySelectorAll(".item").length;
      }
    },
    localBenchOptions
  );

  bench(
    "querySelector button first match",
    () => {
      const window = new NativeWindow(html);
      for (let index = 0; index < 1_000; index++) {
        if (window.document.querySelector("button")) {
          sink++;
        }
      }
    },
    localBenchOptions
  );

  bench(
    "getElementsByClassName mixed tokens",
    () => {
      const window = new NativeWindow(mixedHtml);
      for (let index = 0; index < 200; index++) {
        sink += window.document.getElementsByClassName(
          index % 2 === 0 ? "item selected" : "item"
        ).length;
      }
    },
    localBenchOptions
  );

  bench(
    "matches closest contains relations",
    () => {
      const window = new NativeWindow(mixedHtml);
      const button = window.document.querySelector("#m200");
      const app = window.document.getElementById("app");
      if (!button || !app) {
        throw new Error("missing benchmark nodes");
      }
      for (let index = 0; index < 200; index++) {
        sink += button.matches("main > ul li.item button") ? 1 : 0;
        sink += button.closest("main") === app ? 1 : 0;
        sink += app.contains(button) ? 1 : 0;
        const relation = button.compareDocumentPosition(app);
        sink += (relation & window.Node.DOCUMENT_POSITION_PRECEDING) !== 0 ? 1 : 0;
      }
    },
    localBenchOptions
  );

  bench(
    "append 250 li nodes",
    () => {
      const window = new NativeWindow();
      const list = window.document.createElement("ul");
      for (let index = 0; index < 250; index++) {
        const item = window.document.createElement("li");
        item.className = "item";
        item.textContent = `Row ${index}`;
        list.appendChild(item);
      }
      window.document.body.appendChild(list);
      sink += list.childNodes.length;
    },
    localBenchOptions
  );

  bench(
    "append fragment with 250 li nodes",
    () => {
      const window = new NativeWindow();
      const fragment = window.document.createDocumentFragment();
      for (let index = 0; index < 250; index++) {
        const item = window.document.createElement("li");
        item.className = "item";
        item.textContent = `Row ${index}`;
        fragment.appendChild(item);
      }
      window.document.body.appendChild(fragment);
      sink += window.document.body.childNodes.length;
    },
    localBenchOptions
  );

  bench(
    "insertAdjacentHTML beforeend 250 rows",
    () => {
      const window = new NativeWindow();
      const list = window.document.createElement("ul");
      window.document.body.appendChild(list);
      for (let index = 0; index < 250; index++) {
        list.insertAdjacentHTML(
          "beforeend",
          `<li class="item" data-index="${index}"><button>Row ${index}</button></li>`
        );
      }
      sink += list.childNodes.length;
    },
    localBenchOptions
  );

  bench(
    "outerHTML replace 100 times",
    () => {
      const window = new NativeWindow();
      const host = window.document.createElement("main");
      host.innerHTML = '<section id="target"></section>';
      window.document.body.appendChild(host);
      for (let index = 0; index < 100; index++) {
        const target = window.document.getElementById("target");
        if (!target) {
          throw new Error("missing outerHTML replacement target");
        }
        target.outerHTML = `<section id="target"><span>${index}</span><button>Save</button></section>`;
      }
      sink += host.childNodes.length;
    },
    localBenchOptions
  );

  bench(
    "innerHTML set",
    () => {
      const window = new NativeWindow();
      for (let index = 0; index < 25; index++) {
        window.document.body.innerHTML = html;
      }
      sink += window.document.body.childNodes.length;
    },
    localBenchOptions
  );

  bench(
    "textContent read after text mutation",
    () => {
      const window = new NativeWindow(html);
      const marker = window.document.createTextNode("");
      window.document.body.appendChild(marker);
      for (let index = 0; index < 100; index++) {
        marker.nodeValue = `tick ${index}`;
        sink += window.document.body.textContent.length;
      }
    },
    localBenchOptions
  );

  bench(
    "delegated click dispatch",
    () => {
      const window = new NativeWindow(html);
      let count = 0;
      window.document.body.addEventListener("click", () => {
        count++;
      });
      const buttons = Array.from(window.document.querySelectorAll("button"));
      for (let index = 0; index < 500; index++) {
        buttons[index % buttons.length].dispatchEvent(
          new window.MouseEvent("click", { bubbles: true, cancelable: true })
        );
      }
      sink += count;
    },
    localBenchOptions
  );
});
