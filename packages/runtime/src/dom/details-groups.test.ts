import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

// The runtime's classes don't declare the reflected details and toggle members.
// eslint-disable-next-line typescript/no-explicit-any
type Loose = any;

// Expectations are Chromium 159's (t902 probes): details name groups and the toggle a
// details element the parser or cloning creates open queues.

function setup(html = "") {
  const window = new Window({ html: `<!doctype html><body>${html}</body>` });
  const { document } = window;
  const log: string[] = [];
  document.addEventListener(
    "toggle",
    (event) => {
      const { oldState, newState, target } = event as Loose;
      log.push(`${target.id || "?"} ${oldState}>${newState}`);
    },
    true
  );
  const settle = () => new Promise((resolve) => window.setTimeout(resolve, 20));
  const byId = (id: string) => document.getElementById(id) as Loose;
  const details = (id: string, name: string | null, open: boolean) => {
    const element = document.createElement("details") as Loose;
    element.id = id;
    if (name !== null) element.name = name;
    element.open = open;
    return element;
  };
  return { window, document, log, settle, byId, details };
}

it("closes a group's open details when another member opens, by any attribute path", async () => {
  for (const open of [
    (b: Loose) => (b.open = true),
    (b: Loose) => b.setAttribute("open", ""),
    (b: Loose) => b.toggleAttribute("open"),
    (b: Loose) => b.setAttributeNS(null, "open", ""),
    (b: Loose) => b.setAttributeNode(b.ownerDocument.createAttribute("open")),
    (b: Loose) => (b.querySelector("summary") as Loose).click()
  ]) {
    const { document, log, settle, byId } = setup(
      "<details id=a name=g open><summary>A</summary></details>" +
        "<details id=b name=g><summary>B</summary></details>"
    );
    await settle();
    log.length = 0;
    const records: string[] = [];
    const observer = new document.defaultView!.MutationObserver((list) => {
      for (const record of list) records.push(`${(record.target as Loose).id}:${record.oldValue}`);
    });
    observer.observe(document.body, { attributes: true, subtree: true, attributeOldValue: true });
    open(byId("b"));
    expect([byId("a").open, byId("b").open]).toEqual([false, true]);
    await settle();
    // The opened member's toggle is queued first, then the closed one's.
    expect(log).toEqual(["b closed>open", "a open>closed"]);
    expect(records).toEqual(["b:null", "a:"]);
  }
});

it("groups details by exact name in one tree", async () => {
  const { document, settle, byId, details } = setup(
    "<details id=a name=g open></details><details id=b name=G></details>" +
      '<details id=c name="" open></details><details id=d name=""></details>' +
      "<div id=host></div>"
  );
  byId("b").open = true;
  byId("d").open = true;
  expect([byId("a").open, byId("b").open, byId("c").open, byId("d").open]).toEqual([
    true,
    true,
    true,
    true
  ]);
  // A shadow tree is a group of its own.
  const root = document.getElementById("host")!.attachShadow({ mode: "open" });
  root.innerHTML = "<details name=g></details><details name=g></details>";
  const [x, y] = [...root.querySelectorAll("details")] as Loose[];
  x!.open = true;
  expect([byId("a").open, x!.open]).toEqual([true, true]);
  y!.open = true;
  expect([x!.open, y!.open]).toEqual([false, true]);
  // So is a disconnected tree, and nesting doesn't matter below its root.
  const outer = details("outer", "h", true);
  const inner = details("inner", "h", false);
  document.createElement("div").append(outer);
  outer.append(inner);
  inner.open = true;
  expect([outer.open, inner.open]).toEqual([false, true]);
  await settle();
});

it("closes an open details that joins an open group by a name change", async () => {
  const { log, settle, byId } = setup(
    "<details id=a name=g open></details><details id=b name=h open></details>" +
      "<details id=c open></details>"
  );
  await settle();
  log.length = 0;
  byId("b").name = "g";
  byId("c").setAttribute("name", "g");
  byId("a").setAttribute("name", "g");
  expect([byId("a").open, byId("b").open, byId("c").open]).toEqual([true, false, false]);
  await settle();
  expect(log).toEqual(["b open>closed", "c open>closed"]);
});

