import { describe, expect, it } from "vite-plus/test";
import { DocumentFragment, HTMLElement, Window } from "./index.js";

it("supports a basic customElements registry", async () => {
  const window = new Window();
  const whenDefined = window.customElements.whenDefined("x-el");
  class CustomElement extends window.HTMLElement {
    static observedAttributes = ["data-x"];

    constructor() {
      super();
      (this as any).constructed = true;
    }

    connectedCallback(): void {
      (this as any).connected = true;
    }

    disconnectedCallback(): void {
      (this as any).disconnected = true;
    }

    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
      (this as any).attributeChange = [name, oldValue, newValue];
    }
  }

  expect(window.customElements).toBeInstanceOf(window.CustomElementRegistry);
  expect(window.customElements.get("x-el")).toBeUndefined();
  expect(window.customElements.define("x-el", CustomElement)).toBeUndefined();
  await expect(whenDefined).resolves.toBe(CustomElement);
  expect(window.customElements.get("x-el")).toBe(CustomElement);
  expect(window.customElements.getName(CustomElement)).toBe("x-el");
  expect(() => window.customElements.define("x-el", CustomElement)).toThrow(window.DOMException);

  const element = window.document.createElement("x-el") as any;

  expect(element).toBeInstanceOf(CustomElement);
  expect(element).toBeInstanceOf(window.HTMLElement);
  expect(element.constructed).toBe(true);
  expect(element.connected).toBeUndefined();

  window.document.body.appendChild(element);
  expect(element.connected).toBe(true);
  element.setAttribute("data-x", "1");
  expect(element.attributeChange).toEqual(["data-x", null, "1"]);
  element.removeAttribute("data-x");
  expect(element.attributeChange).toEqual(["data-x", "1", null]);
  element.remove();
  expect(element.disconnected).toBe(true);
});

it("matches :defined for built-in and defined custom elements", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<div></div><x-later></x-later><x-never></x-never><svg><x-svg></x-svg></svg>";
  const matching = () =>
    Array.from(document.body.querySelectorAll(":defined"), (element) => element.localName);
  expect(matching()).toEqual(["div", "svg", "x-svg"]);
  expect(document.querySelector("x-later:not(:defined)")?.localName).toBe("x-later");
  window.customElements.define("x-later", class extends window.HTMLElement {});
  expect(matching()).toEqual(["div", "x-later", "svg", "x-svg"]);
});

it("matches :defined by each element's custom element state, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = '<button is="x-button"></button><div is="plain"></div>';
  const defined = (element: { matches(selector: string): boolean }) => element.matches(":defined");
  const loose = document.createElement("x-loose");
  const withIs = document.createElement("div", { is: "x-div" });
  const withIsNS = document.createElementNS("http://www.w3.org/1999/xhtml", "p", { is: "x-p" });
  expect(Array.from(document.body.children, defined)).toEqual([false, false]);
  expect([defined(loose), defined(withIs), defined(withIsNS)]).toEqual([false, false, false]);
  // Reserved and uppercase names are not custom element names.
  expect(defined(document.createElement("font-face"))).toBe(true);
  expect(defined(document.createElementNS("http://www.w3.org/1999/xhtml", "X-LOOSE"))).toBe(true);

  // define() upgrades connected elements only; a disconnected one stays
  // undefined until it is upgraded, and so does its clone.
  window.customElements.define("x-loose", class extends window.HTMLElement {});
  expect(defined(loose)).toBe(false);
  expect(defined(loose.cloneNode() as typeof loose)).toBe(true);
  window.customElements.upgrade(loose);
  expect(defined(loose)).toBe(true);
  expect(defined(document.createElement("x-loose"))).toBe(true);
  expect(document.querySelectorAll(":not(:defined)")).toHaveLength(2);
  document.body.append(withIs);
  expect(document.querySelectorAll(":not(:defined)")).toHaveLength(3);
});

it("reports custom element constructor errors and leaves inert trees un-upgraded, as Chromium does", () => {
  const window = new Window('<x-bad id="a"></x-bad><x-good id="g"></x-good><x-bad id="b"></x-bad>');
  const { document } = window;
  const errors: string[] = [];
  window.addEventListener("error", (event) =>
    errors.push((event as unknown as { message: string }).message)
  );
  let runs = 0;
  const constructed: string[] = [];
  class Bad extends window.HTMLElement {
    constructor() {
      super();
      runs++;
      throw new Error(`bad ${runs}`);
    }
  }
  class Good extends window.HTMLElement {
    constructor() {
      super();
      constructed.push(this.id);
    }
  }
  window.customElements.define("x-good", Good);
  // Each failed upgrade is reported; define() returns and the rest upgrade.
  window.customElements.define("x-bad", Bad);
  expect(errors).toEqual(["Uncaught Error: bad 1", "Uncaught Error: bad 2"]);
  expect(constructed).toEqual(["g"]);
  // A failed element is not constructed again.
  window.customElements.define("x-other", class extends window.HTMLElement {});
  window.customElements.upgrade(document.body);
  document.body.append(document.getElementById("a")!);
  expect(runs).toBe(2);
  expect(document.querySelectorAll("x-bad:not(:defined)")).toHaveLength(2);
  // createElement() reports and returns an HTMLUnknownElement that failed.
  const created = document.createElement("x-bad");
  expect(errors).toHaveLength(3);
  expect(created).toBeInstanceOf(window.HTMLUnknownElement);
  expect(created.localName).toBe("x-bad");
  expect(created.matches(":defined")).toBe(false);
  expect(() => new Bad()).toThrow("bad 4");

  // Template contents and parsed documents have no registry.
  const template = document.createElement("template") as unknown as {
    innerHTML: string;
    content: DocumentFragment;
  };
  template.innerHTML = '<x-good id="t"></x-good>';
  const inTemplate = template.content.firstElementChild!;
  expect(inTemplate).not.toBeInstanceOf(Good);
  expect(inTemplate.matches(":defined")).toBe(false);
  const parsed = new window.DOMParser()
    .parseFromString("<x-good></x-good>", "text/html")
    .querySelector("x-good")!;
  expect(parsed).not.toBeInstanceOf(Good);
  expect(parsed.matches(":defined")).toBe(false);
  expect(constructed).toEqual(["g"]);
  // importNode() upgrades its copy once the attributes are in place, and an
  // element moved out of template contents is upgraded on insertion.
  const imported = document.importNode(template.content, true).firstElementChild!;
  expect(imported).toBeInstanceOf(Good);
  document.body.append(inTemplate);
  expect(document.getElementById("t")).toBeInstanceOf(Good);
  expect(constructed).toEqual(["g", "t", "t"]);
});

