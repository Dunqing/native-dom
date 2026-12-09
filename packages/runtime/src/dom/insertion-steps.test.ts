// HTML insertion steps run for every inserted element, not only the inserted root, on every
// insertion path (Chromium).
import { expect, it } from "vite-plus/test";
import { type Element, type HTMLIFrameElement, type Node, Window } from "../index.js";

const markup =
  '<iframe></iframe><style>p {}</style><link rel="stylesheet" href="data:text/css,p{}">';

const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Records the load events of the iframe, style and link elements under `root`. */
function recordLoads(root: Node, log: string[]): () => void {
  const listener = (event: Event): void => {
    log.push(`${(event.target as Element).localName}:load`);
  };
  root.addEventListener("load", listener, true);
  return () => root.removeEventListener("load", listener, true);
}

/** Runs `insert` with load events recorded, and returns them after a task. */
async function loadsOf(
  insert: (window: Window) => Node,
  setup?: (window: Window) => void
): Promise<string[]> {
  const window = new Window();
  setup?.(window);
  const log: string[] = [];
  const stop = recordLoads(window.document, log);
  const root = insert(window);
  // The initial about:blank document loads synchronously, as the iframe is inserted.
  const iframe = (root as Element).querySelector("iframe") as HTMLIFrameElement | null;
  log.push(`sync:${iframe?.contentWindow ? "frame" : "none"}`);
  await nextTask();
  stop();
  window.close();
  return log;
}

const expected = ["iframe:load", "sync:frame", "style:load", "link:load"];

/** A div holding `markup`, not yet connected. */
function detachedSubtree(window: Window): Element {
  const div = window.document.createElement("div");
  div.innerHTML = markup;
  return div;
}

it("runs the insertion steps of descendants inserted with appendChild and insertBefore", async () => {
  expect(
    await loadsOf((window) => window.document.body.appendChild(detachedSubtree(window)))
  ).toEqual(expected);
  expect(
    await loadsOf((window) =>
      window.document.body.insertBefore(detachedSubtree(window), window.document.body.firstChild)
    )
  ).toEqual(expected);
  // With a mutation observer the insertion takes another path.
  expect(
    await loadsOf(
      (window) => window.document.body.appendChild(detachedSubtree(window)),
      (window) =>
        new window.MutationObserver(() => {}).observe(window.document, {
          subtree: true,
          childList: true
        })
    )
  ).toEqual(expected);
  expect(
    await loadsOf((window) => {
      const div = detachedSubtree(window);
      window.document.body.append(div, "text");
      return div;
    })
  ).toEqual(expected);
});

it("runs the insertion steps of a DocumentFragment's descendants", async () => {
  for (const reference of [false, true]) {
    expect(
      await loadsOf((window) => {
        const { document } = window;
        const fragment = document.createDocumentFragment();
        fragment.append(detachedSubtree(window), document.createElement("span"));
        document.body.append(document.createElement("p"));
        document.body.insertBefore(fragment, reference ? document.body.firstChild : null);
        return document.body;
      })
    ).toEqual(expected);
  }
  // An empty fragment inserts nothing, and runs no steps for the parent's other children.
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = markup;
  await nextTask();
  const log: string[] = [];
  recordLoads(document, log);
  document.body.append(document.createDocumentFragment());
  document.body.insertBefore(document.createDocumentFragment(), document.body.firstChild);
  await nextTask();
  expect(log).toEqual([]);
  window.close();
});

it("runs the insertion steps of elements parsed by innerHTML, outerHTML and insertAdjacentHTML", async () => {
  expect(
    await loadsOf((window) => {
      const div = window.document.body.appendChild(window.document.createElement("div"));
      div.innerHTML = `<section>${markup}</section>`;
      return div;
    })
  ).toEqual(expected);
  expect(
    await loadsOf((window) => {
      const div = window.document.body.appendChild(window.document.createElement("div"));
      div.innerHTML = "<b></b><span></span><i></i>";
      div.children[1]!.outerHTML = `<section>${markup}</section>`;
      return div;
    })
  ).toEqual(expected);
  for (const position of ["beforebegin", "afterbegin", "beforeend", "afterend"] as const) {
    expect(
      await loadsOf((window) => {
        const div = window.document.body.appendChild(window.document.createElement("div"));
        div.innerHTML = "<b></b>";
        div.firstElementChild!.insertAdjacentHTML(position, `<section>${markup}</section>`);
        return div;
      })
    ).toEqual(expected);
  }
  // Parsing into a detached element runs no steps.
  expect(
    await loadsOf((window) => {
      const div = window.document.createElement("div");
      div.innerHTML = markup;
      return div;
    })
  ).toEqual(["sync:none"]);
});

it("runs the insertion steps of shadow trees, after the host and before its children", async () => {
  const window = new Window();
  const { document } = window;
  const log: string[] = [];
  const iframe = (name: string): Element => {
    const element = document.createElement("iframe");
    element.addEventListener("load", () => log.push(name));
    return element;
  };
  const host = document.createElement("div");
  host.append(iframe("light"));
  const root = host.attachShadow({ mode: "open" });
  root.append(iframe("shadow"));
  const section = document.createElement("section");
  section.append(iframe("before"), host);
  document.body.append(section);
  expect(log).toEqual(["before", "shadow", "light"]);
  log.length = 0;
  root.addEventListener("load", () => log.push("in shadow"), true);

  // A connected shadow root's innerHTML runs them too.
  log.length = 0;
  root.innerHTML = markup;
  await nextTask();
  expect(log).toEqual(["in shadow", "in shadow", "in shadow"]);
  window.close();
});

