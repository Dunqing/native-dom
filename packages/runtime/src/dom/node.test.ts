import { describe, expect, it } from "vite-plus/test";
import {
  Comment,
  DocumentFragment,
  Element,
  HTMLElement,
  HTMLMediaElement,
  HTMLTableElement,
  HTMLTemplateElement,
  HTMLTrackElement,
  Text,
  Window
} from "../index.js";
import { getRuntimeStats, resetRuntimeStats } from "../stats.js";

it("adopts nodes into the target document", () => {
  const sourceWindow = new Window();
  const targetWindow = new Window();
  const section = sourceWindow.document.createElement("section");

  section.innerHTML = "<span>Moved</span>";
  sourceWindow.document.body.appendChild(section);

  const adopted = targetWindow.document.adoptNode(section);
  targetWindow.document.body.appendChild(adopted);

  expect(adopted).toBe(section);
  expect(adopted.firstElementChild).toBe(section.firstElementChild);
  expect(adopted.ownerDocument).toBe(targetWindow.document);
  expect(adopted.firstElementChild?.ownerDocument).toBe(targetWindow.document);
  expect(adopted.outerHTML).toBe("<section><span>Moved</span></section>");
  expect(sourceWindow.document.querySelector("section")).toBeNull();
  expect(targetWindow.document.body.innerHTML).toBe("<section><span>Moved</span></section>");
});

it("adopts nodes during cross-document insertion without changing identity", () => {
  const sourceWindow = new Window();
  const targetWindow = new Window();
  const button = sourceWindow.document.createElement("button");
  const label = sourceWindow.document.createElement("span");

  button.append(label);
  sourceWindow.document.body.append(button);
  targetWindow.document.body.append(button);

  expect(button.ownerDocument).toBe(targetWindow.document);
  expect(label.ownerDocument).toBe(targetWindow.document);
  expect(targetWindow.document.querySelector("button")).toBe(button);
  expect(targetWindow.document.querySelector("span")).toBe(label);
  expect(sourceWindow.document.querySelector("button")).toBeNull();
});

it("identifies wrappers as DOM host objects", () => {
  const window = new Window();

  expect(Object.prototype.toString.call(window.document.body)).toBe("[object HTMLBodyElement]");
  expect(Object.prototype.toString.call(window.document)).toBe("[object Document]");
  expect(Object.prototype.toString.call(window)).toBe("[object Window]");
});

it("keeps internal fields out of own enumerable keys, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    '<div id="a">t<!--c--><style></style><link rel="stylesheet"><svg><style></style></svg></div>';
  const div = document.getElementById("a")!;
  const host = document.createElement("span");
  host.setAttribute("title", "pending");
  const shadow = document.createElement("section").attachShadow({ mode: "open" });
  const nodes = [
    div,
    host,
    shadow,
    document.documentElement,
    document.createDocumentFragment(),
    document.implementation.createDocumentType("html", "", ""),
    ...div.childNodes,
    div.querySelector("svg style")!,
    document.createElement("video"),
    document.createElement("audio"),
    document.createElement("track")
  ];

  // Chromium: a document's only own member is the [LegacyUnforgeable] location.
  for (const doc of [
    document,
    document.implementation.createHTMLDocument("t"),
    new window.DOMParser().parseFromString("<a/>", "application/xml")
  ]) {
    expect(Object.keys(doc)).toEqual(["location"]);
  }
  for (const node of nodes) {
    expect(Object.keys(node)).toEqual([]);
  }
  // A JSON.stringify over a tree used to reach the document and its cycles.
  expect(JSON.stringify(div)).toBe("{}");
  expect(JSON.stringify({ node: div, parent: div.parentNode })).toBe('{"node":{},"parent":{}}');
  expect(document.defaultView).toBe(window);
  expect(new Proxy(document, {}).defaultView).toBe(window);
  expect((document.createElement("video") as HTMLMediaElement).HAVE_ENOUGH_DATA).toBe(4);
  expect((document.createElement("track") as HTMLTrackElement).ERROR).toBe(3);
});

it("supports structural child and sibling APIs", () => {
  const window = new Window();
  const list = window.document.createElement("ul");
  const first = window.document.createElement("li");
  const second = window.document.createElement("li");
  const inserted = window.document.createElement("li");
  const replacement = window.document.createElement("li");
  const text = window.document.createTextNode("text");

  first.id = "first";
  second.id = "second";
  inserted.id = "inserted";
  replacement.id = "replacement";

  list.appendChild(first);
  list.appendChild(second);
  list.insertBefore(inserted, second);
  list.appendChild(text);

  expect(list.firstChild).toBe(first);
  expect(list.lastChild).toBe(text);
  expect(first.nextSibling).toBe(inserted);
  expect(inserted.previousSibling).toBe(first);
  expect([...list.childNodes]).toEqual([first, inserted, second, text]);
  expect([...list.children]).toEqual([first, inserted, second]);
  expect(list.childElementCount).toBe(3);
  expect(list.firstElementChild).toBe(first);
  expect(list.lastElementChild).toBe(second);
  expect(first.nextElementSibling).toBe(inserted);
  expect(second.previousElementSibling).toBe(inserted);
  expect(text.previousElementSibling).toBe(second);
  expect(first.previousElementSibling).toBeNull();

  expect(list.replaceChild(replacement, inserted)).toBe(inserted);
  expect(inserted.parentNode).toBeNull();
  expect([...list.children]).toEqual([first, replacement, second]);

  expect(list.removeChild(first)).toBe(first);
  expect(first.parentNode).toBeNull();
  expect(list.firstChild).toBe(replacement);
  expect(replacement.previousSibling).toBeNull();
});