it("keeps a shadow root across an upgrade and clones only clonable shadow roots", () => {
  const window = new Window();
  const { document } = window;
  const seen: Array<string | undefined> = [];
  class Plain extends window.HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
    }
  }
  class Clonable extends window.HTMLElement {
    constructor() {
      super();
      seen.push(this.shadowRoot?.innerHTML);
      if (!this.shadowRoot) {
        this.attachShadow({ mode: "open", clonable: true });
      }
    }
  }
  class Failing extends window.HTMLElement {
    constructor() {
      super();
      throw new Error("upgrade failed");
    }
  }
  const plain = document.createElement("x-plain");
  plain.attachShadow({ mode: "open" }).innerHTML = "<b>plain</b>";
  const clonable = document.createElement("x-clonable");
  clonable.attachShadow({ mode: "open", clonable: true }).innerHTML = "<b>clonable</b>";
  const failing = document.createElement("x-failing");
  failing.attachShadow({ mode: "open" }).innerHTML = "<b>failing</b>";
  document.body.append(clonable, failing);
  const errors: unknown[] = [];
  window.addEventListener("error", (event) => {
    errors.push((event as InstanceType<typeof window.ErrorEvent>).error);
    event.preventDefault();
  });

  window.customElements.define("x-clonable", Clonable);
  window.customElements.define("x-failing", Failing);
  // The upgrade's constructor sees the element's shadow root.
  expect(seen).toEqual(["<b>clonable</b>"]);
  const upgraded = document.querySelector("x-clonable") as HTMLElement;
  expect(upgraded).toBeInstanceOf(Clonable);
  expect(upgraded.shadowRoot?.host).toBe(upgraded);
  // A failed upgrade keeps the element's wrapper and its shadow root.
  expect(document.querySelector("x-failing")).toBe(failing);
  expect(failing.shadowRoot?.innerHTML).toBe("<b>failing</b>");
  expect(failing.shadowRoot?.host).toBe(failing);
  expect(errors).toHaveLength(1);

  window.customElements.define("x-plain", Plain);
  const plainClone = plain.cloneNode(true) as HTMLElement;
  // A shadow root that is not clonable is not copied, so the constructor attaches its own.
  expect(plainClone).toBeInstanceOf(Plain);
  expect(plainClone.shadowRoot?.innerHTML).toBe("");
  const clonableClone = upgraded.cloneNode(true) as HTMLElement;
  expect(seen).toEqual(["<b>clonable</b>", "<b>clonable</b>"]);
  expect(clonableClone.shadowRoot?.innerHTML).toBe("<b>clonable</b>");
  expect(clonableClone.shadowRoot?.host).toBe(clonableClone);
});

it("upgrades clones of custom elements before cloneNode() and importNode() return", () => {
  const window = new Window();
  const { document } = window;
  class FancyTemplate extends window.HTMLTemplateElement {}
  class FancyButton extends window.HTMLButtonElement {}
  class Autonomous extends window.HTMLElement {}
  class Other extends window.HTMLElement {}
  window.customElements.define("fancy-template", FancyTemplate, { extends: "template" });
  window.customElements.define("fancy-button", FancyButton, { extends: "button" });
  window.customElements.define("x-autonomous", Autonomous);
  window.customElements.define("x-other", Other);

  const template = new FancyTemplate();
  expect(template.content).toBeInstanceOf(window.DocumentFragment);
  expect(template.cloneNode()).toBeInstanceOf(FancyTemplate);
  // The is value is not an attribute, yet clones and imports keep it.
  const button = document.createElement("button", { is: "fancy-button" });
  expect(button.cloneNode()).toBeInstanceOf(FancyButton);
  expect(document.importNode(button)).toBeInstanceOf(FancyButton);
  const host = document.createElement("div");
  host.append(button);
  const hostClone = host.cloneNode(true) as unknown as InstanceType<typeof window.Element>;
  expect(hostClone.firstElementChild).toBeInstanceOf(FancyButton);
  // An autonomous definition for the local name wins over the is value.
  const autonomous = document.createElement("x-autonomous", { is: "x-other" });
  expect(autonomous).toBeInstanceOf(Autonomous);
  expect(autonomous.cloneNode()).toBeInstanceOf(Autonomous);
  const prefixed = document.createElementNS("http://www.w3.org/1999/xhtml", "p:x-autonomous");
  expect(prefixed).toBeInstanceOf(Autonomous);
  expect(prefixed.cloneNode()).toBeInstanceOf(Autonomous);
});

