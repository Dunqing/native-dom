import { expect, it } from "vite-plus/test";
import { type Element, type HTMLTemplateElement, Window } from "./index.js";

// Expected values are Chromium 158's.

function setup() {
  const window = new Window({ url: "http://localhost/" });
  const { document } = window;
  const log: string[] = [];
  class Logged extends window.HTMLElement {
    static observedAttributes = ["a"];
    connectedCallback(): void {
      log.push(
        `conn:${this.id}:sib=${(this.nextSibling as Element | null)?.id ?? null}:par=${this.parentNode?.childNodes.length}`
      );
    }
    disconnectedCallback(): void {
      log.push(`disc:${this.id}:${this.isConnected}:${this.parentNode?.nodeName ?? null}`);
    }
    attributeChangedCallback(_name: string, _old: string | null, value: string | null): void {
      log.push(`attr:${this.id}:${value}`);
    }
  }
  window.customElements.define("z-a", Logged);
  const make = (id: string) => {
    const element = document.createElement("z-a");
    element.id = id;
    return element;
  };
  return { window, document, log, make, Logged };
}

it("inserts every node of an operation before running connectedCallback", () => {
  const { document, log, make } = setup();
  const fragment = document.createDocumentFragment();
  fragment.append(make("1"), make("2"), make("3"));
  log.length = 0;
  document.body.appendChild(fragment);
  expect(log).toEqual(["conn:1:sib=2:par=3", "conn:2:sib=3:par=3", "conn:3:sib=null:par=3"]);

  document.body.replaceChildren();
  log.length = 0;
  document.body.append(make("4"), make("5"));
  expect(log).toEqual(["conn:4:sib=5:par=2", "conn:5:sib=null:par=2"]);

  log.length = 0;
  document.body.replaceChildren(make("6"), make("7"));
  expect(log).toEqual([
    "disc:4:false:null",
    "disc:5:false:null",
    "conn:6:sib=7:par=2",
    "conn:7:sib=null:par=2"
  ]);

  document.body.replaceChildren();
  log.length = 0;
  document.body.insertAdjacentHTML("beforeend", "<z-a id=8></z-a><z-a id=9></z-a>");
  expect(log).toEqual(["conn:8:sib=9:par=2", "conn:9:sib=null:par=2"]);

  document.body.replaceChildren();
  const x = document.body.appendChild(document.createElement("i"));
  log.length = 0;
  x.before(make("b1"), make("b2"));
  x.after(make("a1"), make("a2"));
  expect(log).toEqual([
    "conn:b1:sib=b2:par=3",
    "conn:b2:sib=:par=3",
    "conn:a1:sib=a2:par=5",
    "conn:a2:sib=null:par=5"
  ]);
});

it("runs an element's queued reactions in order when a callback changes it", () => {
  const { document } = setup();
  const log: string[] = [];
  const window = document.defaultView!;
  class Setter extends window.HTMLElement {
    static observedAttributes = ["a"];
    connectedCallback(): void {
      log.push(`conn:${this.id}:${this.getAttribute("a")}`);
      if (this.id === "s1") {
        (this.nextSibling as unknown as Element).setAttribute("a", "from-s1");
        log.push("after setAttribute");
      }
    }
    attributeChangedCallback(_name: string, _old: string | null, value: string | null): void {
      log.push(`attr:${this.id}:${value}`);
    }
  }
  window.customElements.define("z-s", Setter);
  const s1 = document.createElement("z-s");
  s1.id = "s1";
  const s2 = document.createElement("z-s");
  s2.id = "s2";
  const pair = document.createDocumentFragment();
  pair.append(s1, s2);
  document.body.appendChild(pair);
  expect(log).toEqual(["conn:s1:null", "conn:s2:from-s1", "attr:s2:from-s1", "after setAttribute"]);
});