it("runs each element's steps in tree order, each before the next element's", () => {
  const window = new Window();
  const { document } = window;
  const div = document.createElement("div");
  div.innerHTML = "<iframe></iframe><p><iframe></iframe></p>";
  const [first, second] = div.querySelectorAll("iframe") as unknown as HTMLIFrameElement[];
  const log: string[] = [];
  first!.addEventListener("load", () => log.push("first"));
  second!.addEventListener("load", () => log.push("second"));
  document.body.append(div);
  expect(log).toEqual(["first", "second"]);
  window.close();
});

it("applies a meta pragma inserted inside a subtree or parsed by innerHTML", () => {
  const window = new Window();
  const { document } = window;
  const p = document.body.appendChild(document.createElement("p"));
  const div = document.createElement("div");
  div.innerHTML = '<meta http-equiv="content-language" content="de">';
  document.head.append(div);
  expect(p.matches(":lang(de)")).toBe(true);
  div.innerHTML = '<meta http-equiv="content-language" content="fr">';
  expect(p.matches(":lang(fr)")).toBe(true);
  window.close();
});

it("runs the insertion steps of a new window's markup", async () => {
  const log: string[] = [];
  const window = new Window({
    html: `<head><style>p {}</style></head><body><p id="target"></p><div>${markup}</div><meta http-equiv="content-language" content="de"></body>`
  });
  window.document.addEventListener(
    "load",
    (event) => log.push((event.target as Element).localName),
    true
  );
  expect((window as unknown as Record<string, unknown>).target).toBe(
    window.document.getElementById("target")
  );
  expect(window.document.getElementById("target")!.matches(":lang(de)")).toBe(true);
  await nextTask();
  // The iframe's about:blank load fired in the constructor, before a listener could see it.
  expect(log).toEqual(["style", "style", "link"]);
  window.close();
});

it("gives the window no named properties for ids inserted into shadow trees", () => {
  const window = new Window();
  const { document } = window;
  const root = document.body.appendChild(document.createElement("div")).attachShadow({
    mode: "open"
  });
  root.innerHTML = '<div id="parsed"></div>';
  const appended = document.createElement("div");
  appended.id = "appended";
  root.append(appended);
  appended.innerHTML = '<p id="nested"></p>';
  for (const name of ["parsed", "appended", "nested"]) {
    expect(name in window).toBe(false);
  }
  window.close();
});

it("keeps an iframe's frame when moveBefore() moves it, but fires a style element's load", async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<section></section><div><iframe></iframe><style>p {}</style></div>";
  await nextTask();
  const log: string[] = [];
  recordLoads(document, log);
  const div = document.querySelector("div")!;
  document.querySelector("section")!.moveBefore(div, null);
  await nextTask();
  expect(log).toEqual(["style:load"]);
  window.close();
});

it("runs an iframe's synchronous load after the insertion's own bookkeeping", async () => {
  const window = new Window();
  const { document } = window;
  const div = document.body.appendChild(document.createElement("div"));
  const records: string[] = [];
  const names = (nodes: Iterable<Node>): string =>
    [...nodes].map((node) => node.nodeName).join(",");
  new window.MutationObserver((list) => {
    for (const record of list) {
      records.push(`+${names(record.addedNodes)} -${names(record.removedNodes)}`);
    }
  }).observe(div, { childList: true });
  div.addEventListener(
    "load",
    (event) => {
      if ((event.target as Element).localName === "iframe") {
        div.querySelector("b")?.remove();
      }
    },
    true
  );
  div.innerHTML = "<iframe></iframe><b></b>";
  await Promise.resolve();
  // The innerHTML record lists what the parser inserted; the handler's removal comes after.
  expect(records).toEqual(["+IFRAME,B -", "+ -B"]);
  window.close();
});

it("runs link and style steps before an iframe's load, and skips elements its handler removed", () => {
  const window = new Window();
  const { document } = window;
  const p = document.body.appendChild(document.createElement("p"));
  const div = document.createElement("div");
  div.innerHTML =
    '<iframe></iframe><style>p {}</style><meta http-equiv="content-language" content="de">';
  const log: string[] = [];
  div.firstChild!.addEventListener("load", () => {
    log.push(`lang de: ${p.matches(":lang(de)")}`);
    div.innerHTML = "";
  });
  expect(() => document.head.append(div)).not.toThrow();
  expect(log).toEqual(["lang de: false"]);
  // The meta element left before its steps ran.
  expect(p.matches(":lang(de)")).toBe(false);
  window.close();
});

it("applies no meta pragma from a shadow tree", () => {
  const window = new Window();
  const { document } = window;
  const host = document.body.appendChild(document.createElement("div"));
  host.attachShadow({ mode: "open" }).innerHTML =
    '<meta http-equiv="content-language" content="fr">';
  expect(document.body.matches(":lang(fr)")).toBe(false);
  window.close();
});