it("runs a clone's constructor before attributeChangedCallback, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const log: string[] = [];
  class Observed extends window.HTMLElement {
    static observedAttributes = ["a", "b"];
    ready = false;
    constructor() {
      super();
      // An upgrade's constructor doesn't run attributeChangedCallback.
      this.setAttribute("b", "ctor");
      this.ready = true;
      log.push("constructor");
    }
    attributeChangedCallback(name: string, oldValue: string | null, value: string | null) {
      log.push(`${name}: ${oldValue} -> ${value}${this.ready ? "" : " before constructor"}`);
    }
    connectedCallback() {
      log.push("connected");
    }
  }
  window.customElements.define("x-observed", Observed);
  const template = document.createElement("template") as unknown as {
    innerHTML: string;
    content: DocumentFragment;
  };
  template.innerHTML = '<x-observed a="1" c="2"></x-observed>';

  // Lit's template clone: importNode() of the template's inert contents.
  const imported = document.importNode(template.content, true).firstElementChild;
  expect(imported).toBeInstanceOf(Observed);
  expect(log).toEqual(["constructor", "a: null -> 1", "b: null -> ctor"]);

  log.length = 0;
  const clone = (imported as InstanceType<typeof window.HTMLElement>).cloneNode(true);
  expect(clone).toBeInstanceOf(Observed);
  expect(log).toEqual(["constructor", "a: null -> 1", "b: null -> ctor"]);

  // Once connected, the copy's attribute changes run the callback directly.
  log.length = 0;
  document.body.append(clone);
  (clone as InstanceType<typeof window.HTMLElement>).setAttribute("a", "3");
  expect(log).toEqual(["connected", "a: 1 -> 3"]);
});

it("runs connected and disconnected callbacks only for upgraded elements, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const log: string[] = [];
  class Lifecycle extends window.HTMLElement {
    ready = false;
    constructor() {
      super();
      this.ready = true;
      log.push("constructor");
    }
    connectedCallback() {
      log.push(this.ready ? "connected" : "connected before constructor");
    }
    disconnectedCallback() {
      log.push(this.ready ? "disconnected" : "disconnected before constructor");
    }
  }
  window.customElements.define("x-lifecycle", Lifecycle);
  const template = document.createElement("template") as unknown as {
    innerHTML: string;
    content: DocumentFragment;
  };
  template.innerHTML = "<x-lifecycle></x-lifecycle>";

  // Moving the inert element out of template contents upgrades it on insertion.
  const element = template.content.firstElementChild!;
  expect(element).not.toBeInstanceOf(Lifecycle);
  document.body.append(element);
  expect(log).toEqual(["constructor", "connected"]);

  // An un-upgraded element in the document (one whose constructor threw) gets none.
  log.length = 0;
  element.remove();
  expect(log).toEqual(["disconnected"]);
  const pending = document.createElement("x-pending");
  document.body.append(pending);
  window.addEventListener("error", (event) => event.preventDefault());
  window.customElements.define(
    "x-pending",
    class extends window.HTMLElement {
      constructor() {
        super();
        throw new Error("failed");
      }
      connectedCallback() {
        log.push("pending connected");
      }
      disconnectedCallback() {
        log.push("pending disconnected");
      }
    }
  );
  pending.remove();
  document.body.append(pending);
  expect(log).toEqual(["disconnected"]);
});

it("upgrades a custom element in place, keeping its object identity, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const seen: unknown[] = [];
  class Upgraded extends window.HTMLElement {
    ready = true;
    constructor() {
      super();
      seen.push(this, this.shadowRoot);
    }
  }
  const element = document.createElement("x-upgraded") as HTMLElement & { early?: number };
  element.early = 1;
  const root = element.attachShadow({ mode: "open" });
  document.body.append(element);
  expect(element).not.toBeInstanceOf(Upgraded);
  window.customElements.define("x-upgraded", Upgraded);
  expect(seen).toEqual([element, root]);
  expect(element).toBeInstanceOf(Upgraded);
  expect((element as unknown as Upgraded).ready).toBe(true);
  expect(element.early).toBe(1);
  expect(document.querySelector("x-upgraded")).toBe(element);
  expect(element.matches(":defined")).toBe(true);

  // A customized built-in upgrades in place too.
  class Fancy extends window.HTMLButtonElement {}
  document.body.insertAdjacentHTML("beforeend", '<button is="x-fancy"></button>');
  const button = document.body.lastElementChild!;
  expect(button).not.toBeInstanceOf(Fancy);
  window.customElements.define("x-fancy", Fancy, { extends: "button" });
  expect(button).toBeInstanceOf(Fancy);
  expect(document.body.lastElementChild).toBe(button);

  // A constructor that throws after super() leaves the same object, failed.
  window.addEventListener("error", (event) => event.preventDefault());
  const failed = document.createElement("x-failed");
  document.body.append(failed);
  window.customElements.define(
    "x-failed",
    class extends window.HTMLElement {
      constructor() {
        super();
        throw new Error("failed");
      }
    }
  );
  expect(document.body.lastElementChild).toBe(failed);
  expect(failed.matches(":defined")).toBe(false);
});

