import { describe, expect, it } from "vite-plus/test";
import {
  type Document,
  type Element,
  HTMLElement,
  type HTMLSlotElement,
  ShadowRoot,
  Window,
  type ShadowRootInit
} from "../index.js";

it("supports basic shadow roots", () => {
  const window = new Window();
  const host = window.document.createElement("div");

  expect(host.shadowRoot).toBeNull();

  // Only the standard `delegatesFocus` name counts, as in browsers.
  const misspelled = window.document.createElement("div").attachShadow({
    mode: "open",
    delegateFocus: true
  } as ShadowRootInit & { delegateFocus: true });
  expect(misspelled.delegatesFocus).toBe(false);

  const root = host.attachShadow({ mode: "open", delegatesFocus: true });

  expect(root).toBeInstanceOf(ShadowRoot);
  expect(root).toBeInstanceOf(window.ShadowRoot);
  expect(root.host).toBe(host);
  expect(root.mode).toBe("open");
  expect(root.delegatesFocus).toBe(true);
  expect(root.clonable).toBe(false);
  expect(root.serializable).toBe(false);
  expect(root.slotAssignment).toBe("named");
  expect(root.fullscreenElement).toBeNull();
  expect(root.pictureInPictureElement).toBeNull();
  expect(root.pointerLockElement).toBeNull();
  expect(root.getAnimations()).toEqual([]);
  expect(host.shadowRoot).toBe(root);
  expect(root.nodeType).toBe(window.Node.DOCUMENT_FRAGMENT_NODE);
  expect(root.isConnected).toBe(false);
  expect(Object.getOwnPropertyNames(window.ShadowRoot.prototype)).toEqual(
    expect.arrayContaining([
      "clonable",
      "delegatesFocus",
      "host",
      "innerHTML",
      "mode",
      "onslotchange",
      "serializable",
      "slotAssignment"
    ])
  );
  const slotEvents: string[] = [];
  root.onslotchange = (event) => slotEvents.push(event.type);
  root.dispatchEvent(new window.Event("slotchange"));
  expect(slotEvents).toEqual(["slotchange"]);

  root.innerHTML = '<span id="x">Shadow</span>';
  expect(root.innerHTML).toBe('<span id="x">Shadow</span>');
  expect(root.textContent).toBe("Shadow");
  expect(root.querySelector("#x")?.textContent).toBe("Shadow");
  root.adoptedStyleSheets = [new window.CSSStyleSheet()];
  expect(root.adoptedStyleSheets).toHaveLength(1);
  root.setHTMLUnsafe("<button>Focus</button>");
  const button = root.querySelector("button") as HTMLElement;
  expect(root.innerHTML).toBe("<button>Focus</button>");
  expect(root.activeElement).toBeNull();
  window.document.body.appendChild(host);
  button.focus();
  expect(root.activeElement).toBe(button);
  host.remove();
  expect(root.activeElement).toBeNull();
  expect(host.outerHTML).toBe("<div></div>");
  expect(() => host.attachShadow({ mode: "open" })).toThrow(window.DOMException);

  const closedHost = window.document.createElement("div");
  const closedRoot = closedHost.attachShadow({
    mode: "closed",
    clonable: true,
    serializable: true,
    slotAssignment: "manual"
  } as ShadowRootInit);

  expect(closedRoot.mode).toBe("closed");
  expect(closedRoot.host).toBe(closedHost);
  expect(closedRoot.clonable).toBe(true);
  expect(closedRoot.serializable).toBe(true);
  expect(closedRoot.slotAssignment).toBe("manual");
  expect(closedHost.shadowRoot).toBeNull();

  const serialHost = window.document.createElement("article");
  const serialRoot = serialHost.attachShadow({
    mode: "open",
    clonable: true,
    serializable: true
  } as ShadowRootInit);
  serialRoot.innerHTML = '<span data-label="a&b">Shadow</span>';
  window.document.body.appendChild(serialHost);

  expect(window.document.body.getInnerHTML({ includeShadowRoots: true })).toContain(
    '<article><template shadowrootmode="open" shadowrootserializable="" shadowrootclonable=""><span data-label="a&amp;b">Shadow</span></template></article>'
  );
  expect(window.document.body.getHTML()).not.toContain("shadowrootmode");
  expect(window.document.body.getHTML({ serializableShadowRoots: true })).toContain(
    '<template shadowrootmode="open" shadowrootserializable="" shadowrootclonable="">'
  );

  const manualHost = window.document.createElement("aside");
  const manualRoot = manualHost.attachShadow({ mode: "open" });
  manualRoot.innerHTML = "<button>Manual</button>";
  window.document.body.appendChild(manualHost);

  expect(window.document.body.getHTML({ serializableShadowRoots: true })).not.toContain(
    "<button>Manual</button>"
  );
  expect(window.document.body.getHTML({ shadowRoots: [manualRoot] })).toContain(
    '<aside><template shadowrootmode="open"><button>Manual</button></template></aside>'
  );
});

