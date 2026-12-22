// Selector matching, class collections and tree relations.
import { benchEach, benchShared, byId, closeWindow, consume, NativeWindow } from "./shared.js";

let mixedRows = "";
for (let index = 0; index < 250; index++) {
  mixedRows += `<li class="item ${index % 2 === 0 ? "selected" : "other"}" data-index="${index}"><button type="button" id="m${index}">Row ${index}</button></li>`;
}
const mixedHtml = `<main id="app"><ul id="list">${mixedRows}</ul></main>`;
const shared = { setup: () => ({ window: new NativeWindow(mixedHtml) }), teardown: closeWindow };
// A document with a `marker` to change between reads. querySelector() and a live collection
// keep their ids, matches() and closest() keep their results until any mutation, and contains() and
// compareDocumentPosition() until the tree changes. Without a change between reads, every
// call after the first warm-up call reads those caches instead of running the native code.
const sharedWithMarker = {
  setup: () => {
    const window = new NativeWindow(mixedHtml);
    const marker = window.document.createElement("div");
    marker.className = "other";
    window.document.body.appendChild(marker);
    return { window, marker, text: window.document.createTextNode("x") };
  },
  teardown: closeWindow
};

export function queryBenchmarks(): void {
  benchShared("querySelectorAll class, warm", shared, ({ window }) => {
    for (let index = 0; index < 100; index++) {
      consume(window.document.querySelectorAll(".item").length);
    }
  });

  benchEach(
    "querySelectorAll after class mutation",
    {
      setup: () => {
        const window = new NativeWindow(mixedHtml);
        const marker = window.document.createElement("div");
        window.document.body.appendChild(marker);
        return { window, marker };
      },
      teardown: closeWindow
    },
    ({ window, marker }) => {
      for (let index = 0; index < 20; index++) {
        marker.className = index % 2 === 0 ? "item" : "other";
        consume(window.document.querySelectorAll(".item").length);
      }
    }
  );

  benchShared(
    "querySelector first match after class mutation",
    sharedWithMarker,
    ({ window, marker }) => {
      for (let index = 0; index < 200; index++) {
        marker.className = index % 2 === 0 ? "item" : "other";
        if (window.document.querySelector("button")) {
          consume(1);
        }
      }
    }
  );

  // An even number of changes leaves the document as it was.
  benchShared(
    "getElementsByClassName mixed tokens after class mutation",
    sharedWithMarker,
    ({ window, marker }) => {
      for (let index = 0; index < 40; index++) {
        marker.className = index % 2 === 0 ? "item" : "other";
        consume(
          window.document.getElementsByClassName(index % 2 === 0 ? "item selected" : "item").length
        );
      }
    }
  );

  benchShared(
    "matches closest contains compareDocumentPosition after tree mutation",
    sharedWithMarker,
    ({ window, marker, text }) => {
      const button = byId(window, "m200");
      const app = byId(window, "app");
      for (let index = 0; index < 200; index++) {
        // Inserting or removing a node changes the tree, which a class change doesn't.
        if (index % 2 === 0) {
          marker.appendChild(text);
        } else {
          text.remove();
        }
        consume(button.matches("main > ul li.item button") ? 1 : 0);
        consume(button.closest("main") === app ? 1 : 0);
        consume(app.contains(button) ? 1 : 0);
        consume(button.compareDocumentPosition(app) & window.Node.DOCUMENT_POSITION_PRECEDING);
      }
    }
  );
}