it("closes an inserted open details whose group is open, the first of several staying open", async () => {
  for (const observed of [false, true]) {
    const { window, document, log, settle, byId, details } = setup(
      "<details id=a name=g open></details><div id=c></div><span id=s></span>"
    );
    if (observed) {
      new window.MutationObserver(() => {}).observe(document, { subtree: true, childList: true });
    }
    const body = document.body;
    const k = details("k", "g", true);
    const subtree = document.createElement("div");
    const k2 = details("k2", "g", true);
    subtree.append(details("k1", "g", false), k2);
    const x = details("x", "x", true);
    const y = details("y", "x", true);
    const fragment = document.createDocumentFragment();
    const f1 = details("f1", "f", true);
    const f2 = details("f2", "f", false);
    fragment.append(f1, f2);
    f2.open = true;
    const r = details("r", "g", true);
    await settle();
    log.length = 0;
    body.append(k);
    body.insertBefore(subtree, byId("c"));
    byId("c").append(x, y);
    body.appendChild(fragment);
    body.replaceChild(r, document.getElementById("s")!);
    expect([byId("a").open, k.open, k2.open, x.open, y.open, f1.open, f2.open, r.open]).toEqual([
      true,
      false,
      false,
      true,
      false,
      false,
      true,
      false
    ]);
    // Moving a member within its tree changes nothing.
    byId("c").append(byId("a"));
    expect(byId("a").open).toBe(true);
    await settle();
    expect(log).toEqual(["k open>closed", "k2 open>closed", "y open>closed", "r open>closed"]);
  }
});

it("closes an inserted details for an open member deeper in the same node", async () => {
  const { document, log, settle, details } = setup();
  // Nested open members: a details that is a disconnected tree's root isn't in its
  // descendants' groups, as in Chromium, so neither closes here.
  const o = details("o", "g", true);
  const i = details("i", "g", true);
  o.append(i);
  expect([o.open, i.open]).toEqual([true, true]);
  const copy = o.cloneNode(true);
  expect([copy.open, copy.firstChild.open]).toEqual([true, true]);
  // A descendant's group leaves the root out, the root's group doesn't.
  const later = details("l", "g", false);
  o.append(later);
  later.open = true;
  expect([o.open, i.open, later.open]).toEqual([true, false, true]);
  later.remove();
  i.open = true;
  // The insertion steps of o see i, inserted with it, so o closes and i stays open, also
  // when o comes before another node with an open member.
  const p = details("p", "g", true);
  await settle();
  log.length = 0;
  document.body.append(o, p);
  expect([o.open, i.open, p.open]).toEqual([false, true, false]);
  await settle();
  expect(log).toEqual(["o open>closed", "p open>closed"]);
});

it("closes an open details adopted into an open group", () => {
  const { window, document, byId } = setup("<details id=a name=g open></details>");
  const other = new window.DOMParser().parseFromString(
    "<details id=b name=g open></details>",
    "text/html"
  );
  const b = other.getElementById("b") as Loose;
  document.body.append(b);
  expect([byId("a").open, b.open]).toEqual([true, false]);
});

it("queues closed>open for details the parser or cloning creates open, then applies groups", async () => {
  const { window, document, log, settle, byId } = setup("<details id=a name=g open></details>");
  await settle();
  log.length = 0;
  const container = document.createElement("div");
  container.innerHTML = "<details id=p open></details>";
  const fragment = document
    .createRange()
    .createContextualFragment(
      "<details id=q name=f open></details><details id=r name=f open></details>"
    );
  const parsed = new window.DOMParser().parseFromString(
    "<details id=d1 name=g open></details><details id=d2 name=g open></details>",
    "text/html"
  );
  const clone = byId("a").cloneNode(true) as Loose;
  clone.id = "clone";
  const imported = document.importNode(parsed.getElementById("d1")!, true) as Loose;
  imported.id = "imported";
  expect([(fragment.lastChild as Loose).open, clone.open]).toEqual([false, true]);
  expect([
    parsed.getElementById("d1")!.hasAttribute("open"),
    parsed.getElementById("d2")!.hasAttribute("open")
  ]).toEqual([true, false]);
  // The clone is connected when its toggle fires, so the document's listener logs it.
  for (const element of [
    container.firstChild,
    fragment.firstChild,
    fragment.lastChild,
    imported
  ] as Loose[]) {
    element.addEventListener("toggle", (event: Loose) => {
      const { oldState, newState } = event as Loose;
      log.push(`${(element as Loose).id} ${oldState}>${newState}`);
    });
  }
  for (const id of ["d1", "d2"]) {
    parsed.getElementById(id)!.addEventListener("toggle", (event) => {
      const { oldState, newState } = event as Loose;
      log.push(`${id} ${oldState}>${newState}`);
    });
  }
  // Inserting the clone into the group closes it again.
  document.body.append(clone);
  expect(clone.open).toBe(false);
  await settle();
  expect(log).toEqual([
    "p closed>open",
    "q closed>open",
    "r closed>closed",
    "d1 closed>open",
    "d2 closed>closed",
    "imported closed>open",
    "clone closed>closed"
  ]);
});

it("keeps a tree's open member over parsed ones, closing those in Chromium's order", async () => {
  const { log, settle, byId, document } = setup(
    "<details id=a name=g open></details><div id=c></div>"
  );
  await settle();
  log.length = 0;
  byId("a").insertAdjacentHTML(
    "afterend",
    "<details id=b name=g open></details><details id=d name=g open></details>"
  );
  document.getElementById("c")!.innerHTML = "<details id=e name=g open></details>";
  expect([byId("a").open, byId("b").open, byId("d").open, byId("e").open]).toEqual([
    true,
    false,
    false,
    false
  ]);
  await settle();
  // d closed in the fragment, before the fragment's insertion closed b.
  expect(log).toEqual(["d closed>closed", "b closed>closed", "e closed>closed"]);
});