it("clones element symbol metadata and clonable shadow roots", () => {
  const window = new Window();
  const host = window.document.createElement("div");
  const root = host.attachShadow({ mode: "open", clonable: true } as ShadowRootInit);

  (host as unknown as Record<symbol, string>)[Symbol.for("tagName")] = "tagName";
  (host as unknown as Record<symbol, string>)[Symbol.for("namespaceURI")] = "namespaceURI";
  root.innerHTML = "<span>Shadow</span>";

  const clone = host.cloneNode(true) as HTMLElement;

  expect(clone.tagName).toBe("tagName");
  expect(clone.namespaceURI).toBe("namespaceURI");
  expect(clone.shadowRoot?.innerHTML).toBe("<span>Shadow</span>");
  expect(clone.shadowRoot?.host).toBe(clone);
});

describe("duplicate shadow roots and definitions", () => {
  it("throw NotSupportedError, as in Chromium", () => {
    const window = new Window();
    const host = window.document.createElement("div");
    host.attachShadow({ mode: "open" });
    expect(() => host.attachShadow({ mode: "open" })).toThrow(
      expect.objectContaining({ name: "NotSupportedError", code: 9 })
    );
    class First extends window.HTMLElement {}
    window.customElements.define("x-first", First);
    expect(() =>
      window.customElements.define("x-first", class extends window.HTMLElement {})
    ).toThrow(expect.objectContaining({ name: "NotSupportedError" }));
    expect(() => window.customElements.define("x-second", First)).toThrow(
      expect.objectContaining({ name: "NotSupportedError" })
    );
  });
});

it("parses declarative shadow roots in setHTMLUnsafe and parseHTMLUnsafe, and serializes with ShadowRoot.getHTML, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const element = document.createElement("div");
  element.innerHTML = "<p>old</p>";
  element.setHTMLUnsafe(
    "<x-h><template shadowrootmode=open><b>s</b></template><u></u></x-h><template shadowrootmode=open></template>x"
  );
  const host = element.firstChild as Element;
  expect(host.shadowRoot?.innerHTML).toBe("<b>s</b>");
  expect(host.innerHTML).toBe("<u></u>");
  // The element itself is the top of the parse: its template stays a template.
  expect(element.childNodes.length).toBe(3);

  const root = document.createElement("div").attachShadow({ mode: "open" });
  root.setHTMLUnsafe("<x-h><template shadowrootmode=open><i>i</i></template></x-h>");
  expect((root.firstChild as Element).shadowRoot?.innerHTML).toBe("<i>i</i>");
  const inner = (root.firstChild as Element).shadowRoot!;
  expect(root.getHTML()).toBe("<x-h></x-h>");
  expect(root.getHTML({ shadowRoots: [inner] })).toBe(
    '<x-h><template shadowrootmode="open"><i>i</i></template></x-h>'
  );

  const parsed = (
    window.Document as unknown as { parseHTMLUnsafe(html: string): Document }
  ).parseHTMLUnsafe(
    "<div id=h><template shadowrootmode=open><b>s</b></template></div><noscript><i>n</i></noscript>"
  );
  expect(parsed.getElementById("h")?.shadowRoot?.innerHTML).toBe("<b>s</b>");
  expect(parsed.querySelector("noscript")?.innerHTML).toBe("<i>n</i>");
  expect(parsed.defaultView).toBeNull();
});

