// The screen's probes. Each runs in its own process (child.mjs) and returns counters.
// They use only public DOM APIs and the packages' entry points, so one probe file
// measures older commits too.

const rows = Array.from(
  { length: 100 },
  (_, i) =>
    `<tr class="row ${i % 2 ? "odd" : "even"}" data-i="${i}"><td><a href="#r${i}" title="Row ${i}">Row ${i}</a></td><td><input type="checkbox" name="c${i}"></td><td><span style="color: red">${i}</span></td></tr>`
).join("");
const tableHtml = `<table><tbody>${rows}</tbody></table>`;
const tags = [
  "div",
  "span",
  "a",
  "p",
  "button",
  "input",
  "label",
  "ul",
  "li",
  "table",
  "tr",
  "td",
  "img",
  "form",
  "select",
  "option",
  "textarea",
  "section",
  "header",
  "svg"
];
const styleSheet = `
  .box { display: block; width: 120px; padding: 4px; color: rgb(1, 2, 3); }
  .box.on { width: 200px; color: rgb(4, 5, 6); font-weight: bold; }
  .row > .cell:first-child { margin-left: 2px; }
  #root .box.on span { text-decoration: underline; }
`;

async function newWindow(ctx, options = {}) {
  const { Window } = await ctx.load("runtime");
  return new Window({ url: "http://localhost:3000/", ...options });
}

function closeWindow(window) {
  if (typeof window.close === "function") window.close();
}

