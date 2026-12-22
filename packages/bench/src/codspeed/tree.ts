// Window creation, HTML parsing and serialization, and tree building.
import {
  benchEach,
  benchShared,
  byId,
  closeWindow,
  consume,
  NativeWindow,
  pageHtml,
  rowsHtml
} from "./shared.js";

const listRowsHtml = rowsHtml(250, "r");
const adjacentRows = Array.from(
  { length: 250 },
  (_, index) => `<li class="item" data-index="${index}"><button>Row ${index}</button></li>`
);
const replacements = Array.from(
  { length: 100 },
  (_, index) => `<section id="target"><span>${index}</span><button>Save</button></section>`
);
const rowLabels = Array.from({ length: 250 }, (_, index) => `Row ${index}`);
const ticks = Array.from({ length: 100 }, (_, index) => `tick ${index}`);

export function treeBenchmarks(): void {
  benchEach(
    "create an empty Window",
    { setup: () => ({ window: undefined as NativeWindow | undefined }), teardown: closeWindow },
    (state) => {
      state.window = new NativeWindow();
    }
  );

  benchEach(
    "create a Window from 250-row HTML",
    { setup: () => ({ window: undefined as NativeWindow | undefined }), teardown: closeWindow },
    (state) => {
      state.window = new NativeWindow(pageHtml);
    }
  );

  benchEach(
    "innerHTML replace 250 rows",
    { setup: () => ({ window: new NativeWindow(pageHtml) }), teardown: closeWindow },
    ({ window }) => {
      byId(window, "list").innerHTML = listRowsHtml;
    }
  );

  benchShared(
    "innerHTML serialize 250 rows",
    { setup: () => ({ window: new NativeWindow(pageHtml) }), teardown: closeWindow },
    ({ window }) => {
      consume(window.document.body.innerHTML.length);
    }
  );

  benchEach(
    "insertAdjacentHTML beforeend 250 rows",
    {
      setup: () => {
        const window = new NativeWindow();
        const list = window.document.createElement("ul");
        window.document.body.appendChild(list);
        return { window, list };
      },
      teardown: closeWindow
    },
    ({ list }) => {
      for (const row of adjacentRows) {
        list.insertAdjacentHTML("beforeend", row);
      }
      consume(list.childNodes.length);
    }
  );

  benchEach(
    "outerHTML replace 100 times",
    {
      setup: () => {
        const window = new NativeWindow();
        const host = window.document.createElement("main");
        host.innerHTML = '<section id="target"></section>';
        window.document.body.appendChild(host);
        return { window, host };
      },
      teardown: closeWindow
    },
    ({ window, host }) => {
      for (const replacement of replacements) {
        byId(window, "target").outerHTML = replacement;
      }
      consume(host.childNodes.length);
    }
  );

  benchEach(
    "createElement and appendChild 250 rows",
    { setup: () => ({ window: new NativeWindow() }), teardown: closeWindow },
    ({ window }) => {
      const document = window.document;
      const list = document.createElement("ul");
      for (const label of rowLabels) {
        const item = document.createElement("li");
        item.className = "item";
        item.textContent = label;
        list.appendChild(item);
      }
      document.body.appendChild(list);
      consume(list.childNodes.length);
    }
  );

  benchEach(
    "appendChild a fragment of 250 rows",
    {
      setup: () => {
        const window = new NativeWindow();
        const document = window.document;
        const list = document.createElement("ul");
        document.body.appendChild(list);
        const fragment = document.createDocumentFragment();
        for (const label of rowLabels) {
          const item = document.createElement("li");
          item.className = "item";
          item.textContent = label;
          fragment.appendChild(item);
        }
        return { window, list, fragment };
      },
      teardown: closeWindow
    },
    ({ list, fragment }) => {
      list.appendChild(fragment);
      consume(list.childNodes.length);
    }
  );

  benchShared(
    "cloneNode deep 250 rows",
    { setup: () => ({ window: new NativeWindow(pageHtml) }), teardown: closeWindow },
    ({ window }) => {
      consume(byId(window, "list").cloneNode(true).childNodes.length);
    }
  );

  benchEach(
    "textContent read after text mutation",
    {
      setup: () => {
        const window = new NativeWindow(pageHtml);
        const marker = window.document.createTextNode("");
        window.document.body.appendChild(marker);
        return { window, marker };
      },
      teardown: closeWindow
    },
    ({ window, marker }) => {
      for (const tick of ticks) {
        marker.nodeValue = tick;
        consume(window.document.body.textContent.length);
      }
    }
  );

  benchEach(
    "MutationObserver records for 250 inserts",
    {
      setup: () => {
        const window = new NativeWindow(pageHtml);
        const document = window.document;
        const observer = new window.MutationObserver(() => {});
        // The options Testing Library's waitFor observes the container with.
        observer.observe(document.body, {
          attributes: true,
          characterData: true,
          childList: true,
          subtree: true
        });
        const list = document.createElement("ul");
        document.body.appendChild(list);
        const items = rowLabels.map((label) => {
          const item = document.createElement("li");
          item.textContent = label;
          return item;
        });
        observer.takeRecords();
        return { window, observer, list, items };
      },
      teardown: (state) => {
        state.observer.disconnect();
        closeWindow(state);
      }
    },
    ({ observer, list, items }) => {
      for (const item of items) {
        list.appendChild(item);
        item.className = "item";
      }
      consume(observer.takeRecords().length);
    }
  );
}