it("runs attributeChangedCallback for an innerHTML-parsed element's attributes, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const log: string[] = [];
  class Parsed extends window.HTMLElement {
    static observedAttributes = ["a", "b"];
    constructor() {
      super();
      log.push("constructor");
    }
    attributeChangedCallback(name: string, oldValue: string | null, value: string | null) {
      log.push(`${name}: ${oldValue} -> ${value}`);
    }
    connectedCallback() {
      log.push("connected");
    }
  }
  window.customElements.define("x-parsed", Parsed);
  document.body.innerHTML = '<x-parsed a="1" c="2" b="3"></x-parsed>';
  expect(document.body.firstElementChild).toBeInstanceOf(Parsed);
  expect(log).toEqual(["constructor", "a: null -> 1", "b: null -> 3", "connected"]);
});

it("reports a TypeError when an upgrade's constructor misuses the construction stack", () => {
  const window = new Window();
  const errors: unknown[] = [];
  window.addEventListener("error", (event) =>
    errors.push((event as InstanceType<typeof window.ErrorEvent>).error)
  );
  let mode = "";
  class Element extends window.HTMLElement {
    constructor(nested = false) {
      if (mode === "before" && !nested) {
        new Element(true);
      }
      super();
      if (mode === "after" && !nested) {
        new Element(true);
      }
      if (mode === "other") {
        return window.document.createElement("span") as unknown as Element;
      }
    }
  }
  window.customElements.define("x-stack", Element);
  const instance = new Element();
  // The upgrade constructs the clone itself, so once a super() call took it
  // (the nested one in "before") it keeps the class's prototype, failed, as
  // in Chromium.
  for (mode of ["before", "after", "other"]) {
    const clone = instance.cloneNode() as HTMLElement;
    expect(clone).toBeInstanceOf(Element);
    expect(clone.matches(":defined")).toBe(false);
  }
  expect(errors.map((error) => (error as Error).name)).toEqual([
    "TypeError",
    "TypeError",
    "TypeError"
  ]);
});

it("creates the defined element for new on a custom element constructor", () => {
  const window = new Window();
  const { document } = window;
  const log: string[] = [];
  class Leaf extends window.HTMLElement {
    connectedCallback(): void {
      log.push(`connected ${this.localName}`);
    }
  }
  class FancyButton extends window.HTMLButtonElement {}
  window.customElements.define("x-leaf", Leaf);
  window.customElements.define("fancy-button", FancyButton, { extends: "button" });

  const leaf = new Leaf();
  expect(leaf.localName).toBe("x-leaf");
  expect(leaf.ownerDocument).toBe(document);

  // The constructed object is the element's wrapper, so the tree and the
  // lifecycle callbacks reach it, not a second wrapper for the node.
  const host = document.createElement("div");
  host.append(leaf);
  document.body.append(host);
  expect(host.firstChild).toBe(leaf);
  expect(document.querySelector("x-leaf")).toBe(leaf);
  expect(log).toEqual(["connected x-leaf"]);

  const button = new FancyButton();
  expect(button.localName).toBe("button");
  expect((button as unknown as Record<symbol, unknown>)[Symbol.for("isValue")]).toBe(
    "fancy-button"
  );
  // The is value serializes as an attribute, as in browsers, and clones keep it.
  expect(button.outerHTML).toBe('<button is="fancy-button"></button>');
  expect((button.cloneNode() as typeof button).outerHTML).toBe(
    '<button is="fancy-button"></button>'
  );
  const created = document.createElement("div", { is: "x-div" });
  expect(created.outerHTML).toBe('<div is="x-div"></div>');
  created.setAttribute("is", "other");
  expect(created.outerHTML).toBe('<div is="other"></div>');
});

it("notifies custom elements when moved between connected and detached parents", () => {
  const window = new Window();
  const calls: string[] = [];

  class MovingElement extends window.HTMLElement {
    connectedCallback(): void {
      calls.push("connected");
    }

    disconnectedCallback(): void {
      calls.push("disconnected");
    }
  }

  window.customElements.define("x-moving", MovingElement);
  const element = window.document.createElement("x-moving");
  const provider = window.document.createElement("div");
  const connectedParent = window.document.createElement("section");

  window.document.body.appendChild(element);
  provider.appendChild(element);
  window.document.body.appendChild(provider);
  window.document.body.appendChild(connectedParent);
  connectedParent.appendChild(element);

  expect(calls).toEqual(["connected", "disconnected", "connected", "disconnected", "connected"]);
});

