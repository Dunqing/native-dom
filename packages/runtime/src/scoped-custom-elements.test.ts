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