it("applies groups to a window's initial markup and fires its toggles", async () => {
  const { log, settle, byId } = setup(
    "<details id=a name=g open></details><details id=b name=g open></details>"
  );
  expect([byId("a").open, byId("b").open]).toEqual([true, false]);
  await settle();
  expect(log).toEqual(["a closed>open", "b closed>closed"]);
});

it("queues toggles for open details in cloned template contents", async () => {
  const { document, settle } = setup("<template id=t><details open></details></template>");
  const template = document.getElementById("t") as Loose;
  const log: string[] = [];
  for (const copy of [
    template.content.cloneNode(true),
    document.importNode(template.content, true)
  ] as Loose[]) {
    copy.firstChild.addEventListener("toggle", (event: Loose) => {
      log.push(`${(event as Loose).oldState}>${(event as Loose).newState}`);
    });
  }
  await settle();
  expect(log).toEqual(["closed>open", "closed>open"]);
});

it("leaves documents without details unflagged", () => {
  const { window, document } = setup("<div><p>text</p></div>");
  const div = document.createElement("div");
  div.innerHTML = "<span>x</span>";
  document.body.append(div.cloneNode(true));
  new window.DOMParser().parseFromString("<p>x</p>", "text/html");
  expect((document as unknown as { _detailsFlags: number })._detailsFlags).toBe(0);
});

it("applies groups to template contents moved into the document", () => {
  // No whitespace before `name`, which the parser still reads as the attribute.
  const { document } = setup(
    "<template id=t1><details/name=g id=a open></details></template>" +
      '<template id=t2><details id="b"name=g open></details></template>'
  );
  const byId = (id: string) => document.getElementById(id) as Loose;
  document.body.append(byId("t1").content);
  document.body.append(byId("t2").content);
  expect([byId("a").open, byId("b").open]).toEqual([true, false]);
});

it("applies groups to the contents of templates imported from another document", () => {
  const { window, document } = setup("<div id=c></div>");
  const other = new window.DOMParser().parseFromString(
    "<template id=t><details name=h open></details></template>",
    "text/html"
  );
  const container = document.getElementById("c") as Loose;
  for (let i = 0; i < 2; i++) {
    container.append((document.importNode(other.getElementById("t")!, true) as Loose).content);
  }
  expect([...container.children].map((details: Loose) => details.open)).toEqual([true, false]);
});

it("finds group members without the page's querySelectorAll or getRootNode", () => {
  const { window, document, byId } = setup(
    "<details id=a name=g open></details><details id=b name=g></details>"
  );
  const prototypes = [window.Element.prototype, window.Document.prototype, window.Node.prototype];
  const saved = prototypes.map((prototype) => ({
    prototype,
    querySelectorAll: Object.getOwnPropertyDescriptor(prototype, "querySelectorAll"),
    getRootNode: Object.getOwnPropertyDescriptor(prototype, "getRootNode")
  }));
  let calls = 0;
  for (const { prototype } of saved) {
    for (const method of ["querySelectorAll", "getRootNode"]) {
      if (Object.getOwnPropertyDescriptor(prototype, method)) {
        Object.defineProperty(prototype, method, {
          configurable: true,
          writable: true,
          value: () => {
            calls++;
            throw new Error("page override");
          }
        });
      }
    }
  }
  try {
    byId("b").open = true;
    const clone = byId("b").cloneNode(true) as Loose;
    document.body.append(clone);
    expect([byId("a").open, byId("b").open, clone.open, calls]).toEqual([false, true, false, 0]);
  } finally {
    for (const { prototype, querySelectorAll, getRootNode } of saved) {
      if (querySelectorAll) Object.defineProperty(prototype, "querySelectorAll", querySelectorAll);
      if (getRootNode) Object.defineProperty(prototype, "getRootNode", getRootNode);
    }
  }
});

it("doesn't construct parsed custom elements early when the markup holds details", () => {
  const { window, document } = setup("<div id=c><x-old></x-old></div>");
  const order: string[] = [];
  window.customElements.define(
    "x-old",
    class extends window.HTMLElement {
      disconnectedCallback() {
        order.push("old disconnected");
      }
    }
  );
  window.customElements.define(
    "x-new",
    class extends window.HTMLElement {
      constructor() {
        super();
        order.push("new constructed");
      }
    }
  );
  document.getElementById("c")!.innerHTML = "<x-new></x-new><details open></details>";
  // As without the details: the parsed element is upgraded after the old one leaves.
  expect(order).toEqual(["old disconnected", "new constructed"]);
});