it("runs callbacks for custom elements deep in shadow trees and plain markup only", () => {
  const window = new Window();
  const { document } = window;
  const calls: string[] = [];

  class LoggingElement extends window.HTMLElement {
    connectedCallback(): void {
      calls.push(`connected ${this.id}`);
    }

    disconnectedCallback(): void {
      calls.push(`disconnected ${this.id}`);
    }
  }
  class LoggingButton extends window.HTMLButtonElement {
    connectedCallback(): void {
      calls.push(`connected ${this.id}`);
    }

    disconnectedCallback(): void {
      calls.push(`disconnected ${this.id}`);
    }
  }

  window.customElements.define("x-logging", LoggingElement);
  window.customElements.define("x-logging-button", LoggingButton, { extends: "button" });
  // Plain elements have no callbacks, as in Chromium, whatever properties they have.
  const plain = document.createElement("div");
  (plain as unknown as { connectedCallback: () => void }).connectedCallback = () => {
    calls.push("plain connected");
  };
  const tree = document.createElement("section");
  tree.innerHTML = '<p>text<x-logging id="a"></x-logging></p><div><span id="host"></span></div>';
  const host = tree.querySelector("#host")!;
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<b><x-logging id="b"></x-logging></b>';
  const button = document.createElement("button", { is: "x-logging-button" });
  button.id = "c";
  host.appendChild(button);
  const plainTree = document.createElement("div");
  plainTree.innerHTML = "<p><span>only</span> plain <i>markup</i></p>";

  document.body.append(plain, plainTree, tree);
  plainTree.remove();
  document.body.insertBefore(tree, plain);
  tree.remove();

  expect(calls).toEqual([
    "connected a",
    "connected b",
    "connected c",
    // A move enqueues each element's disconnectedCallback and connectedCallback; each
    // element's queue runs in turn, as in Chromium.
    "disconnected a",
    "connected a",
    "disconnected b",
    "connected b",
    "disconnected c",
    "connected c",
    "disconnected a",
    "disconnected b",
    "disconnected c"
  ]);
});

it("connects custom elements in an adopted shadow host's shadow tree", () => {
  const window = new Window();
  const calls: string[] = [];

  class AdoptedElement extends window.HTMLElement {
    connectedCallback(): void {
      calls.push("connected");
    }

    disconnectedCallback(): void {
      calls.push("disconnected");
    }

    adoptedCallback(): void {
      calls.push("adopted");
    }
  }

  window.customElements.define("x-adopted-shadow", AdoptedElement);
  const host = window.document.createElement("div");
  host.attachShadow({ mode: "open" }).appendChild(new AdoptedElement());
  window.document.body.appendChild(host);
  const other = window.document.implementation.createHTMLDocument();
  other.body.appendChild(host);

  expect(calls).toEqual(["connected", "disconnected", "adopted", "connected"]);
});

it("uses lifecycle callbacks captured when a custom element is defined", () => {
  const window = new Window();
  const calls: string[] = [];

  class StableCallbacksElement extends window.HTMLElement {
    connectedCallback(): void {
      calls.push("defined-connected");
    }

    disconnectedCallback(): void {
      calls.push("defined-disconnected");
    }
  }

  window.customElements.define("x-stable-callbacks", StableCallbacksElement);
  const element = window.document.createElement("x-stable-callbacks");
  (element as unknown as { connectedCallback: () => void }).connectedCallback = () => {
    calls.push("instance-connected");
  };
  (element as unknown as { disconnectedCallback: () => void }).disconnectedCallback = () => {
    calls.push("instance-disconnected");
  };

  window.document.body.appendChild(element);
  element.remove();

  expect(calls).toEqual(["defined-connected", "defined-disconnected"]);
});

it("upgrades parsed custom elements when wrappers are created", () => {
  const window = new Window();
  const calls: string[] = [];

  class ParsedElement extends window.HTMLElement {
    connectedCallback(): void {
      calls.push("connected");
      this.attachShadow({ mode: "open" }).innerHTML = "<span>Shadow</span>";
    }
  }

  window.customElements.define("x-parsed", ParsedElement);
  window.document.body.innerHTML = "<x-parsed></x-parsed>";
  const element = window.document.body.firstElementChild as HTMLElement;

  expect(element).toBeInstanceOf(ParsedElement);
  expect(calls).toEqual(["connected"]);
  expect(element.shadowRoot?.innerHTML).toBe("<span>Shadow</span>");
});

it("keeps form named properties live after a customized built-in form upgrades", () => {
  const window = new Window();
  const host = window.document.createElement("div");
  host.innerHTML = '<form is="upgraded-form"><input name="field"><input name="status"></form>';
  window.document.body.appendChild(host);
  expect("field" in (host.firstElementChild as HTMLElement)).toBe(true);

  class UpgradedForm extends window.HTMLFormElement {
    get status(): string {
      return "class member";
    }
  }

  window.customElements.define("upgraded-form", UpgradedForm, { extends: "form" });
  const form = host.firstElementChild as UpgradedForm;
  const named = form as unknown as Record<string, unknown>;

  expect(form).toBeInstanceOf(UpgradedForm);
  expect(named.field).toBe(form.querySelector('[name="field"]'));
  expect(form.status).toBe("class member");

  form.querySelector('[name="field"]')?.remove();
  expect(form.elements?.length).toBe(1);
  expect("field" in form).toBe(false);
});

it("constructs customized built-in elements created with is options", () => {
  const window = new Window();

  class FancyButton extends window.HTMLButtonElement {
    constructed = true;
  }

  window.customElements.define("fancy-button", FancyButton, { extends: "button" });
  const button = window.document.createElement("button", { is: "fancy-button" });

  expect(button).toBeInstanceOf(FancyButton);
  expect(button).toBeInstanceOf(window.HTMLButtonElement);
  expect((button as unknown as Record<symbol, unknown>)[Symbol.for("isValue")]).toBe(
    "fancy-button"
  );
  expect((button as FancyButton).constructed).toBe(true);
});