it("supports parent and child node convenience mutations", () => {
  const window = new Window();
  const host = window.document.createElement("div");
  const first = window.document.createElement("span");
  const middle = window.document.createElement("strong");
  const last = window.document.createElement("em");

  first.textContent = "first";
  middle.textContent = "middle";
  last.textContent = "last";

  host.append(first, " text");
  host.prepend("start ");
  first.after(middle, " after");
  middle.before(" before ");
  middle.replaceWith(last);

  expect(host.innerHTML).toBe("start <span>first</span> before <em>last</em> after text");

  last.replaceWith("done");
  expect(host.textContent).toBe("start first before done after text");
});

it("batches variadic append and replaceChildren through native operations", () => {
  resetRuntimeStats(true);
  try {
    const window = new Window();
    const host = window.document.createElement("div");
    const first = window.document.createElement("span");
    const second = window.document.createElement("em");

    first.textContent = "A";
    second.textContent = "B";
    host.append(first, ":", second);
    window.document.body.appendChild(host);

    const replacement = window.document.createElement("strong");
    replacement.textContent = "C";
    host.replaceChildren("R", replacement);

    expect(host.innerHTML).toBe("R<strong>C</strong>");
    const stats = getRuntimeStats();
    expect(stats.nativeCalls.appendChildren).toBe(1);
    expect(stats.nativeCalls.replaceChildren).toBe(1);
  } finally {
    resetRuntimeStats(false);
  }
});

it("supports cloneNode and replaceChildren", () => {
  const window = new Window("<article id='card'><span>Hello</span><!--note--></article>");
  const card = window.document.getElementById("card") as HTMLElement;
  const shallow = card.cloneNode() as HTMLElement;
  const deep = card.cloneNode(true) as HTMLElement;

  expect(shallow).toBeInstanceOf(HTMLElement);
  expect(shallow.parentNode).toBeNull();
  expect(shallow.id).toBe("card");
  expect(shallow.innerHTML).toBe("");
  expect(deep.innerHTML).toBe("<span>Hello</span><!--note-->");

  card.replaceChildren("Before ", deep, " After");

  expect(card.textContent).toBe("Before Hello After");
  expect(card.innerHTML).toBe(
    'Before <article id="card"><span>Hello</span><!--note--></article> After'
  );
});

it("supports node comparison, root, and normalization helpers", () => {
  const window = new Window(
    "<main id='root'><p data-x='1'>A<!--note--></p><p id='next'>B</p></main>"
  );
  const root = window.document.getElementById("root") as HTMLElement;
  const first = root.firstElementChild as HTMLElement;
  const second = window.document.getElementById("next") as HTMLElement;
  const equalClone = root.cloneNode(true);
  const changedClone = root.cloneNode(true) as HTMLElement;
  const host = window.document.createElement("div");

  changedClone.firstElementChild?.setAttribute("data-x", "2");
  host.append(
    window.document.createTextNode("a"),
    window.document.createTextNode(""),
    window.document.createTextNode("b"),
    window.document.createElement("span")
  );
  host.normalize();

  expect(window.document.ownerDocument).toBeNull();
  expect(root.ownerDocument).toBe(window.document);
  expect(root.hasChildNodes()).toBe(true);
  expect(root.getRootNode()).toBe(window.document);
  expect(root.isSameNode(root)).toBe(true);
  expect(root.isSameNode(equalClone)).toBe(false);
  expect(root.isEqualNode(equalClone)).toBe(true);
  expect(root.isEqualNode(changedClone)).toBe(false);
  expect(root.compareDocumentPosition(first)).toBe(
    window.Node.DOCUMENT_POSITION_FOLLOWING | window.Node.DOCUMENT_POSITION_CONTAINED_BY
  );
  expect(first.compareDocumentPosition(root)).toBe(
    window.Node.DOCUMENT_POSITION_PRECEDING | window.Node.DOCUMENT_POSITION_CONTAINS
  );
  expect(first.compareDocumentPosition(second)).toBe(window.Node.DOCUMENT_POSITION_FOLLOWING);
  expect(second.compareDocumentPosition(first)).toBe(window.Node.DOCUMENT_POSITION_PRECEDING);
  expect(root.compareDocumentPosition(new Window().document.createElement("detached"))).toBe(
    window.Node.DOCUMENT_POSITION_DISCONNECTED |
      window.Node.DOCUMENT_POSITION_FOLLOWING |
      window.Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC
  );
  expect([...host.childNodes].map((node) => `${node.nodeName}:${node.nodeValue ?? ""}`)).toEqual([
    "#text:ab",
    "SPAN:"
  ]);
});

