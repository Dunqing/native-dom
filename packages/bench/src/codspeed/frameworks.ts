// A React render and update, and a Testing Library role query, on a window
// whose globals are installed as a test environment installs them.
import { afterAll, beforeAll } from "vitest";
import { register, unregister } from "@native-dom/runtime/register";
import { benchEach, consume } from "./shared.js";

// Typed as the DOM lib window: React and Testing Library take DOM lib nodes.
let window: Window & typeof globalThis;
let React: typeof import("react");
let flushSync: typeof import("react-dom").flushSync;
let createRoot: typeof import("react-dom/client").createRoot;
let getByRole: typeof import("@testing-library/dom").getByRole;

const rowIndexes = Array.from({ length: 250 }, (_, index) => index);

function Table({ version }: { version: number }) {
  return React.createElement(
    "table",
    null,
    React.createElement(
      "tbody",
      null,
      rowIndexes.map((row) =>
        React.createElement(
          "tr",
          { key: row, className: (row + version) % 3 === 0 ? "row selected" : "row" },
          React.createElement("td", null, `Row ${row} v${version}`),
          React.createElement(
            "td",
            null,
            React.createElement("button", { type: "button", onClick: () => {} }, `Edit ${row}`)
          )
        )
      )
    )
  );
}

function mountRoot(version?: number) {
  const container = window.document.createElement("div");
  window.document.body.appendChild(container);
  const root = createRoot(container);
  if (version !== undefined) {
    flushSync(() => {
      root.render(React.createElement(Table, { version }));
    });
  }
  return { container, root };
}

function unmountRoot({ container, root }: ReturnType<typeof mountRoot>) {
  flushSync(() => {
    root.unmount();
  });
  container.remove();
}

let formHtml = "<form>";
for (let index = 0; index < 20; index++) {
  formHtml += `<label for="field${index}">Field ${index}</label><input id="field${index}" type="text">`;
  formHtml += `<button type="button" aria-describedby="field${index}">Save ${index}</button>`;
}
formHtml += '<div hidden><button type="button">Hidden</button></div></form>';

export function frameworkBenchmarks(): void {
  beforeAll(async () => {
    window = register() as unknown as Window & typeof globalThis;
    // Imported after register(), as in a test environment: react-dom reads
    // `window` and `document` when it loads.
    React = await import("react");
    ({ flushSync } = await import("react-dom"));
    ({ createRoot } = await import("react-dom/client"));
    ({ getByRole } = await import("@testing-library/dom"));
  });
  afterAll(async () => {
    // A commit with passive work schedules its flush on React's scheduler (setImmediate in
    // Node), which reads `window.event`: let it run before the globals go.
    await new Promise((resolve) => setImmediate(resolve));
    unregister();
  });

  benchEach(
    "React mount 250-row table",
    { setup: () => mountRoot(), teardown: unmountRoot },
    ({ root }) => {
      flushSync(() => {
        root.render(React.createElement(Table, { version: 0 }));
      });
    }
  );

  benchEach(
    "React update 250-row table",
    { setup: () => mountRoot(0), teardown: unmountRoot },
    ({ root }) => {
      flushSync(() => {
        root.render(React.createElement(Table, { version: 1 }));
      });
    }
  );

  // Fresh state per call, as after a render: at an unchanged document version, the
  // matches() results and computed styles the query reads are cached.
  benchEach(
    "Testing Library getByRole button by name",
    {
      setup: () => {
        const container = window.document.createElement("div");
        container.innerHTML = formHtml;
        window.document.body.appendChild(container);
        return { container };
      },
      teardown: ({ container }) => {
        container.remove();
      }
    },
    ({ container }) => {
      consume(getByRole(container, "button", { name: "Save 19" }).tagName.length);
    }
  );
}
