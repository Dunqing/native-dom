import { expect, it } from "vite-plus/test";
import { Window } from "./index.js";

const html = "http://www.w3.org/1999/xhtml";

it("constructs the first scoped definition with the registry visible inside super's caller", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  const log: unknown[] = [];
  class Scoped extends window.HTMLElement {
    constructor() {
      super();
      log.push(this.customElementRegistry);
    }
    connectedCallback() {
      log.push("connected");
    }
    disconnectedCallback() {
      log.push("disconnected");
    }
  }
  registry.define("x-example", Scoped);
  expect(() => new Scoped()).toThrow(TypeError);
  const element = document.createElement("x-example", { customElementRegistry: registry });
  expect(element).toBeInstanceOf(Scoped);
  document.body.append(element);
  element.remove();
  expect(log).toEqual([registry, "connected", "disconnected"]);
  expect(window.customElements.get("x-example")).toBeUndefined();
});

it("uses a parent node as createElementNS options and isolates same-name definitions", () => {
  const window = new Window();
  const { document, customElements } = window;
  const registry = new window.CustomElementRegistry();
  class Shared extends window.HTMLElement {}
  class Global extends window.HTMLElement {}
  customElements.define("x-global", Shared);
  customElements.define("x-item", Global);
  registry.define("x-item", Shared);
  const shadow = document.body.attachShadow({ mode: "open", customElementRegistry: registry });
  const parent = document.createElementNS(html, "div", shadow);
  shadow.append(parent);
  const item = document.createElementNS(html, "x-item", parent);
  parent.append(item);
  expect(item).toBeInstanceOf(Shared);
  expect(item.customElementRegistry).toBe(registry);
  expect(new Shared().localName).toBe("x-global");
  const global = document.createElement("x-item");
  parent.append(global);
  expect(global).toBeInstanceOf(Global);
  expect(global.customElementRegistry).toBe(customElements);
  expect(
    document.createElementNS("http://www.w3.org/2000/svg", "svg", parent).customElementRegistry
  ).toBe(registry);
});

it("keeps a global definition out of scoped and null candidates until explicit upgrade", () => {
  const window = new Window();
  const { document, customElements } = window;
  const registry = new window.CustomElementRegistry();
  class Global extends window.HTMLElement {}
  class Local extends window.HTMLElement {}
  customElements.define("x-item", Global);
  const candidate = document.createElement("x-item", { customElementRegistry: registry });
  const empty = document.createElement("x-item", { customElementRegistry: null });
  expect(candidate.matches(":defined")).toBe(false);
  expect(empty.matches(":defined")).toBe(false);
  registry.define("x-item", Local);
  customElements.upgrade(candidate);
  registry.upgrade(empty);
  expect(candidate).not.toBeInstanceOf(Global);
  expect(candidate).not.toBeInstanceOf(Local);
  expect(empty.customElementRegistry).toBeNull();
  registry.upgrade(candidate);
  expect(candidate).toBeInstanceOf(Local);
  expect(candidate.matches(":defined")).toBe(true);
  customElements.initialize(empty);
  expect(empty).toBeInstanceOf(Global);
});

it("initializes only null associations in tree order and leaves nested shadow roots alone", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  const log: string[] = [];
  class Item extends window.HTMLElement {
    constructor() {
      super();
      log.push(this.id);
    }
  }
  registry.define("x-item", Item);
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open", customElementRegistry: null });
  root.innerHTML = '<x-item id="a"><div></div></x-item><x-item id="b"></x-item>';
  const nested = root
    .querySelector("div")!
    .attachShadow({ mode: "open", customElementRegistry: null });
  nested.innerHTML = "<x-item></x-item>";
  const global = document.createElement("x-item");
  root.append(global);
  registry.initialize(root);
  registry.initialize(root);
  expect(root.customElementRegistry).toBe(registry);
  expect(root.querySelector("div")!.customElementRegistry).toBe(registry);
  expect(global.customElementRegistry).toBe(window.customElements);
  expect(nested.customElementRegistry).toBeNull();
  expect(nested.firstElementChild!.customElementRegistry).toBeNull();
  expect(log).toEqual(["a", "b"]);
});