it("imports nodes into the target document", () => {
  const window = new Window();
  const sourceWindow = new Window("<article id='card' data-kind='demo'>Hello<!--note--></article>");
  const source = sourceWindow.document.getElementById("card") as HTMLElement;
  const shallow = window.document.importNode(source) as HTMLElement;
  const deep = window.document.importNode(source, true) as HTMLElement;

  expect(shallow.ownerDocument).toBe(window.document);
  expect(shallow.outerHTML).toBe('<article id="card" data-kind="demo"></article>');
  expect(deep.ownerDocument).toBe(window.document);
  expect(deep.outerHTML).toBe('<article id="card" data-kind="demo">Hello<!--note--></article>');
  expect(deep.isEqualNode(source)).toBe(true);
});

it("constructs text, comments, and fragments from the active document", () => {
  const window = new Window();
  const hadDocument = "document" in globalThis;
  const previousDocument = (globalThis as { document?: unknown }).document;
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: window.document
  });

  try {
    const fragment = new DocumentFragment();
    fragment.appendChild(new Text("Hello"));
    fragment.appendChild(new Comment("note"));

    expect(fragment.ownerDocument).toBe(window.document);
    expect(fragment.textContent).toBe("Hello");
    expect(fragment.lastChild?.nodeType).toBe(window.Node.COMMENT_NODE);
  } finally {
    if (hadDocument) {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        writable: true,
        value: previousDocument
      });
    } else {
      Reflect.deleteProperty(globalThis, "document");
    }
  }
});

it("imports nodes inserted from another document", () => {
  const window = new Window("<main></main>");
  const otherWindow = new Window("<section><p>External</p></section>");
  const main = window.document.querySelector("main") as HTMLElement;
  const external = otherWindow.document.querySelector("section") as HTMLElement;

  const inserted = main.appendChild(external);

  expect(inserted.ownerDocument).toBe(window.document);
  expect(main.innerHTML).toBe("<section><p>External</p></section>");
});

it("rejects documents as children without changing either document", () => {
  const window = new Window("<main><p>Kept</p></main>");
  const otherWindow = new Window("<section>External</section>");
  const { document } = window;
  const other = otherWindow.document;
  const main = document.querySelector("main") as HTMLElement;
  const kept = main.firstElementChild as HTMLElement;
  const errorFrom = (insert: () => unknown): unknown => {
    try {
      insert();
    } catch (error) {
      return error;
    }
    return null;
  };

  for (const insert of [
    () => main.appendChild(other),
    () => main.insertBefore(other, kept),
    () => main.replaceChild(other, kept),
    () => main.append("text", other),
    () => main.prepend(other),
    () => main.replaceChildren(other),
    () => kept.before(other),
    () => kept.after(other),
    () => kept.replaceWith(other),
    () => main.appendChild(document),
    () => document.createDocumentFragment().appendChild(document)
  ]) {
    const error = errorFrom(insert);
    expect(error).toBeInstanceOf(window.DOMException);
    expect((error as DOMException).name).toBe("HierarchyRequestError");
  }

  expect(main.innerHTML).toBe("<p>Kept</p>");
  expect(document.body.firstElementChild).toBe(main);
  expect(other.body.innerHTML).toBe("<section>External</section>");
  expect(other.querySelector("section")?.ownerDocument).toBe(other);
  expect(other.createElement("div").ownerDocument).toBe(other);
});