describe("slotchange", () => {
  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

  function slottedHost(html = "<u></u>", init: ShadowRootInit = { mode: "open" }) {
    const window = new Window();
    const { document } = window;
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    const root = host.attachShadow(init);
    root.innerHTML = "<slot></slot>";
    return { window, document, host, root, slot: root.firstChild as HTMLSlotElement };
  }

  it("fires once per slot at the mutation observer microtask, after the observers", async () => {
    const { window, document, host, slot } = slottedHost("");
    await nextTask();
    const log: string[] = [];
    slot.addEventListener("slotchange", (event) => {
      log.push(`slotchange:${event.isTrusted}:${event.bubbles}`);
    });
    new window.MutationObserver(() => log.push("observer")).observe(host, { childList: true });
    host.appendChild(document.createElement("a"));
    host.appendChild(document.createElement("b"));
    host.append("text");
    expect(log).toEqual([]);
    await Promise.resolve();
    expect(log).toEqual(["observer", "slotchange:true:true"]);
  });

  it("fires for every mutation method that changes a slot's assigned nodes", async () => {
    const { document, host, slot } = slottedHost();
    const u = host.firstChild as Element;
    await nextTask();
    let count = 0;
    slot.addEventListener("slotchange", () => count++);
    const counts: Record<string, number> = {};
    const step = async (name: string, mutate: () => void) => {
      count = 0;
      mutate();
      await nextTask();
      counts[name] = count;
    };
    const el = (name = "a") => document.createElement(name);
    await step("appendChild", () => host.appendChild(el()));
    await step("insertBefore", () => host.insertBefore(el(), u));
    await step("append", () => host.append(el()));
    await step("appendText", () => host.append("x"));
    await step("prepend", () => host.prepend(el()));
    await step("before", () => u.before(el()));
    await step("after", () => u.after(el()));
    await step("replaceChild", () => host.replaceChild(el(), host.lastChild!));
    await step("removeChild", () => host.removeChild(host.lastChild!));
    await step("remove", () => (host.lastChild as Element).remove());
    await step("fragment", () => {
      const fragment = document.createDocumentFragment();
      fragment.append(el(), el("b"));
      host.insertBefore(fragment, u);
    });
    await step("replaceWith", () => u.replaceWith(el()));
    await step("replaceChildren", () => host.replaceChildren(el()));
    await step("textContent", () => {
      host.textContent = "zz";
    });
    await step("innerHTML", () => {
      host.innerHTML = "<b></b>";
    });
    await step("slotAttribute", () => (host.firstChild as Element).setAttribute("slot", "x"));
    await step("insertAdjacentHTML", () => host.insertAdjacentHTML("beforeend", "<b></b>"));
    await step("insertAdjacentElement", () => host.insertAdjacentElement("beforeend", el()));
    await step("comment", () => host.append(document.createComment("c")));
    await step("unmatchedName", () => host.append(Object.assign(el(), { slot: "none" })));
    expect(counts).toEqual({
      appendChild: 1,
      insertBefore: 1,
      append: 1,
      appendText: 1,
      prepend: 1,
      before: 1,
      after: 1,
      replaceChild: 1,
      removeChild: 1,
      remove: 1,
      fragment: 1,
      replaceWith: 1,
      replaceChildren: 1,
      textContent: 1,
      innerHTML: 1,
      slotAttribute: 1,
      insertAdjacentHTML: 1,
      insertAdjacentElement: 1,
      comment: 0,
      unmatchedName: 0
    });
  });

  it("fires for detached hosts and changes undone in the same task, as Chromium does", async () => {
    const window = new Window();
    const { document } = window;
    const host = document.createElement("div");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = '<slot name="a"></slot><slot name="b"></slot>';
    const log: string[] = [];
    root.addEventListener("slotchange", (event) =>
      log.push((event.target as HTMLSlotElement).name)
    );
    // Signals keep mutation order, not tree order.
    host.append(Object.assign(document.createElement("i"), { slot: "b" }));
    host.append(Object.assign(document.createElement("i"), { slot: "a" }));
    await nextTask();
    expect(log).toEqual(["b", "a"]);

    log.length = 0;
    document.body.appendChild(host);
    await nextTask();
    expect(log).toEqual([]);

    const child = host.appendChild(Object.assign(document.createElement("b"), { slot: "a" }));
    child.remove();
    child.slot = "b";
    child.slot = "a";
    await nextTask();
    expect(log).toEqual(["a"]);
  });

  it("fires when slots are inserted, removed or renamed and when fallback content changes", async () => {
    const { document, host, root, slot } = slottedHost();
    await nextTask();
    const log: string[] = [];
    root.addEventListener("slotchange", (event) => {
      const target = event.target as HTMLSlotElement;
      log.push(target.name || target.id || "default");
    });
    const named = document.createElement("slot") as HTMLSlotElement;
    named.name = "n";
    root.append(named);
    named.append("fallback");
    await nextTask();
    expect(log).toEqual(["n"]);

    log.length = 0;
    // Character data, not the child list.
    named.firstChild!.textContent = "changed";
    await nextTask();
    expect(log).toEqual([]);

    // A removed slot loses its assigned nodes; its event no longer reaches the root.
    slot.addEventListener("slotchange", () => log.push("removed"));
    slot.remove();
    await nextTask();
    expect(log).toEqual(["removed"]);

    log.length = 0;
    named.name = "";
    await nextTask();
    // The renamed slot gets the host's children.
    expect(log).toEqual(["default"]);
    expect(named.assignedNodes()).toEqual([host.firstChild]);

    log.length = 0;
    const outside = document.body.appendChild(document.createElement("slot"));
    outside.addEventListener("slotchange", () => log.push("outside"));
    outside.append("x");
    await nextTask();
    expect(log).toEqual([]);
  });

  it("fires for manual assignment", async () => {
    const window = new Window();
    const { document } = window;
    const host = document.createElement("div");
    const child = host.appendChild(document.createElement("b"));
    const root = host.attachShadow({ mode: "open", slotAssignment: "manual" });
    root.innerHTML = "<slot></slot>";
    const slot = root.firstChild as HTMLSlotElement;
    await nextTask();
    let count = 0;
    slot.addEventListener("slotchange", () => count++);
    const counts: number[] = [];
    for (const mutate of [
      () => slot.assign(child),
      () => host.appendChild(document.createElement("i")),
      () => child.remove(),
      () => host.appendChild(child),
      () => slot.assign()
    ]) {
      mutate();
      await nextTask();
      counts.push(count);
    }
    expect(counts).toEqual([1, 1, 2, 3, 4]);
  });

  it("signals manual slots that move or whose list changes, in tree order", async () => {
    const window = new Window();
    const { document } = window;
    const host = document.body.appendChild(document.createElement("div"));
    const [c1, c2] = [
      host.appendChild(document.createElement("b")),
      host.appendChild(document.createElement("i"))
    ];
    const root = host.attachShadow({ mode: "open", slotAssignment: "manual" });
    root.innerHTML = '<slot id="s1"></slot><div><slot id="s2"></slot></div><slot id="s3"></slot>';
    const [s1, s2, s3] = ["s1", "s2", "s3"].map((id) => root.getElementById(id) as HTMLSlotElement);
    s1.assign(c1);
    s2.assign(c2);
    await nextTask();
    const log: string[] = [];
    root.addEventListener("slotchange", (event) => log.push((event.target as Element).id));
    s3.assign(c2, c1);
    await nextTask();
    expect(log).toEqual(["s1", "s2", "s3"]);

    // A removed slot loses its manually assigned nodes.
    let removed = 0;
    s3.addEventListener("slotchange", () => removed++);
    s3.remove();
    await nextTask();
    expect(removed).toBe(1);

    // Chromium signals a slot whose list changes even with another host's node.
    const other = document.createElement("div").attachShadow({
      mode: "open",
      slotAssignment: "manual"
    });
    const otherSlot = other.appendChild(document.createElement("slot")) as HTMLSlotElement;
    let otherCount = 0;
    otherSlot.addEventListener("slotchange", () => otherCount++);
    otherSlot.assign(c1);
    await nextTask();
    expect(otherCount).toBe(1);
    otherSlot.assign(c1);
    await nextTask();
    expect(otherCount).toBe(1);
  });

  it("signals markup setters' children only, and nested slots in mutation order", async () => {
    const { document, host, root, slot } = slottedHost("");
    const named = root.appendChild(document.createElement("slot")) as HTMLSlotElement;
    named.name = "x";
    await nextTask();
    const log: string[] = [];
    root.addEventListener("slotchange", (event) => {
      log.push((event.target as HTMLSlotElement).name || "default");
    });
    // The parse's own wrapper isn't a slottable.
    host.innerHTML = '<b slot="x"></b>';
    await nextTask();
    expect(log).toEqual(["x"]);

    // A slot inserted then renamed in one task still fires, as does the slot it displaced.
    log.length = 0;
    host.innerHTML = "<i></i>";
    await nextTask();
    log.length = 0;
    const added = document.createElement("slot");
    root.insertBefore(added, slot);
    added.name = "none";
    await nextTask();
    expect(log).toEqual(["none", "default"]);
  });

  it("doesn't fire when an adoption moves a host to another document", async () => {
    const { window, document, host, slot } = slottedHost();
    await nextTask();
    let count = 0;
    slot.addEventListener("slotchange", () => count++);
    const other = document.implementation.createHTMLDocument("");
    other.body.appendChild(host);
    await nextTask();
    expect(count).toBe(0);
    host.appendChild(other.createElement("b"));
    await nextTask();
    expect(count).toBe(1);
    expect(window).toBeDefined();
  });

  it("fires for declarative shadow roots", async () => {
    const window = new Window();
    const container = window.document.createElement("div");
    container.setHTMLUnsafe(
      "<div><template shadowrootmode=open><slot></slot></template><b>x</b></div>"
    );
    let count = 0;
    (container.firstChild as Element).shadowRoot!.addEventListener("slotchange", () => count++);
    await nextTask();
    expect(count).toBe(1);
  });
});