it("upgrades connected parsed candidates at define and disconnected ones at insertion", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  const parent = document.createElement("div", { customElementRegistry: registry });
  parent.innerHTML = "<div><x-item></x-item></div>";
  document.body.append(parent);
  const item = parent.querySelector("x-item")!;
  const detached = document.createElement("x-item", parent);
  class Item extends window.HTMLElement {}
  window.customElements.define("x-item", class extends window.HTMLElement {});
  expect(item.constructor).toBe(window.HTMLElement);
  registry.define("x-item", Item);
  expect(item).toBeInstanceOf(Item);
  expect(detached).not.toBeInstanceOf(Item);
  document.body.append(detached);
  expect(detached).toBeInstanceOf(Item);
});

it("rejects foreign global registries and incompatible creation options", () => {
  const window = new Window();
  const { document } = window;
  const foreign = new Window().customElements;
  const unsupported = expect.objectContaining({ name: "NotSupportedError" });
  expect(() => document.createElement("div", { customElementRegistry: foreign })).toThrow(
    unsupported
  );
  expect(() =>
    document.createElementNS(html, "button", { is: "x-button", customElementRegistry: null })
  ).toThrow(unsupported);
  expect(() => foreign.initialize(document)).toThrow(unsupported);
  expect(() =>
    window.customElements.initialize(document.implementation.createHTMLDocument())
  ).toThrow(unsupported);
});

it("preserves scoped and null associations when cloning and uses an import fallback only for null elements", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  class Item extends window.HTMLElement {}
  registry.define("x-item", Item);
  const template = document.createElement("template") as InstanceType<
    typeof window.HTMLTemplateElement
  >;
  template.innerHTML = "<div><x-item></x-item></div>";
  const imported = document.importNode(template.content, { customElementRegistry: registry });
  expect(imported.firstElementChild!.customElementRegistry).toBe(registry);
  expect(imported.querySelector("x-item")).toBeInstanceOf(Item);
  const clone = imported.cloneNode(true);
  expect(clone.firstChild!.firstChild).toBeInstanceOf(Item);
  const unbound = document.createElement("x-item", { customElementRegistry: null });
  const copy = unbound.cloneNode(true);
  registry.initialize(copy);
  expect(copy).toBeInstanceOf(Item);
  expect(document.importNode(document.body, { selfOnly: true }).hasChildNodes()).toBe(false);
});

it("keeps a scoped registry associated when a shadow tree moves to another document", () => {
  const window = new Window();
  const other = new Window();
  const registry = new window.CustomElementRegistry();
  const host = window.document.createElement("div");
  const root = host.attachShadow({ mode: "open", customElementRegistry: registry });
  root.innerHTML = "<x-moved></x-moved>";
  other.document.body.append(host);
  class Moved extends window.HTMLElement {}
  registry.define("x-moved", Moved);
  expect(root.firstElementChild).toBeInstanceOf(Moved);
});

it("reads creation options once in Web IDL order even on a cached name", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  const calls: string[] = [];
  const options = {
    get customElementRegistry() {
      calls.push("registry");
      return registry;
    },
    get is() {
      calls.push("is");
      return undefined;
    }
  };
  document.createElement("div");
  for (const create of [
    () => document.createElement("div", options),
    () => document.createElementNS(html, "div", options),
    () => document.createElementNS(html, "p:div", options),
    () => document.createElementNS("http://www.w3.org/2000/svg", "svg", options)
  ]) {
    calls.length = 0;
    expect(create().customElementRegistry).toBe(registry);
    expect(calls).toEqual(["registry", "is"]);
  }
  calls.length = 0;
  expect(() =>
    document.createElementNS(html, "div", {
      get customElementRegistry() {
        calls.push("registry");
        return {} as typeof registry;
      },
      get is() {
        calls.push("is");
        return undefined;
      }
    })
  ).toThrow(TypeError);
  expect(calls).toEqual(["registry"]);
});

it("resolves each parent's current registry for repeated HTML names", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  class Item extends window.HTMLElement {}
  registry.define("x-shared", Item);
  const parent = document.createElement("div", { customElementRegistry: null });
  const before = document.createElementNS(html, "x-shared", parent);
  registry.initialize(parent);
  const after = document.createElementNS(html, "x-shared", parent);
  expect(before.customElementRegistry).toBeNull();
  expect(after).toBeInstanceOf(Item);
  expect(document.createElementNS(html, "x-shared", document.body)).not.toBeInstanceOf(Item);
});