it("removes nodes internally without calling a patched removeChild() or remove()", () => {
  const window = new Window(
    "<div id='a'><b>x</b></div><table><caption>c</caption><tr><td>1</td></tr></table>" +
      "<select><option>1</option><option>2</option></select>"
  );
  const { document } = window;
  const calls: string[] = [];
  const nodeProto = Object.getPrototypeOf(Element.prototype) as {
    removeChild: (child: unknown) => unknown;
    insertBefore: (child: unknown, reference: unknown) => unknown;
  };
  const originalRemoveChild = nodeProto.removeChild;
  const originalInsertBefore = nodeProto.insertBefore;
  const originalRemove = Element.prototype.remove;
  // Preact's tests patch these to log the DOM operations a render makes.
  nodeProto.removeChild = function (this: unknown, child: unknown) {
    calls.push("removeChild");
    return originalRemoveChild.call(this, child);
  };
  Element.prototype.remove = function (this: Element) {
    calls.push("remove");
    originalRemove.call(this);
  };
  const observer = new window.MutationObserver(() => {});
  try {
    const div = document.getElementById("a")!;
    div.firstElementChild!.remove();
    calls.length = 0;
    div.innerHTML = "<i>1</i><i>2</i>";
    div.textContent = "y";
    div.replaceChild(document.createElement("u"), div.firstChild!);
    div.replaceChildren(document.createElement("s"));
    observer.observe(document.body, { childList: true, subtree: true });
    div.replaceChildren("z", document.createElement("s"));
    div.replaceChild(document.createElement("u"), div.firstChild!);
    div.textContent = "";
    div.append("p", "", "q");
    div.normalize();
    div.append(document.createElement("i"));
    const range = document.createRange();
    range.selectNodeContents(div);
    range.deleteContents();
    div.append(document.createElement("i"));
    div.firstElementChild!.outerHTML = "<em></em>";
    const table = document.querySelector("table") as HTMLTableElement;
    table.deleteCaption();
    table.deleteRow(0);
    const select = document.querySelector("select") as unknown as {
      remove(index?: number): void;
    };
    select.remove(0);
    select.remove();
    div.append(document.createElement("i"), document.createElement("b"));
    // moveBefore() doesn't call insertBefore() either.
    nodeProto.insertBefore = function (this: unknown, child: unknown, reference: unknown) {
      calls.push("insertBefore");
      return originalInsertBefore.call(this, child, reference);
    };
    div.moveBefore(div.lastChild!, div.firstChild);
    nodeProto.insertBefore = originalInsertBefore;
    expect(div.innerHTML).toBe("<b></b><em></em><i></i>");
    document.adoptNode(div);
    expect(calls).toEqual([]);
    expect(document.body.innerHTML).toBe("<table><tbody></tbody></table>");
    div.remove();
    document.body.removeChild(table);
    expect(calls).toEqual(["remove", "removeChild"]);
  } finally {
    observer.disconnect();
    nodeProto.removeChild = originalRemoveChild;
    nodeProto.insertBefore = originalInsertBefore;
    Element.prototype.remove = originalRemove;
  }
});

it("inserts nodes internally without calling a patched insertBefore() or appendChild()", () => {
  const window = new Window(
    "<div id='a'><b>x</b></div><p id='t'>text</p><table><tr><td>1</td></tr></table>" +
      "<select><option>1</option></select>"
  );
  const { document } = window;
  const calls: string[] = [];
  type Patchable = Record<string, (this: unknown, ...args: unknown[]) => unknown>;
  const nodeProto = Object.getPrototypeOf(Element.prototype) as Patchable;
  const elementProto = Element.prototype as unknown as Patchable;
  const patched = [
    [nodeProto, "insertBefore"],
    [nodeProto, "appendChild"],
    [nodeProto, "replaceChild"],
    [elementProto, "append"],
    [elementProto, "prepend"]
  ] as const;
  const originals = patched.map(([proto, name]) => proto[name]!);
  // Preact's tests patch these to log the DOM operations a render makes.
  patched.forEach(([proto, name], index) => {
    proto[name] = function (this: unknown, ...args: unknown[]) {
      calls.push(name);
      return originals[index]!.apply(this, args);
    };
  });
  window.customElements.define("x-item", class extends window.HTMLElement {});
  const observer = new window.MutationObserver(() => {});
  try {
    const div = document.getElementById("a")!;
    const run = () => {
      div.innerHTML = "<b>x</b>";
      const b = div.firstChild as Element;
      b.before("1", document.createElement("x-item"));
      b.after(document.createElement("i"));
      b.replaceWith(document.createElement("u"), "2");
      div.firstElementChild!.replaceWith(document.createElement("s"));
      div.replaceChildren("z", document.createElement("s"));
      div.textContent = "y";
      div.insertAdjacentElement("afterbegin", document.createElement("em"));
      div.insertAdjacentHTML("beforeend", "<q></q>");
      div.insertAdjacentText("beforeend", "t");
      div.firstElementChild!.outerHTML = "<em>o</em>";
      (document.getElementById("t")!.firstChild as Text).splitText(2);
      const range = document.createRange();
      range.selectNodeContents(div);
      range.cloneContents();
      range.insertNode(document.createElement("wbr"));
      range.surroundContents(document.createElement("span"));
      range.extractContents();
      div.cloneNode(true);
      document.importNode(div, true);
      const table = document.querySelector("table") as HTMLTableElement;
      table.createCaption();
      table.createTHead();
      table.insertRow(-1).insertCell(0);
      table.deleteCaption();
      table.deleteTHead();
      const select = document.querySelector("select") as unknown as {
        add(element: unknown): void;
        options: unknown[];
      };
      select.add(document.createElement("option"));
      select.options[3] = document.createElement("option");
      const moved = div.insertAdjacentElement("beforeend", document.createElement("i"))!;
      div.moveBefore(moved, div.firstChild);
    };
    run();
    observer.observe(document.body, { childList: true, subtree: true });
    run();
    expect(calls).toEqual([]);
    div.prepend("a");
    div.append("b");
    div.appendChild(document.createElement("i"));
    div.insertBefore(document.createElement("i"), div.firstChild);
    div.replaceChild(document.createElement("i"), div.firstChild!);
    expect(calls).toEqual(["prepend", "append", "appendChild", "insertBefore", "replaceChild"]);
    expect(() => div.insertAdjacentElement("afterbegin", "x" as never)).toThrow(TypeError);
    expect(() =>
      (document.querySelector("select") as unknown as { add(element: unknown): void }).add("x")
    ).toThrow(TypeError);
  } finally {
    observer.disconnect();
    patched.forEach(([proto, name], index) => {
      proto[name] = originals[index]!;
    });
  }
});