it("runs each element's adoption reactions together, after the move", () => {
  const { document, log, make, Logged } = setup();
  (Logged.prototype as unknown as { adoptedCallback(): void }).adoptedCallback = () =>
    log.push("adopted (added after define, not called)");
  const element = document.body.appendChild(make("1"));
  element.append(make("11"));
  log.length = 0;
  const other = document.implementation.createHTMLDocument();
  other.body.appendChild(element);
  log.push("--");
  document.body.appendChild(element);
  expect(log).toEqual([
    "disc:1:true:BODY",
    "conn:1:sib=null:par=1",
    "disc:11:true:Z-A",
    "conn:11:sib=null:par=1",
    "--",
    "disc:1:true:BODY",
    "conn:1:sib=null:par=1",
    "disc:11:true:Z-A",
    "conn:11:sib=null:par=1"
  ]);
});

it("upgrades parsed elements with reactions, connected or not", () => {
  const { window, document, log } = setup();
  class Parsed extends window.HTMLElement {
    static observedAttributes = ["a"];
    constructor() {
      super();
      log.push(`ctor:${this.id}:${this.parentNode?.nodeName ?? null}`);
    }
    connectedCallback(): void {
      log.push(`conn:${this.id}`);
    }
    attributeChangedCallback(_name: string, _old: string | null, value: string | null): void {
      log.push(`attr:${this.id}:${value}`);
    }
  }
  window.customElements.define("p-a", Parsed);
  const host = document.createElement("div");
  host.innerHTML = "<p-a id=1 a=x><p-a id=2></p-a></p-a>";
  log.push("--");
  document.body.innerHTML = "<p-a id=3></p-a><p-a id=4></p-a>";
  expect(log).toEqual([
    "ctor:1:DIV",
    "attr:1:x",
    "ctor:2:P-A",
    "--",
    "ctor:3:BODY",
    "conn:3",
    "ctor:4:BODY",
    "conn:4"
  ]);
});

it("reports a parsed constructor that fails, keeping the definition's prototype", () => {
  const { window, document } = setup();
  const errors: string[] = [];
  window.addEventListener("error", (event) => {
    errors.push((event as unknown as { error?: Error }).error?.name ?? "");
    event.preventDefault();
  });
  class Other extends window.HTMLElement {
    constructor() {
      super();
      return document.createElement("div");
    }
  }
  class Throws extends window.HTMLElement {
    constructor() {
      super();
      throw new Error("no");
    }
  }
  window.customElements.define("q-a", Other);
  window.customElements.define("q-b", Throws);
  document.body.innerHTML = "<q-a></q-a><q-b></q-b>";
  expect(errors).toEqual(["TypeError", "Error"]);
  const [other, throws] = document.body.children;
  expect(other).toBeInstanceOf(Other);
  expect(other!.matches(":defined")).toBe(false);
  expect(throws).toBeInstanceOf(Throws);
  expect(throws!.matches(":defined")).toBe(false);
});

it("doesn't upgrade an element whose is attribute was set after creation", () => {
  const { window, document } = setup();
  class Fancy extends window.HTMLButtonElement {}
  window.customElements.define("x-fancy", Fancy, { extends: "button" });
  const button = document.createElement("button");
  button.setAttribute("is", "x-fancy");
  document.body.appendChild(button);
  expect(button).not.toBeInstanceOf(Fancy);
  document.body.innerHTML = '<button is="x-fancy"></button>';
  expect(document.body.firstChild).toBeInstanceOf(Fancy);
});

it("leaves custom elements in a clone of template contents un-upgraded", () => {
  const { window, document } = setup();
  let constructed = 0;
  class Inert extends window.HTMLElement {
    constructor() {
      super();
      constructed++;
    }
  }
  window.customElements.define("t-x", Inert);
  document.body.innerHTML = "<template><t-x></t-x></template>";
  const template = document.body.firstChild as unknown as HTMLTemplateElement;
  const clone = template.content.cloneNode(true);
  expect(clone.firstChild).not.toBeInstanceOf(Inert);
  expect(constructed).toBe(0);
  const imported = document.importNode(template.content, true);
  expect(imported.firstChild).toBeInstanceOf(Inert);
  expect(constructed).toBe(1);
  document.body.appendChild(clone);
  expect(document.body.lastChild).toBeInstanceOf(Inert);
  expect(constructed).toBe(2);
});