it("late-upgrades connected customized built-in elements", () => {
  const window = new Window();
  const calls: string[] = [];

  const host = window.document.createElement("div");
  host.innerHTML = '<button is="late-button">Save</button>';
  window.document.body.appendChild(host);

  class LateButton extends window.HTMLButtonElement {
    constructed = true;

    connectedCallback(): void {
      calls.push(`connected:${this.textContent}`);
    }
  }

  expect(host.firstElementChild).toBeInstanceOf(window.HTMLButtonElement);
  expect(host.firstElementChild).not.toBeInstanceOf(LateButton);

  window.customElements.define("late-button", LateButton, { extends: "button" });
  const button = host.firstElementChild;

  expect(button).toBeInstanceOf(LateButton);
  expect((button as LateButton).constructed).toBe(true);
  expect(calls).toEqual(["connected:Save"]);
});

it("upgrades detached customized built-in subtrees on demand", () => {
  const window = new Window();
  const calls: string[] = [];
  const fragment = window.document.createDocumentFragment();
  const button = window.document.createElement("button", { is: "manual-button" });

  button.textContent = "Detached";
  fragment.appendChild(button);

  class ManualButton extends window.HTMLButtonElement {
    constructed = true;

    connectedCallback(): void {
      calls.push("connected");
    }
  }

  window.customElements.define("manual-button", ManualButton, { extends: "button" });
  expect(fragment.firstElementChild).not.toBeInstanceOf(ManualButton);

  window.customElements.upgrade(fragment);
  const upgraded = fragment.firstElementChild;

  expect(upgraded).toBeInstanceOf(ManualButton);
  expect((upgraded as ManualButton).constructed).toBe(true);
  expect(calls).toEqual([]);

  window.document.body.appendChild(fragment);
  expect(calls).toEqual(["connected"]);
});

describe("custom element names", () => {
  it("follow the HTML Standard's valid custom element names", async () => {
    const { customElements, HTMLElement } = new Window();
    for (const name of ["a-🅱", "x-é", "x-\u{10000}", "a-b.c_d", "annotation-xml-custom"]) {
      customElements.define(name, class extends HTMLElement {});
      expect(customElements.get(name)).toBeDefined();
    }
    for (const name of [
      "A-b",
      "a-B",
      "ab",
      "a-b c",
      "a-b/c",
      "1-a",
      "font-face",
      "missing-glyph"
    ]) {
      expect(() => customElements.define(name, class extends HTMLElement {})).toThrow(
        expect.objectContaining({ name: "SyntaxError" })
      );
      await expect(customElements.whenDefined(name)).rejects.toMatchObject({
        name: "SyntaxError"
      });
    }
    expect(customElements.get("X-É")).toBeUndefined();
  });
});

describe("attribute reactions", () => {
  it("pass the namespace to attributeChangedCallback, including for setAttributeNS", () => {
    const window = new Window();
    const calls: unknown[][] = [];
    class Observed extends window.HTMLElement {
      static observedAttributes = ["title"];
      attributeChangedCallback(...args: unknown[]) {
        calls.push(args);
      }
    }
    window.customElements.define("x-observed", Observed);
    const element = new Observed();
    element.title = "a";
    element.setAttributeNS("urn:x", "p:title", "b");
    element.removeAttribute("title");
    expect(calls).toEqual([
      ["title", null, "a", null],
      ["title", null, "b", "urn:x"],
      ["title", "a", null, null]
    ]);
  });

  it("reflect ARIA attributes as nullable strings", () => {
    const div = new Window().document.createElement("div");
    expect(div.ariaLabel).toBeNull();
    div.ariaLabel = "Close";
    div.ariaAutoComplete = "list";
    expect(div.getAttribute("aria-label")).toBe("Close");
    expect(div.getAttribute("aria-autocomplete")).toBe("list");
    div.ariaLabel = null;
    expect(div.hasAttribute("aria-label")).toBe(false);
  });

  it("reflect ARIA element references from IDs or explicitly set elements", () => {
    const { document } = new Window();
    document.body.innerHTML =
      '<div id="host" aria-labelledby="a missing b" aria-activedescendant="b"></div>' +
      '<span id="a"></span><span id="b"></span>';
    const host = document.getElementById("host")!;
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    expect(host.ariaLabelledByElements).toEqual([a, b]);
    expect(host.ariaActiveDescendantElement).toBe(b);
    // The same frozen array while its contents stay the same.
    const labelledBy = host.ariaLabelledByElements;
    expect(Object.isFrozen(labelledBy)).toBe(true);
    expect(host.ariaLabelledByElements).toBe(labelledBy);

    // Setting elements sets the attribute to "" and keeps the elements while
    // they are in scope; changing the attribute drops them.
    host.ariaLabelledByElements = [b];
    expect(host.getAttribute("aria-labelledby")).toBe("");
    expect(host.ariaLabelledByElements).toEqual([b]);
    b.remove();
    expect(host.ariaLabelledByElements).toEqual([]);
    document.body.append(b);
    host.setAttribute("aria-labelledby", "a");
    expect(host.ariaLabelledByElements).toEqual([a]);
    host.ariaActiveDescendantElement = null;
    expect(host.hasAttribute("aria-activedescendant")).toBe(false);
    expect(host.ariaActiveDescendantElement).toBeNull();
    expect(() => {
      host.ariaControlsElements = [document.createTextNode("x")] as never;
    }).toThrow(TypeError);
  });

  it("scope ElementInternals element references by shadow-including root", () => {
    const window = new Window();
    const { document } = window;
    let internals!: { ariaLabelledByElements: readonly unknown[] | null };
    class Custom extends window.HTMLElement {
      constructor() {
        super();
        internals = this.attachInternals() as unknown as typeof internals;
      }
    }
    window.customElements.define("x-internals", Custom);
    const custom = document.createElement("x-internals");
    document.body.append(custom);
    const inShadow = document.createElement("div");
    custom.attachShadow({ mode: "open" }).append(inShadow);
    const detached = document.createElement("div");
    internals.ariaLabelledByElements = [inShadow, detached] as never;
    expect(internals.ariaLabelledByElements).toEqual([inShadow]);
    expect(Object.isFrozen(internals.ariaLabelledByElements)).toBe(true);
    expect(internals.ariaLabelledByElements).toBe(internals.ariaLabelledByElements);
    document.body.append(detached);
    expect(internals.ariaLabelledByElements).toEqual([inShadow, detached]);
  });
});