it("keeps prefixes, reserved names and invalid names out of the shared HTML name cache", () => {
  const { document } = new Window();
  document.createElement("p:div");
  document.createElement("xmlns");
  const prefixed = document.createElementNS(html, "p:div");
  expect([prefixed.prefix, prefixed.localName]).toEqual(["p", "div"]);
  expect(() => document.createElementNS(html, "xmlns")).toThrow(
    expect.objectContaining({ name: "NamespaceError" })
  );
  document._createElementNSUnchecked(html, null, "1bad");
  expect(() => document.createElementNS(html, "1bad")).toThrow(
    expect.objectContaining({ name: "InvalidCharacterError" })
  );
  expect(document.createElementNS(html, "DIV").localName).toBe("DIV");
});

it("runs fragment parser reactions with the final parent and connection state", () => {
  const window = new Window();
  const { document, customElements } = window;
  const log: unknown[] = [];
  class Item extends window.HTMLElement {
    constructor() {
      super();
      log.push([this.parentNode?.nodeName, this.isConnected]);
    }
    connectedCallback() {
      log.push("connected");
    }
  }
  customElements.define("x-item", Item);
  document.createElement("span", { customElementRegistry: null });
  document.body.insertAdjacentHTML("beforeend", "<x-item></x-item>");
  document.body.firstElementChild!.outerHTML = "<x-item></x-item>";
  document.body.setHTMLUnsafe("<x-item></x-item>");
  const detached = document.createElement("div");
  detached.setHTMLUnsafe("<x-item></x-item>");
  const range = document.createRange();
  range.selectNodeContents(detached);
  range.createContextualFragment("<x-item></x-item>");
  expect(log).toEqual([
    ["BODY", true],
    "connected",
    ["BODY", true],
    "connected",
    ["BODY", true],
    "connected",
    ["DIV", false],
    ["#document-fragment", false]
  ]);
});

it("keeps template contents inert until they are inserted in a live document", () => {
  const window = new Window();
  const { document, customElements } = window;
  class Item extends window.HTMLElement {}
  customElements.define("x-item", Item);
  document.createElement("span", { customElementRegistry: null });
  const template = document.createElement("template") as InstanceType<
    typeof window.HTMLTemplateElement
  >;
  template.setHTMLUnsafe("<x-item></x-item>");
  const item = template.content.firstElementChild!;
  expect(item.customElementRegistry).toBeNull();
  expect(item).not.toBeInstanceOf(Item);
  document.body.append(template.content);
  expect(item.customElementRegistry).toBe(customElements);
  expect(item).toBeInstanceOf(Item);
});

it("uses the parent's registry for outerHTML even before a definition exists", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  const parent = document.createElement("div", { customElementRegistry: registry });
  document.body.append(parent);
  parent.innerHTML = "<div></div>";
  parent.firstElementChild!.outerHTML = "<x-item></x-item>";
  const item = parent.firstElementChild!;
  expect(item.customElementRegistry).toBe(registry);
  window.customElements.define("x-item", class extends window.HTMLElement {});
  class Item extends window.HTMLElement {}
  registry.define("x-item", Item);
  expect(item).toBeInstanceOf(Item);
});

it("upgrades parsed customized built-ins in connected scoped trees", () => {
  const window = new Window();
  const { document } = window;
  const registry = new window.CustomElementRegistry();
  class Button extends window.HTMLButtonElement {}
  registry.define("x-button", Button, { extends: "button" });
  const parent = document.createElement("div", { customElementRegistry: registry });
  document.body.append(parent);
  parent.innerHTML = '<button is="x-button"></button>';
  expect(parent.firstElementChild).toBeInstanceOf(Button);
});

it("rejects invalid registries before clearing a declarative shadow root", () => {
  const window = new Window();
  const { document } = window;
  document.body.setHTMLUnsafe('<div><template shadowrootmode="open">content</template></div>');
  const host = document.body.firstElementChild!;
  expect(() =>
    host.attachShadow({ mode: "open", customElementRegistry: {} as typeof window.customElements })
  ).toThrow(TypeError);
  expect(host.shadowRoot!.textContent).toBe("content");
});

it("converts creation options before checking names or conflicting values", () => {
  const { document } = new Window();
  const options = { customElementRegistry: null, is: Symbol() as unknown as string };
  for (const name of ["div", "1bad"]) {
    expect(() => document.createElement(name, options)).toThrow(TypeError);
    expect(() => document.createElementNS(html, name, options)).toThrow(TypeError);
  }
});