it("invalidates cached text content after tree and character mutations", () => {
  const window = new Window("<main><p>Hello</p></main>");
  const main = window.document.querySelector("main") as HTMLElement;
  const paragraph = main.firstChild as HTMLElement;

  expect(main.textContent).toBe("Hello");
  paragraph.textContent = "Updated";
  expect(main.textContent).toBe("Updated");
  main.appendChild(window.document.createTextNode(" Tail"));
  expect(main.textContent).toBe("Updated Tail");
});

describe("moveBefore", () => {
  it("moves a node within its root and keeps focus", () => {
    const window = new Window("<div id=a><button id=b></button></div><div id=c><p></p></div>");
    const { document } = window;
    const button = document.getElementById("b")!;
    const target = document.getElementById("c")!;
    button.focus();
    const events: string[] = [];
    button.addEventListener("blur", () => events.push("blur"));
    target.moveBefore(button, target.firstChild);
    expect(button.parentNode).toBe(target);
    expect(target.firstChild).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(events).toEqual([]);
    target.moveBefore(button, null);
    expect(target.lastChild).toBe(button);
  });

  it("throws for nodes from another root and for bad reference children", () => {
    const { document } = new Window("<!doctype html><div id=a></div><div id=b></div>");
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    const detached = document.createElement("span");
    expect(() => a.moveBefore(detached, null)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
    expect(() => a.moveBefore(b, b)).toThrow(expect.objectContaining({ name: "NotFoundError" }));
    expect(() => a.moveBefore(document.body, null)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
    expect(() => a.moveBefore(document.doctype!, null)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
  });

  it("runs connectedMoveCallback instead of disconnecting custom elements", () => {
    const window = new Window("<div id=a></div><div id=b></div>");
    const calls: string[] = [];
    class Moving extends window.HTMLElement {
      connectedCallback() {
        calls.push("connected");
      }
      disconnectedCallback() {
        calls.push("disconnected");
      }
      connectedMoveCallback() {
        calls.push("moved");
      }
    }
    class Plain extends window.HTMLElement {
      connectedCallback() {
        calls.push("plain connected");
      }
      disconnectedCallback() {
        calls.push("plain disconnected");
      }
    }
    window.customElements.define("x-moving", Moving);
    window.customElements.define("x-plain", Plain);
    const { document } = window;
    const moving = document.createElement("x-moving");
    const plain = document.createElement("x-plain");
    document.getElementById("a")!.append(moving, plain);
    calls.length = 0;
    const b = document.getElementById("b")!;
    b.moveBefore(moving, null);
    b.moveBefore(plain, null);
    expect(calls).toEqual(["moved", "plain disconnected", "plain connected"]);
  });
});

describe("DOM Standard details", () => {
  it("orders disconnected nodes consistently in compareDocumentPosition", () => {
    const { document } = new Window();
    const detached = document.createElement("div");
    const other = document.implementation.createHTMLDocument("").body;
    // DISCONNECTED (1) with PRECEDING (2) one way and FOLLOWING (4) the other.
    for (const node of [detached, other]) {
      const forward = document.body.compareDocumentPosition(node);
      const backward = node.compareDocumentPosition(document.body);
      expect(forward & 1).toBe(1);
      expect(forward & 6).toBe((backward & 6) === 2 ? 4 : 2);
    }
  });

  it("reports collection indices as own properties", () => {
    const { document } = new Window();
    document.body.innerHTML = "<p></p>";
    expect(Object.prototype.hasOwnProperty.call(document.body.childNodes, 0)).toBe(true);
    expect(document.body.childNodes.hasOwnProperty(0)).toBe(true);
    expect(document.getElementsByTagName("p").hasOwnProperty(1)).toBe(false);
  });

  it("inserts next to the first sibling that is not among the nodes", () => {
    const { document } = new Window();
    document.body.innerHTML = "<!--c--><x></x><y></y>";
    const [comment, x, y] = document.body.childNodes;
    comment.after(y, x);
    expect(document.body.innerHTML).toBe("<!--c--><y></y><x></x>");
    x.replaceWith(x, "t");
    expect(document.body.innerHTML).toBe("<!--c--><y></y><x></x>t");
  });

  it("returns live HTMLCollections that are not NodeLists", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "<p></p>";
    const paragraphs = document.getElementsByTagName("p");
    expect(paragraphs).toBeInstanceOf(window.HTMLCollection);
    expect(paragraphs).not.toBeInstanceOf(window.NodeList);
    expect(document.body.childNodes).not.toBeInstanceOf(window.HTMLCollection);
    expect(Object.prototype.toString.call(paragraphs)).toBe("[object HTMLCollection]");
    document.body.append(document.createElement("p"));
    expect(paragraphs.length).toBe(2);
    const svg = document.body.appendChild(
      document.createElementNS("http://www.w3.org/2000/svg", "foreignObject")
    );
    expect([...document.getElementsByTagName("foreignObject")]).toEqual([svg]);
    expect(document.getElementsByTagName("foreignobject").length).toBe(0);
    expect(document.getElementsByTagNameNS("http://www.w3.org/2000/svg", "*").length).toBe(1);
  });

  it("looks up namespaces and converts append() arguments to strings", () => {
    const { document } = new Window();
    const element = document.createElementNS("urn:a", "a:x");
    element.setAttributeNS("http://www.w3.org/2000/xmlns/", "xmlns:b", "urn:b");
    expect(element.lookupNamespaceURI("a")).toBe("urn:a");
    expect(element.lookupPrefix("urn:b")).toBe("b");
    expect(element.isDefaultNamespace(null)).toBe(true);
    element.append(null as unknown as string, 1 as unknown as string);
    expect(element.textContent).toBe("null1");
    expect(document.textContent).toBeNull();
  });

  it("reports compatMode from the doctype and converts CharacterData arguments", () => {
    const { document, DOMParser, Comment } = new Window();
    const parser = new DOMParser();
    expect(parser.parseFromString("<p>", "text/html").compatMode).toBe("BackCompat");
    expect(parser.parseFromString("<!doctype html>", "text/html").compatMode).toBe("CSS1Compat");
    expect(document.implementation.createHTMLDocument("").compatMode).toBe("CSS1Compat");

    const text = document.createTextNode("abc");
    text.data = null as unknown as string;
    expect(text.data).toBe("");
    expect(new Comment(null as unknown as string).data).toBe("null");
    text.data = "abc";
    text.deleteData(1, -1);
    expect(text.data).toBe("a");
    expect(document.createProcessingInstruction("t", "d").textContent).toBe("d");
  });
});

describe("insertion of childless nodes", () => {
  // A node with no children, shadow root or template contents skips the ancestor check.
  it("still rejects a childless shadow host inserted into its own shadow tree", () => {
    const { document } = new Window("<!doctype html><body>");
    const hierarchy = expect.objectContaining({ name: "HierarchyRequestError" });
    for (const mode of ["open", "closed"] as const) {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = host.attachShadow({ mode });
      expect(() => root.appendChild(host)).toThrow(hierarchy);
      const inner = document.createElement("span");
      root.appendChild(inner);
      expect(() => inner.appendChild(host)).toThrow(hierarchy);
      expect(host.parentNode).toBe(document.body);
    }
    const leaf = document.createElement("i");
    expect(() => leaf.appendChild(leaf)).toThrow(hierarchy);
  });

  it("inserts leaves at any depth and rejects the top of a deep chain", () => {
    const { document } = new Window("<!doctype html><body>");
    let parent: Element = document.body;
    for (let i = 0; i < 40; i++) {
      parent = parent.appendChild(document.createElement("div"));
    }
    const leaf = document.createElement("span");
    parent.appendChild(leaf);
    expect(leaf.parentNode).toBe(parent);
    const top = document.body.firstElementChild!;
    expect(() => parent.appendChild(top)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
  });
});

describe("template contents and host-including ancestors", () => {
  // Chromium throws HierarchyRequestError: a template's contents have the template as
  // their host. native-dom made a cycle that hung the wrapper sweep or segfaulted.
  it("rejects inserting a template or its ancestors into its own contents", () => {
    const { document } = new Window("<!doctype html><section><template></template></section>");
    const section = document.querySelector("section")!;
    const template = document.querySelector("template") as HTMLTemplateElement;
    const inner = document.createElement("div");
    template.content.appendChild(inner);
    const fragment = document.createDocumentFragment();
    fragment.appendChild(section);
    const hierarchy = expect.objectContaining({ name: "HierarchyRequestError" });
    for (const parent of [template.content, inner]) {
      for (const node of [template, section, fragment]) {
        expect(() => parent.appendChild(node)).toThrow(hierarchy);
        expect(() => parent.insertBefore(node, null)).toThrow(hierarchy);
        expect(() => (parent as Element).replaceChildren(node)).toThrow(hierarchy);
      }
    }
    expect(() => template.content.replaceChild(template, inner)).toThrow(hierarchy);
    const clone = template.cloneNode(true) as HTMLTemplateElement;
    expect(() => inner.append(clone, template)).toThrow(hierarchy);
    // Chromium takes several nodes out of their parents before it checks the insertion.
    expect(template.parentNode).toBeNull();
    expect(inner.parentNode).toBe(template.content);
    expect(template.innerHTML).toBe("<div></div>");
    // Other trees still move in and out of the contents.
    inner.appendChild(clone);
    expect(template.innerHTML).toBe("<div><template><div></div></template></div>");
    document.body.appendChild(clone);
    expect(clone.parentNode).toBe(document.body);
  });

  it("keeps parser-made template contents apart from their template", () => {
    const { document } = new Window(
      "<!doctype html><template id=t><p id=p><template id=u></template></p></template>"
    );
    const t = document.getElementById("t") as HTMLTemplateElement;
    const p = t.content.firstChild as Element;
    const u = p.firstChild as HTMLTemplateElement;
    const hierarchy = expect.objectContaining({ name: "HierarchyRequestError" });
    expect(() => u.content.appendChild(t)).toThrow(hierarchy);
    expect(() => u.content.appendChild(p)).toThrow(hierarchy);
    u.content.appendChild(document.createElement("i"));
    expect(t.innerHTML).toBe('<p id="p"><template id="u"><i></i></template></p>');
  });
});

describe("prepend and replaceWith (DOM Standard: convert the nodes into a node first)", () => {
  it("prepend() inserts before the first child that isn't one of the nodes", () => {
    const { document } = new Window({ html: "<div id=p><a></a><b></b><i></i></div>" });
    const parent = document.getElementById("p")!;
    const [a, b, i] = [...parent.children];
    parent.prepend(a!, i!);
    expect([...parent.children].map((child) => child.localName)).toEqual(["a", "i", "b"]);
    parent.prepend(a!, "x", b!);
    expect([...parent.childNodes].map((child) => child.nodeName)).toEqual(["A", "#text", "B", "I"]);
  });

  it("replaceWith() replaces a document's element or doctype", () => {
    const { document } = new Window({ html: "<!DOCTYPE html><html><body></body></html>" });
    const html = document.createElement("html");
    document.documentElement.replaceWith(html);
    expect(document.documentElement).toBe(html);
    const doctype = document.implementation.createDocumentType("x", "", "");
    document.doctype!.replaceWith(doctype);
    expect(document.doctype).toBe(doctype);
    const fragment = document.createDocumentFragment();
    const other = fragment.appendChild(document.createElement("html"));
    document.documentElement.replaceWith(fragment);
    expect(document.documentElement).toBe(other);
    expect(() =>
      document.documentElement.replaceWith(
        document.createElement("html"),
        document.createElement("b")
      )
    ).toThrow(expect.objectContaining({ name: "HierarchyRequestError" }));
    expect(() => document.documentElement.replaceWith("x")).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
  });
});

describe("argument checks (WebIDL, as Chromium)", () => {
  const typeError = expect.objectContaining({ name: "TypeError" });

  it("throws TypeError for missing or non-Node arguments", () => {
    const { document } = new Window({ html: "<div id=a><span id=b>one</span></div>" });
    const body = document.body as unknown as Record<string, (...args: unknown[]) => unknown>;
    expect(() => body.contains!()).toThrow(typeError);
    expect(() => body.contains!({})).toThrow(typeError);
    expect(document.body.contains(null)).toBe(false);
    expect(document.body.contains(undefined as unknown as null)).toBe(false);
    expect(() => body.isEqualNode!()).toThrow(typeError);
    expect(() => body.isEqualNode!({})).toThrow(typeError);
    expect(document.body.isEqualNode(null)).toBe(false);
    expect(() => body.getRootNode!(5)).toThrow(typeError);
    expect(document.body.getRootNode(undefined)).toBe(document);
  });

  it("throws TypeError for missing selectors, attribute arguments and a Symbol value", () => {
    const { document } = new Window({ html: "<div id=a><span id=b>one</span></div>" });
    const span = document.getElementById("b") as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const doc = document as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const method of [
      "matches",
      "closest",
      "querySelector",
      "querySelectorAll",
      "webkitMatchesSelector"
    ]) {
      expect(() => span[method]!()).toThrow(typeError);
    }
    expect(() => doc.querySelector!()).toThrow(typeError);
    expect(() => doc.querySelectorAll!()).toThrow(typeError);
    expect(document.querySelector(undefined as unknown as string)).toBeNull();
    expect(() => span.getAttribute!()).toThrow(typeError);
    expect(() => span.setAttribute!("a")).toThrow(typeError);
    expect(() => span.setAttribute!("a", Symbol("s"))).toThrow(typeError);
    const text = document.createTextNode("ab") as unknown as Record<string, () => unknown>;
    expect(() => text.splitText!()).toThrow(typeError);
  });
});

it("throws Illegal constructor for interfaces only the runtime makes, as Chromium", () => {
  const window = new Window({ html: "<!DOCTYPE html><body></body>" });
  const illegal = expect.objectContaining({ name: "TypeError", message: "Illegal constructor" });
  const construct =
    (ctor: unknown, ...args: unknown[]) =>
    () =>
      new (ctor as new (...args: unknown[]) => unknown)(...args);
  expect(construct(window.HTMLElement)).toThrow(illegal);
  expect(construct(window.HTMLDivElement)).toThrow(illegal);
  class Unregistered extends window.HTMLElement {}
  expect(construct(Unregistered)).toThrow(illegal);
  expect(construct(window.DocumentType)).toThrow(illegal);
  expect(construct(window.Attr)).toThrow(illegal);
  expect(construct(window.DOMTokenList)).toThrow(illegal);
  expect(construct(window.ProcessingInstruction, "a", "b")).toThrow(illegal);
  expect(
    construct(window.CanvasRenderingContext2D, window.document.createElement("canvas"))
  ).toThrow(illegal);
  class Defined extends window.HTMLElement {}
  window.customElements.define("x-defined", Defined);
  expect(new Defined().localName).toBe("x-defined");
  expect(new window.Text("x").data).toBe("x");
});

it("puts ParentNode and ChildNode members on the interfaces that include them, as Chromium", () => {
  const window = new Window({ html: "<!DOCTYPE html><body></body>" });
  const { document } = window;
  const own = (prototype: object, name: string) => Object.hasOwn(prototype, name);
  for (const name of ["append", "prepend", "replaceChildren", "moveBefore"]) {
    expect(own(window.Node.prototype, name)).toBe(false);
    expect([name in document, name in document.createDocumentFragment()]).toEqual([true, true]);
    expect(name in document.createTextNode("x")).toBe(false);
  }
  for (const name of ["before", "after", "replaceWith", "remove"]) {
    expect(own(window.Node.prototype, name)).toBe(false);
    expect([name in document.createTextNode("x"), name in document.doctype!]).toEqual([true, true]);
    expect([name in document, name in document.createDocumentFragment()]).toEqual([false, false]);
  }
  expect("nextElementSibling" in document.doctype!).toBe(false);
  expect("previousElementSibling" in document.createComment("c")).toBe(true);
  expect("append" in document.createAttribute("a")).toBe(false);
});

it("answers contains and compareDocumentPosition of ancestors from the link mirror", () => {
  resetRuntimeStats(true);
  try {
    const window = new Window(
      "<main><ul><li><button>x</button></li><li id=other></li></ul></main><template><p></p></template>"
    );
    const { document, Node } = window;
    const main = document.querySelector("main")!;
    const button = document.querySelector("button")!;
    const other = document.getElementById("other")!;

    expect(main.contains(button)).toBe(true);
    expect(button.contains(main)).toBe(false);
    expect(other.contains(button)).toBe(false);
    expect(button.contains(button)).toBe(true);
    expect(button.compareDocumentPosition(main)).toBe(
      Node.DOCUMENT_POSITION_CONTAINS | Node.DOCUMENT_POSITION_PRECEDING
    );
    expect(main.compareDocumentPosition(button)).toBe(
      Node.DOCUMENT_POSITION_CONTAINED_BY | Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(getRuntimeStats().nativeCalls.contains ?? 0).toBe(0);
    expect(getRuntimeStats().nativeCalls.compareDocumentPosition ?? 0).toBe(0);

    // Sibling order and the shadow and template cases below are native's answers.
    expect(button.compareDocumentPosition(other)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    // The walk stops after 12 ancestors and asks native.
    let deepest: Element = main;
    for (let depth = 0; depth < 14; depth++) {
      deepest = deepest.appendChild(document.createElement("div"));
    }
    expect(main.contains(deepest)).toBe(true);
    expect(deepest.compareDocumentPosition(main)).toBe(
      Node.DOCUMENT_POSITION_CONTAINS | Node.DOCUMENT_POSITION_PRECEDING
    );
    expect(getRuntimeStats().nativeCalls.contains).toBe(1);

    const host = document.createElement("section");
    document.body.appendChild(host);
    const shadowRoot = host.attachShadow({ mode: "open" });
    const inShadow = shadowRoot.appendChild(document.createElement("span"));
    expect(host.contains(inShadow)).toBe(false);
    expect(shadowRoot.contains(inShadow)).toBe(true);
    expect(inShadow.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_DISCONNECTED).toBe(
      Node.DOCUMENT_POSITION_DISCONNECTED
    );

    const template = document.querySelector("template")!;
    const paragraph = template.content.firstChild!;
    expect(template.contains(paragraph)).toBe(false);
    expect(template.content.contains(paragraph)).toBe(true);
  } finally {
    resetRuntimeStats(false);
  }
});