describe("customElements.define", () => {
  it("validates its arguments and reads the definition once, in order", async () => {
    const window = new Window();
    const { customElements } = window;
    expect(() => (customElements.define as (...args: unknown[]) => void)()).toThrow(TypeError);
    expect(() => customElements.define("x-arrow", (() => {}) as never)).toThrow(TypeError);
    const badCallback = class extends window.HTMLElement {};
    Object.defineProperty(badCallback.prototype, "connectedCallback", { value: 1 });
    expect(() => customElements.define("x-bad", badCallback)).toThrow(TypeError);

    const reads: string[] = [];
    const prototype = new Proxy(window.HTMLElement.prototype, {
      get(target, key, receiver) {
        reads.push(String(key));
        return Reflect.get(target, key, receiver);
      }
    });
    function Logged() {}
    Logged.prototype = prototype;
    customElements.define("x-logged", Logged as never);
    expect(reads).toEqual([
      "connectedCallback",
      "disconnectedCallback",
      "connectedMoveCallback",
      "adoptedCallback",
      "attributeChangedCallback"
    ]);
    await expect(customElements.whenDefined("x-logged")).resolves.toBe(Logged);
  });

  it("runs connectedCallback when define() upgrades a parsed element never wrapped", () => {
    // No wrapper exists for <x-parsed> before define(), so the upgrade scan
    // creates the first one; it must still go through the upgrade reaction.
    const window = new Window("<x-parsed id=a></x-parsed><div><x-parsed id=b></x-parsed></div>");
    const calls: string[] = [];
    class Parsed extends window.HTMLElement {
      connectedCallback() {
        calls.push(`connected ${this.id}`);
      }
    }
    window.customElements.define("x-parsed", Parsed);
    expect(calls).toEqual(["connected a", "connected b"]);
    expect(window.document.getElementById("a")).toBeInstanceOf(Parsed);

    const detached = window.document.createElement("div");
    detached.innerHTML = "<x-later></x-later>";
    class Later extends window.HTMLElement {
      connectedCallback() {
        calls.push("connected later");
      }
    }
    window.customElements.define("x-later", Later);
    window.customElements.upgrade(detached);
    expect(detached.firstChild).toBeInstanceOf(Later);
    expect(calls).toEqual(["connected a", "connected b"]);
  });
});