it("attaches shadow roots only to valid shadow hosts, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const attach = (element: Element) => {
    try {
      element.attachShadow({ mode: "open" });
      return "ok";
    } catch (error) {
      return (error as Error).name;
    }
  };
  const names = ["div", "span", "p", "h6", "body", "x-y", "a", "input", "button", "template", "td"];
  expect(names.map((name) => `${name}:${attach(document.createElement(name))}`)).toEqual([
    "div:ok",
    "span:ok",
    "p:ok",
    "h6:ok",
    "body:ok",
    "x-y:ok",
    "a:NotSupportedError",
    "input:NotSupportedError",
    "button:NotSupportedError",
    "template:NotSupportedError",
    "td:NotSupportedError"
  ]);
  const svg = "http://www.w3.org/2000/svg";
  // Chromium checks the namespace only for custom element names.
  expect(attach(document.createElementNS(svg, "div"))).toBe("ok");
  expect(attach(document.createElementNS(svg, "x-y"))).toBe("NotSupportedError");
  // The mode is checked first (WebIDL), even on a host.
  const host = document.createElement("div");
  host.attachShadow({ mode: "open" });
  expect(() => host.attachShadow({} as ShadowRootInit)).toThrow(TypeError);

  class Disabled extends window.HTMLElement {
    static disabledFeatures = ["shadow", "internals"];
  }
  window.customElements.define("d-a", Disabled);
  const disabled = document.createElement("d-a") as HTMLElement;
  expect(attach(disabled)).toBe("NotSupportedError");
  expect(() => disabled.attachInternals()).toThrow(
    expect.objectContaining({ name: "NotSupportedError" })
  );
  class DisabledDiv extends window.HTMLDivElement {
    static disabledFeatures = ["shadow"];
  }
  window.customElements.define("d-div", DisabledDiv, { extends: "div" });
  expect(attach(document.createElement("div", { is: "d-div" }))).toBe("NotSupportedError");
  // Scoped registries aren't implemented: the window's definitions don't apply to an element
  // created with one.
  const scoped = (document.createElement as (name: string, options: object) => Element).call(
    document,
    "d-a",
    {
      customElementRegistry: new (
        window as unknown as { CustomElementRegistry: new () => object }
      ).CustomElementRegistry()
    }
  );
  expect(attach(scoped)).toBe("ok");
});

it("finds the composed root through a detached host", () => {
  const { document } = new Window();
  const outer = document.createElement("section");
  const host = outer.appendChild(document.createElement("div"));
  const root = host.attachShadow({ mode: "open" });
  const child = root.appendChild(document.createElement("b"));
  expect(child.getRootNode()).toBe(root);
  expect(child.getRootNode({ composed: true })).toBe(outer);
});