it("lists the labels of a form-associated custom element", () => {
  const { window, document } = setup();
  class Field extends window.HTMLElement {
    static formAssociated = true;
    internals = this.attachInternals();
  }
  window.customElements.define("f-a", Field);
  document.body.innerHTML = "<label id=l1><f-a id=f></f-a></label><label id=l2 for=f></label>";
  const field = document.getElementById("f") as unknown as Field;
  expect([...field.internals.labels!].map((label) => label.id)).toEqual(["l1", "l2"]);
  expect((document.getElementById("l2") as unknown as { control: unknown }).control).toBe(field);
  const detached = new Field();
  expect(detached.internals.labels!.length).toBe(0);
});

it("validates define()'s extends and getName()'s argument", () => {
  const { window } = setup();
  const name = (error: () => unknown) => {
    try {
      error();
      return "ok";
    } catch (thrown) {
      return (thrown as Error).name;
    }
  };
  const define = (extendsName: string) => () =>
    window.customElements.define(
      `x-${Math.random().toString(36).slice(2)}`,
      class extends window.HTMLElement {},
      { extends: extendsName }
    );
  expect(name(define("z-a"))).toBe("NotSupportedError");
  expect(name(define("bgsound"))).toBe("NotSupportedError");
  expect(name(define("nope"))).toBe("NotSupportedError");
  expect(name(define("P"))).toBe("NotSupportedError");
  expect(name(define("p"))).toBe("ok");
  expect(name(() => window.customElements.getName(5 as never))).toBe("TypeError");
  expect(name(() => (window.customElements.get as () => unknown)())).toBe("TypeError");
});

it("runs only the callbacks a definition was defined with", () => {
  const { window, document } = setup();
  const log: string[] = [];
  class Late extends window.HTMLElement {}
  window.customElements.define("l-a", Late);
  (Late.prototype as unknown as { connectedCallback(): void }).connectedCallback = () =>
    log.push("late");
  document.body.appendChild(new Late()).remove();
  expect(log).toEqual([]);
});

it("keeps form.elements' custom controls without wrapping the document", () => {
  const { window, document } = setup();
  class Field extends window.HTMLElement {
    static formAssociated = true;
  }
  window.customElements.define("f-b", Field);
  document.body.innerHTML =
    "<form id=f><input name=a><f-b name=b></f-b></form><section><p><span>x</span></p></section>";
  const form = document.getElementById("f") as unknown as { elements: Iterable<Element> };
  expect([...form.elements].map((element) => element.localName)).toEqual(["input", "f-b"]);
});

it("dispatches slotchange after the operation's connectedCallback", async () => {
  const { window, document } = setup();
  const lifecycle: string[] = [];
  class Host extends window.HTMLElement {
    constructor() {
      super();
      const shadow = this.attachShadow({ mode: "open" });
      shadow.innerHTML = '<slot name="image"></slot>';
      shadow.firstChild!.addEventListener("slotchange", () => {
        lifecycle.push(`slotchange.${this.isConnected}`);
      });
    }
    connectedCallback(): void {
      lifecycle.push("connected");
    }
  }
  window.customElements.define("s-host", Host);
  const host = document.createElement("s-host");
  host.innerHTML = '<img slot="image">';
  document.body.appendChild(host);
  // At the mutation observer microtask, as in Chromium.
  expect(lifecycle).toEqual(["connected"]);
  await Promise.resolve();
  expect(lifecycle).toEqual(["connected", "slotchange.true"]);
});