describe("custom element reactions", () => {
  function setup() {
    const window = new Window(
      "<!DOCTYPE html><html><head><title>t</title></head><body></body></html>"
    );
    const { document } = window;
    const calls: string[] = [];
    class Logged extends window.HTMLElement {
      connectedCallback() {
        calls.push(`connected ${this.id}`);
      }
      disconnectedCallback() {
        calls.push(`disconnected ${this.id}:${this.isConnected}`);
      }
    }
    window.customElements.define("x-logged", Logged);
    const make = (id: string) => {
      const element = document.createElement("x-logged");
      element.id = id;
      return element;
    };
    return { window, document, calls, make };
  }

  // t254 p6b disc*: with no MutationObserver, replacing all children skipped the callbacks.
  it("run disconnectedCallback for children every replace-all path removes, as Chromium does", () => {
    const { window, document, calls, make } = setup();
    const { body } = document;
    const cases: [string, () => void][] = [
      ["textContent", () => (body.textContent = "")],
      ["replaceChildren()", () => body.replaceChildren()],
      ["replaceChildren(node)", () => body.replaceChildren(make("3"))],
      ["innerText", () => ((body.firstChild as HTMLElement).innerText = "x")]
    ];
    const results = cases.map(([name, replace]) => {
      body.textContent = "";
      if (name === "innerText") {
        body.appendChild(document.createElement("div")).append(make("1"));
      } else {
        body.append(make("1"), make("2"));
      }
      calls.length = 0;
      replace();
      return [name, [...calls]];
    });
    expect(results).toEqual([
      ["textContent", ["disconnected 1:false", "disconnected 2:false"]],
      ["replaceChildren()", ["disconnected 1:false", "disconnected 2:false"]],
      ["replaceChildren(node)", ["disconnected 1:false", "disconnected 2:false", "connected 3"]],
      ["innerText", ["disconnected 1:false"]]
    ]);

    // Nested in a removed child, and in <title>, which document.title replaces.
    body.textContent = "";
    body.appendChild(document.createElement("div")).append(make("nested"));
    document.querySelector("title")!.append(make("title"));
    calls.length = 0;
    body.textContent = "x";
    document.title = "new";
    expect(calls).toEqual(["disconnected nested:false", "disconnected title:false"]);

    // A detached parent has no connected custom elements to notify.
    const detached = document.createElement("div");
    detached.append(make("detached"));
    calls.length = 0;
    detached.textContent = "";
    detached.replaceChildren();
    expect(calls).toEqual([]);
    window.close();
  });

  it("run disconnectedCallback for the children document.open() removes", () => {
    const { window, document, calls, make } = setup();
    document.body.append(make("1"));
    calls.length = 0;
    document.open();
    document.write("<p>x");
    document.close();
    expect(calls).toEqual(["disconnected 1:false"]);
    window.close();
  });

  // t254 r4 t-ce-disconnect2 and p9 ceCallbackThrows: a throwing callback is reported
  // and the operation that queued it goes on.
  it("report an exception a callback throws and finish the operation, as Chromium does", () => {
    const window = new Window("<!DOCTYPE html><body><div id=host></div>");
    const { document } = window;
    const calls: string[] = [];
    const errors: string[] = [];
    window.addEventListener("error", (event) => {
      errors.push((event as unknown as { error: Error }).error.message);
      event.preventDefault();
    });
    class Throwing extends window.HTMLElement {
      static observedAttributes = ["a"];
      connectedCallback() {
        calls.push(`connected ${this.id}`);
        if (this.id === "boom") throw new Error("connected boom");
      }
      disconnectedCallback() {
        calls.push(`disconnected ${this.id}`);
        if (this.id === "boom") throw new Error("disconnected boom");
      }
      attributeChangedCallback() {
        calls.push(`attribute ${this.id}`);
        throw new Error("attribute boom");
      }
    }
    window.customElements.define("x-throwing", Throwing);
    const host = document.getElementById("host")!;
    const make = (id: string) => {
      const element = document.createElement("x-throwing");
      element.id = id;
      return element;
    };

    expect(() => host.append(make("boom"), make("b"))).not.toThrow();
    expect(host.children).toHaveLength(2);
    expect(() => host.firstElementChild!.remove()).not.toThrow();
    expect(host.children).toHaveLength(1);
    expect(() => host.firstElementChild!.setAttribute("a", "1")).not.toThrow();
    expect(host.firstElementChild!.getAttribute("a")).toBe("1");
    expect(calls).toEqual(["connected boom", "connected b", "disconnected boom", "attribute b"]);
    calls.length = 0;
    expect(() => (host.innerHTML = '<x-throwing id="boom"></x-throwing>')).not.toThrow();
    expect(host.firstElementChild!.id).toBe("boom");
    expect(() => (host.textContent = "")).not.toThrow();
    expect(host.childNodes).toHaveLength(0);
    expect(calls.sort()).toEqual(["connected boom", "disconnected b", "disconnected boom"]);
    expect(errors).toEqual([
      "connected boom",
      "disconnected boom",
      "attribute boom",
      "connected boom",
      "disconnected boom"
    ]);
    window.close();
  });

  // WPT custom-elements/reactions/with-exceptions.html
  it("run the reactions of a failed multi-node insertion's removals, as Chromium does", () => {
    const { window, document, calls, make } = setup();
    const root = document.documentElement;
    const text = root.appendChild(document.createTextNode(""));
    root.appendChild(make("1"));
    calls.length = 0;
    expect(() => text.before("", root)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
    // Chromium leaves the nodes parentless; the DOM Standard puts them in a fragment.
    expect(document.documentElement).toBeNull();
    expect(root.parentNode).toBeNull();
    expect(calls).toEqual(["disconnected 1:false"]);
    window.close();
  });

  it("upgrade define()'s candidates in shadow-including tree order, connected ones only", () => {
    const window = new Window("<!DOCTYPE html><body><x-up id=a><x-up id=c></x-up></x-up>");
    const { document } = window;
    const a = document.getElementById("a")!;
    a.attachShadow({ mode: "open" }).innerHTML = "<x-up id=b></x-up>";
    const removed = document.createElement("x-up");
    removed.id = "removed";
    document.body.append(removed);
    document.body.textContent = "";
    document.body.append(a);
    const order: string[] = [];
    class Up extends window.HTMLElement {
      connectedCallback() {
        order.push(this.id);
      }
    }
    window.customElements.define("x-up", Up);
    expect(order).toEqual(["a", "b", "c"]);
    expect(removed).not.toBeInstanceOf(Up);

    // An autonomous definition matches by local name, whatever the is value.
    const withIs = document.body.appendChild(document.createElement("x-auto", { is: "nodash" }));
    class Auto extends window.HTMLElement {}
    window.customElements.define("x-auto", Auto);
    expect(withIs).toBeInstanceOf(Auto);
    window.close();
  });
});