/** @type {Record<string, (ctx: any) => Promise<Record<string, unknown>>>} */
export const probes = {
  /** Loading the runtime once per worker: module evaluation and its allocations. */
  async "import-runtime"(ctx) {
    return ctx.measure(async () => {
      await ctx.load("runtime");
    });
  },

  /**
   * The Vitest environment's per-file work: Window construction (interfaces, IDL
   * reflection), global installation and teardown. `first*` is the first file of a
   * worker; the rest are per file after it.
   */
  async "env-setup"(ctx) {
    const { default: environment } = await ctx.load("vitest");
    const cycle = async () => {
      const { teardown } = await environment.setup(globalThis, {});
      await teardown(globalThis);
      // A worker's event loop runs the host tasks a file queued before the next file starts.
      // Without this turn, whether they land inside the measurement depends on whether
      // teardown itself yields: 04343e1's yield moved 5 Rust calls per file into it.
      await new Promise((resolve) => setImmediate(resolve));
    };
    const first = await ctx.measure(cycle);
    const files = 10;
    const rest = await ctx.measure(async () => {
      for (let i = 0; i < files; i++) await cycle();
    });
    return {
      firstCpuMs: first.cpuMs,
      firstJsBytes: first.jsAllocatedBytes,
      ...(first.rustAllocatorCalls === undefined
        ? {}
        : { firstRustCalls: first.rustAllocatorCalls }),
      cpuMsPerFile: rest.cpuMs / files,
      jsBytesPerFile: rest.jsAllocatedBytes / files,
      ...(rest.rustAllocatorCalls === undefined
        ? {}
        : { rustCallsPerFile: rest.rustAllocatorCalls / files }),
      retainedBytesPerFile: rest.retainedBytes / files,
      gcMsPerFile: rest.gcMs / files
    };
  },

  /**
   * Jest files that leave a mock on a shared interface prototype, as Mattermost's do
   * (`HTMLElement.prototype.focus = jest.fn()`, a different member per file), each with 8 MB on its global (behind
   * a closure: Jest's globals cleanup walks a typed array's indices one by one). A file
   * that stays alive shows as retained bytes and detached contexts per file.
   */
  async "jest-file-cycle"(ctx) {
    const { default: Environment } = await ctx.load("jest-environment");
    const config = {
      globalConfig: {},
      projectConfig: {
        testEnvironmentOptions: {},
        fakeTimers: {},
        globals: {},
        injectGlobals: true
      }
    };
    // Each file mocks a different member, so a later file's mock doesn't replace it.
    const members = [
      "scrollIntoView",
      "scrollTo",
      "scrollBy",
      "getBoundingClientRect",
      "focus",
      "blur",
      "click"
    ];
    const file = async (index) => {
      const environment = new Environment(config, {
        console,
        docblockPragmas: {},
        testPath: "screen.test.js"
      });
      await environment.setup();
      const context = environment.getVmContext();
      ctx.runInContext(
        `globalThis.__screenBallast = ((ballast) => () => ballast)(new Float64Array(1 << 20));
         for (let i = 0; i < 100; i++) document.body.appendChild(document.createElement("div"));`,
        context
      );
      const prototype = ctx.runInContext("HTMLElement.prototype", context);
      prototype[members[index % members.length]] = environment.moduleMocker.fn();
      await environment.teardown();
    };
    await file(members.length - 1);
    const files = 6;
    const counted = await ctx.measure(async () => {
      for (let i = 0; i < files; i++) await file(i);
    });
    return {
      retainedBytesPerFile: counted.retainedBytes / files,
      externalBytesPerFile: counted.externalBytes / files,
      detachedContexts: counted.detachedContexts,
      nativeContexts: counted.nativeContexts,
      cpuMsPerFile: counted.cpuMs / files,
      jsBytesPerFile: counted.jsAllocatedBytes / files
    };
  },

  /** createElement for common tags plus the IDL attributes libraries set as properties. */
  async "create-element"(ctx) {
    const window = await newWindow(ctx);
    const { document } = window;
    const parent = document.createElement("div");
    const result = await ctx.micro(
      (i) => {
        const element = document.createElement(tags[i % tags.length]);
        element.id = "e" + (i & 63);
        element.translate = false;
        element.draggable = true;
        element.tabIndex = 0;
        parent.appendChild(element);
        if (parent.childNodes.length > 500) parent.textContent = "";
      },
      { ops: 10000 }
    );
    closeWindow(window);
    return result;
  },

  /** innerHTML of a 100-row table: parsing, tree building and wrapper creation on access. */
  async parse(ctx) {
    const window = await newWindow(ctx);
    const host = window.document.createElement("div");
    window.document.body.appendChild(host);
    const result = await ctx.micro(
      () => {
        host.innerHTML = tableHtml;
        host.firstChild.firstChild.lastChild.firstChild.textContent;
      },
      { ops: 150 }
    );
    closeWindow(window);
    return result;
  },

  /** A class change followed by getComputedStyle reads: style flush on the Stylo path. */
  async style(ctx) {
    const window = await newWindow(ctx);
    const { document } = window;
    const style = document.createElement("style");
    style.textContent = styleSheet;
    document.head.appendChild(style);
    const root = document.createElement("div");
    root.id = "root";
    for (let i = 0; i < 50; i++) {
      const box = document.createElement("div");
      box.className = "box";
      box.innerHTML = "<span>x</span>";
      root.appendChild(box);
    }
    document.body.appendChild(root);
    const target = root.children[25];
    const result = await ctx.micro(
      (i) => {
        target.classList.toggle("on", (i & 1) === 0);
        const computed = window.getComputedStyle(target);
        computed.width;
        computed.color;
      },
      { ops: 8000 }
    );
    closeWindow(window);
    return result;
  },

  /** A width change followed by geometry reads. Skipped without a layout binding. */
  async layout(ctx) {
    let window;
    try {
      window = await newWindow(ctx, { layout: true });
    } catch (error) {
      return { skipped: String(error).slice(0, 200) };
    }
    const { document } = window;
    const root = document.createElement("div");
    root.innerHTML = Array.from(
      { length: 40 },
      (_, i) => `<p style="margin: 2px; padding: 3px">Item ${i} with some words</p>`
    ).join("");
    document.body.appendChild(root);
    const target = root.children[20];
    if (target.getBoundingClientRect().height === 0) {
      closeWindow(window);
      return { skipped: "no layout binding" };
    }
    const result = await ctx.micro(
      (i) => {
        root.style.width = 300 + (i & 7) * 10 + "px";
        target.getBoundingClientRect().height;
        target.offsetTop;
      },
      { ops: 1000 }
    );
    closeWindow(window);
    return result;
  },

  /** A click dispatched to a node 12 levels deep with a listener on every ancestor. */
  async events(ctx) {
    const window = await newWindow(ctx);
    const { document } = window;
    let node = document.body;
    let count = 0;
    const listener = (event) => {
      count += event.eventPhase;
    };
    for (let i = 0; i < 12; i++) {
      const child = document.createElement("div");
      node.appendChild(child);
      node.addEventListener("click", listener);
      node = child;
    }
    node.addEventListener("click", listener);
    const result = await ctx.micro(
      () => {
        node.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
      },
      { ops: 20000 }
    );
    closeWindow(window);
    return { ...result, listenerCalls: count > 0 ? 1 : 0 };
  }
};
