import { describe, expect, it } from "vite-plus/test";
import { HTMLElement, Window } from "../index.js";

it("supports hasAttribute, classList, and dataset", () => {
  const window = new Window();
  const element = window.document.createElement("div");

  expect(element.hasAttribute("hidden")).toBe(false);
  element.setAttribute("hidden", "");
  expect(element.hasAttribute("hidden")).toBe(true);

  element.className = "panel selected";
  expect(element.classList.contains("panel")).toBe(true);
  expect(element.classList[0]).toBe("panel");
  expect(element.classList.item(1)).toBe("selected");
  expect(element.classList.item("x")).toBe("panel");
  element.classList.add("active", "panel");
  element.classList.remove("selected");
  expect(element.className).toBe("panel active");
  expect(element.classList[1]).toBe("active");
  expect(element.classList.toggle("active")).toBe(false);
  expect(element.classList.toggle("forced", true)).toBe(true);
  expect([...element.classList]).toEqual(["panel", "forced"]);
  expect([...element.classList.entries()]).toEqual([
    [0, "panel"],
    [1, "forced"]
  ]);
  expect([...element.classList.keys()]).toEqual([0, 1]);
  expect([...element.classList.values()]).toEqual(["panel", "forced"]);

  element.dataset.userId = "42";
  element.setAttribute("data-mode", "test");
  expect(element.getAttribute("data-user-id")).toBe("42");
  expect(element.dataset.userId).toBe("42");
  expect(element.dataset.mode).toBe("test");
  expect(Object.keys(element.dataset)).toEqual(["userId", "mode"]);
  delete element.dataset.userId;
  expect(element.hasAttribute("data-user-id")).toBe(false);
});

it("stringifies elements and shadow roots as their interface, as browsers do", () => {
  const window = new Window();
  const document = window.document;
  // Expected values recorded from Chromium.
  const expected: Array<[string, string]> = [
    ["a", "HTMLAnchorElement"],
    ["section", "HTMLElement"],
    ["nav", "HTMLElement"],
    ["b", "HTMLElement"],
    ["span", "HTMLSpanElement"],
    ["div", "HTMLDivElement"],
    ["base", "HTMLBaseElement"],
    ["embed", "HTMLEmbedElement"],
    ["blink", "HTMLUnknownElement"],
    ["applet", "HTMLUnknownElement"],
    ["image", "HTMLUnknownElement"],
    ["math", "HTMLUnknownElement"],
    ["svg", "HTMLUnknownElement"],
    ["foo", "HTMLUnknownElement"],
    ["x-foo", "HTMLElement"],
    ["big", "HTMLElement"],
    ["center", "HTMLElement"],
    ["tt", "HTMLElement"],
    ["marquee", "HTMLMarqueeElement"],
    ["font", "HTMLFontElement"],
    ["dir", "HTMLDirectoryElement"],
    ["frameset", "HTMLFrameSetElement"],
    ["plaintext", "HTMLElement"],
    ["rb", "HTMLElement"],
    ["summary", "HTMLElement"],
    ["template", "HTMLTemplateElement"],
    ["h3", "HTMLHeadingElement"],
    ["listing", "HTMLPreElement"]
  ];
  for (const [localName, name] of expected) {
    const element = document.createElement(localName);
    // Anchors stringify as their href, which is empty here.
    expect(String(element)).toBe(localName === "a" ? "" : `[object ${name}]`);
    expect(Object.prototype.toString.call(element)).toBe(`[object ${name}]`);
    expect(element instanceof window.HTMLUnknownElement).toBe(name === "HTMLUnknownElement");
  }
  const host = document.createElement("div");
  const shadowRoot = host.attachShadow({ mode: "open" });
  shadowRoot.innerHTML = "<b>x</b>";
  expect(String(shadowRoot)).toBe("[object ShadowRoot]");
  expect(String(document.createElementNS("http://www.w3.org/2000/svg", "svg"))).toBe(
    "[object SVGSVGElement]"
  );
  class FancyButton extends window.HTMLElement {}
  window.customElements.define("fancy-button", FancyButton);
  expect(String(document.createElement("fancy-button"))).toBe("[object HTMLElement]");
  // Links keep their own stringifier, which returns the URL.
  const link = document.createElement("a") as HTMLElement & { href: string };
  link.href = "https://example.test/page";
  expect(String(link)).toBe("https://example.test/page");
});

it("supports element collection search helpers", () => {
  const window = new Window(
    "<main><section class='item selected' name='panel'></section><section class='item'></section><aside class='item selected' name='panel'></aside></main>"
  );
  const main = window.document.querySelector("main") as HTMLElement;

  expect(
    [...window.document.getElementsByClassName("item selected")].map((node) => node.nodeName)
  ).toEqual(["SECTION", "ASIDE"]);
  expect([...main.getElementsByClassName("item")].map((node) => node.nodeName)).toEqual([
    "SECTION",
    "SECTION",
    "ASIDE"
  ]);
  expect([...window.document.getElementsByName("panel")].map((node) => node.nodeName)).toEqual([
    "SECTION",
    "ASIDE"
  ]);
  expect(main.firstElementChild?.closest("main")).toBe(main);
});

describe("Element.checkVisibility", () => {
  // Values checked against Chromium.
  it("reports elements without a box, under content-visibility: hidden, or hidden by request", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<div id=a>a</div><div style="display: none"><div id=b>b</div></div>` +
      `<div id=c style="display: contents">c</div><div style="opacity: 0"><div id=d>d</div></div>` +
      `<div id=e style="visibility: hidden">e</div>` +
      `<div style="content-visibility: hidden"><div id=f>f</div></div>`;
    const check = (id: string) => {
      const element = document.getElementById(id)!;
      return [
        element.checkVisibility(),
        element.checkVisibility({ checkOpacity: true }),
        element.checkVisibility({ visibilityProperty: true })
      ];
    };
    expect(["a", "b", "c", "d", "e", "f"].map(check)).toEqual([
      [true, true, true],
      [false, false, false],
      [false, false, false],
      [true, false, true],
      [true, true, false],
      [false, false, false]
    ]);
    expect(document.createElement("div").checkVisibility()).toBe(false);
  });

  it("walks the flat tree and follows mutations of ancestors", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<div id=open><span id=a>a</span></div><div id=closed><span id=b>b</span></div>` +
      `<div id=outer><p id=c>c</p></div>`;
    for (const [id, mode] of [
      ["open", "open"],
      ["closed", "closed"]
    ] as const) {
      const root = document.getElementById(id)!.attachShadow({ mode });
      root.innerHTML = `<div style="opacity: 0"><slot></slot></div>`;
    }
    // Like Chromium, slotted content inherits from its slot in either mode.
    expect(document.getElementById("a")!.checkVisibility({ checkOpacity: true })).toBe(false);
    expect(document.getElementById("b")!.checkVisibility({ checkOpacity: true })).toBe(false);
    expect(document.getElementById("a")!.checkVisibility()).toBe(true);

    const outer = document.getElementById("outer")!;
    const c = document.getElementById("c")!;
    expect(c.checkVisibility()).toBe(true);
    outer.style.display = "none";
    expect(c.checkVisibility()).toBe(false);
    outer.style.removeProperty("display");
    expect(c.checkVisibility()).toBe(true);
    c.style.visibility = "collapse";
    expect([c.checkVisibility(), c.checkVisibility({ checkVisibilityCSS: true })]).toEqual([
      true,
      false
    ]);
  });
});

it("supports adjacent insertion, outerHTML replacement, toggleAttribute, and innerText", () => {
  const window = new Window("<section><div id='target'><span>A</span></div></section>");
  const section = window.document.querySelector("section") as HTMLElement;
  const target = window.document.getElementById("target") as HTMLElement;
  const before = window.document.createElement("i");
  const after = window.document.createElement("b");

  expect(target.insertAdjacentElement("beforebegin", before)).toBe(before);
  target.insertAdjacentText("afterbegin", "Start ");
  target.insertAdjacentText("afterbegin", "");
  target.insertAdjacentHTML("beforeend", "<em>B</em> End");
  expect(target.insertAdjacentElement("afterend", after)).toBe(after);
  expect(target.toggleAttribute("hidden")).toBe(true);
  expect(target.toggleAttribute("hidden", false)).toBe(false);
  target.innerText = "Plain";
  target.outerHTML = "<article id='next'>Next</article><aside>Side</aside>";

  expect(section.innerHTML).toBe(
    '<i></i><article id="next">Next</article><aside>Side</aside><b></b>'
  );
  expect((window.document.getElementById("next") as HTMLElement).innerText).toBe("Next");
  expect(() => section.insertAdjacentHTML("middle", "<p></p>")).toThrow(window.DOMException);
});

it("converts classList.toggle, toggleAttribute and cloneNode flags with Boolean(), as in Chromium", () => {
  const document = new Window().document;
  const element = document.createElement("div");
  expect(element.classList.toggle("a", 1 as unknown as boolean)).toBe(true);
  expect(element.className).toBe("a");
  expect(element.classList.toggle("a", 0 as unknown as boolean)).toBe(false);
  expect(element.className).toBe("");
  expect(element.classList.toggle("b", null as unknown as boolean)).toBe(false);
  expect(element.className).toBe("");
  expect(element.toggleAttribute("h", "yes" as unknown as boolean)).toBe(true);
  expect(element.toggleAttribute("h", "" as unknown as boolean)).toBe(false);
  expect(element.hasAttribute("h")).toBe(false);

  element.innerHTML = "<p>x</p><p>y</p>";
  expect(element.cloneNode(1 as unknown as boolean).childNodes.length).toBe(2);
  expect(element.cloneNode({} as unknown as boolean).childNodes.length).toBe(2);
  expect(element.cloneNode("" as unknown as boolean).childNodes.length).toBe(0);
  expect(element.cloneNode(null as unknown as boolean).childNodes.length).toBe(0);
  expect(document.createTextNode("x").cloneNode(1 as unknown as boolean).textContent).toBe("x");
  expect(document.importNode(element, 1 as unknown as boolean).childNodes.length).toBe(2);
});

it("gives parsed elements the parser's namespace and SVG name case, as in Chromium", () => {
  const window = new Window();
  const document = new window.DOMParser().parseFromString(
    "<svg><title><b>t</b></title><desc><i>d</i></desc><foreignObject><p>f</p></foreignObject></svg>" +
      "<math><mi><b>q</b></mi><annotation-xml encoding='text/html'><p>z</p></annotation-xml></math>",
    "text/html"
  );
  expect(
    [...document.body.querySelectorAll("*")].map(
      (e) => `${e.localName}:${e.namespaceURI!.split("/").pop()}:${e.constructor.name}`
    )
  ).toEqual([
    "svg:svg:SVGSVGElement",
    "title:svg:SVGTitleElement",
    "b:xhtml:HTMLElement",
    "desc:svg:SVGDescElement",
    "i:xhtml:HTMLElement",
    "foreignObject:svg:SVGForeignObjectElement",
    "p:xhtml:HTMLParagraphElement",
    "math:MathML:MathMLElement",
    "mi:MathML:MathMLElement",
    "b:xhtml:HTMLElement",
    "annotation-xml:MathML:MathMLElement",
    "p:xhtml:HTMLParagraphElement"
  ]);
});

it("doesn't call replaced attribute methods from the runtime's own attribute changes", () => {
  // As in Chromium 158: classList, dataset, style, reflected properties, URL setters,
  // dialogs, serialization and cloning use the DOM's attribute algorithms directly.
  const window = new Window({ url: "http://localhost/" });
  const { document } = window;
  document.body.innerHTML = '<div id=d></div><dialog id=g></dialog><a id=a href="/x">a</a>';
  const prototype = window.Element.prototype as unknown as Record<string, Function>;
  const names = ["getAttribute", "hasAttribute", "setAttribute", "removeAttribute"];
  const saved = names.map((name) => prototype[name]);
  const calls: string[] = [];
  names.forEach((name, index) => {
    prototype[name] = function (this: unknown, ...args: unknown[]) {
      calls.push(`${name}:${String(args[0])}`);
      return saved[index].apply(this, args);
    };
  });
  try {
    const div = document.getElementById("d") as unknown as HTMLElement;
    div.classList.add("x");
    div.classList.toggle("y");
    div.dataset.foo = "1";
    delete div.dataset.foo;
    div.style.color = "red";
    div.hidden = true;
    div.tabIndex = 2;
    expect(div.outerHTML).toContain('class="x y"');
    (document.getElementById("a") as unknown as { pathname: string }).pathname = "/y";
    const dialog = document.getElementById("g") as unknown as { show(): void; close(): void };
    dialog.show();
    dialog.close();
    div.cloneNode(true);
  } finally {
    names.forEach((name, index) => {
      prototype[name] = saved[index];
    });
  }
  expect(calls).toEqual([]);
});

describe("attribute presence and long values", () => {
  it("answers hasAttribute and removeAttribute from the stored attribute", () => {
    const { document } = new Window("<!doctype html><body><div title=''></div>");
    const div = document.querySelector("div")!;
    expect(div.hasAttribute("title")).toBe(true);
    expect(div.hasAttribute("TITLE")).toBe(true);
    expect(div.hasAttribute("lang")).toBe(false);
    div.removeAttribute("lang");
    div.removeAttribute("TITLE");
    expect(div.hasAttribute("title")).toBe(false);
    // An element still waiting for its first insertion answers from its pending attributes.
    const fresh = document.createElement("span");
    fresh.setAttribute("data-x", "");
    expect(fresh.hasAttribute("data-x")).toBe(true);
    fresh.removeAttribute("data-x");
    expect(fresh.hasAttribute("data-x")).toBe(false);
  });

  it("keeps long values with any characters whole", () => {
    const { document } = new Window("<!doctype html><body><div></div>");
    const div = document.querySelector("div")!;
    // Past the inline buffer of a native string argument: ASCII, two- and four-byte
    // characters, and a lone surrogate, which becomes U+FFFD as in a UTF-8 round trip.
    for (const value of [
      "a".repeat(300),
      "é".repeat(400),
      "😀".repeat(300),
      "\ud800".repeat(300)
    ]) {
      div.setAttribute("title", value);
      expect(div.getAttribute("title")).toBe(value.replace(/\ud800/g, "�"));
      div.className = `${value} b`;
      expect(div.classList.contains("b")).toBe(true);
    }
    div.innerHTML = `<i>${"é".repeat(500)}</i>`;
    expect(div.textContent).toBe("é".repeat(500));
  });
});

it("finds no null-namespace attribute where only a namespaced one has its name", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  const namespace = "https://example.com/attributes";
  element.setAttributeNS(namespace, "onclick", "namespaced");
  expect(element.getAttributeNS(null, "onclick")).toBeNull();
  expect(element.getAttributeNS(namespace, "onclick")).toBe("namespaced");
  element.setAttributeNS(null, "onclick", "plain");
  expect(element.getAttributeNS(null, "onclick")).toBe("plain");
  expect(element.getAttributeNS(namespace, "onclick")).toBe("namespaced");
});

it("updates attribute name lowercasing when an element is adopted between HTML and XML documents", () => {
  const window = new Window();
  const { document } = window;
  const xml = document.implementation.createDocument(null, "root");
  const el = document.createElement("div");

  xml.adoptNode(el);
  el.setAttribute("Foo", "v");
  expect(el.getAttributeNames()).toEqual(["Foo"]);
  expect(el.getAttributeNS(null, "Foo")).toBe("v");

  document.adoptNode(el);
  el.setAttribute("Bar", "w");
  expect(el.getAttributeNS(null, "bar")).toBe("w");
  expect(el.getAttributeNS(null, "Bar")).toBeNull();
});

it("restores window and form named properties on same-value setAttribute after expando deletion", () => {
  const window = new Window();
  const { document } = window;
  const record = window as unknown as Record<string, unknown>;

  record.myUniqueKey = 1;
  const div = document.body.appendChild(document.createElement("div"));
  div.id = "myUniqueKey";
  expect(record.myUniqueKey).toBe(1);
  delete record.myUniqueKey;
  div.setAttribute("id", "myUniqueKey");
  expect(record.myUniqueKey).toBe(div);

  const form = document.body.appendChild(document.createElement("form")) as unknown as HTMLElement &
    Record<string, unknown>;
  const input = form.appendChild(document.createElement("input"));
  form.myField = 1;
  input.setAttribute("name", "myField");
  expect(form.myField).toBe(1);
  delete form.myField;
  input.setAttribute("name", "myField");
  expect(form.myField).toBe(input);
});

it("handles absent, removed, re-added, case-sensitive SVG, and contenteditable attributes accurately", () => {
  const window = new Window();
  const { document } = window;
  const div = document.body.appendChild(document.createElement("div"));

  expect(div.hasAttribute("data-state")).toBe(false);
  expect(div.getAttribute("data-state")).toBeNull();
  div.removeAttribute("data-state");

  div.setAttribute("data-state", "open");
  expect(div.hasAttribute("data-state")).toBe(true);
  expect(div.getAttribute("data-state")).toBe("open");
  div.removeAttribute("data-state");
  expect(div.hasAttribute("data-state")).toBe(false);
  expect(div.getAttribute("data-state")).toBeNull();
  div.setAttribute("data-state", "closed");
  expect(div.getAttribute("data-state")).toBe("closed");

  // SVG case-sensitive attributes and non-ASCII names.
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  document.body.appendChild(svg);
  svg.setAttribute("viewBox", "0 0 10 10");
  expect(svg.hasAttribute("viewBox")).toBe(true);
  expect(svg.getAttribute("viewBox")).toBe("0 0 10 10");
  expect(svg.hasAttribute("viewbox")).toBe(false);
  svg.setAttribute("data-café", "yes");
  expect(svg.getAttribute("data-café")).toBe("yes");
  svg.removeAttribute("data-café");
  expect(svg.getAttribute("data-café")).toBeNull();

  // Deferred (isolated) and connected contenteditable state.
  const isolated = document.createElement("div");
  expect(isolated.isContentEditable).toBe(false);
  isolated.setAttribute("contenteditable", "true");
  expect(isolated.isContentEditable).toBe(true);
  document.body.appendChild(isolated);
  expect(isolated.isContentEditable).toBe(true);
  isolated.removeAttribute("contenteditable");
  expect(isolated.isContentEditable).toBe(false);
});

it("handles Bloom-accelerated matches()/closest(), parentElement/getRootNode(), and sheetless checkVisibility()", () => {
  const window = new Window();
  const { document } = window;
  const root = document.createElement("div");
  root.setAttribute("data-v-app", "");
  const child = document.createElement("span");
  child.setAttribute("data-role", "item");
  root.appendChild(child);
  document.body.appendChild(root);

  // parentElement and getRootNode fast paths through TreeLinks (including ShadowRoot + composed).
  expect(child.parentElement).toBe(root);
  expect(document.documentElement.parentElement).toBeNull();
  expect(child.getRootNode()).toBe(document);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  const inner = document.createElement("em");
  shadow.appendChild(inner);
  expect(inner.parentElement).toBeNull();
  expect(inner.getRootNode()).toBe(shadow);
  expect(inner.getRootNode({ composed: true })).toBe(document);

  // Bloom-accelerated attribute selectors in matches() and closest(), including SVG/XML case and invalid selectors.
  expect(child.matches("[data-agent-hidden], [data-agent-secret]")).toBe(false);
  expect(child.closest("[data-agent-hidden], [data-agent-secret]")).toBeNull();
  expect(child.closest("[data-v-app]")).toBe(root);
  expect(root.matches("[data-v-app]")).toBe(true);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 10 10");
  root.appendChild(svg);
  expect(svg.matches("[viewBox]")).toBe(true);
  expect(svg.matches("[viewbox]")).toBe(true);
  expect(svg.closest("[viewbox]")).toBe(svg);
  const xml = document.implementation.createDocument(null, "root");
  const xmlEl = xml.documentElement!.appendChild(xml.createElement("item"));
  xmlEl.setAttribute("DATA-MIXED", "1");
  expect(xmlEl.matches("[DATA-MIXED]")).toBe(true);
  expect(xmlEl.closest("[DATA-MIXED]")).toBe(xmlEl);
  child.setAttributeNS(null, "DATA-MIXED", "1");
  expect(child.matches("[data-mixed]")).toBe(false);
  expect(() => child.matches("[123]")).toThrow(window.DOMException);
  expect(() => child.closest("[123]")).toThrow(window.DOMException);
  // Unsupported `s` modifier and non-CSS whitespace (`\u00a0`) must not bypass validation or Bloom.
  const probe = document.body.appendChild(document.createElement("div"));
  expect(() => probe.matches("[x=a s]")).toThrow(window.DOMException);
  expect(() => probe.closest("[x=a s]")).toThrow(window.DOMException);
  probe.setAttribute("x", "a");
  expect(() => probe.matches("[x=a s]")).toThrow(window.DOMException);
  expect(() => probe.closest("[x=a s]")).toThrow(window.DOMException);
  probe.removeAttribute("x");
  probe.setAttribute("x\u00a0", "foo");
  expect(probe.matches("[x\u00a0=foo]")).toBe(true);
  expect(probe.closest("[x\u00a0=foo]")).toBe(probe);

  // getRootNode() coerces truthy composed values and evaluates getters before reading receiver state.
  expect(inner.getRootNode({ composed: 1 as unknown as boolean })).toBe(document);
  expect(inner.getRootNode({ composed: "false" as unknown as boolean })).toBe(document);
  const otherDoc = document.implementation.createHTMLDocument("other");
  const moved = document.createElement("div");
  document.body.appendChild(moved);
  const adoptedRoot = moved.getRootNode({
    get composed() {
      otherDoc.body.appendChild(moved);
      return false;
    }
  });
  expect(adoptedRoot).toBe(otherDoc);

  // Inline style scanner falls back conservatively on malformed unquoted url() and recognizes -moz- aliases.
  const badUrl = document.body.appendChild(document.createElement("div"));
  badUrl.setAttribute("style", "background:url(a();display:none;foo:)");
  expect(badUrl.checkVisibility()).toBe(false);
  expect(window.getComputedStyle(badUrl).display).toBe("none");
  const moz = document.body.appendChild(document.createElement("div"));
  moz.setAttribute("style", "-moz-transform:translateX(1px)");
  expect(window.getComputedStyle(moz).transform).toBe("matrix(1, 0, 0, 1, 1, 0)");

  // Sheetless checkVisibility() matches Stylo across hidden, display:none, visibility, opacity, and style sheet rules.
  expect(child.checkVisibility()).toBe(true);
  expect(child.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).toBe(true);
  root.style.opacity = "0";
  expect(child.checkVisibility()).toBe(true);
  expect(child.checkVisibility({ checkOpacity: true })).toBe(false);
  root.style.opacity = "";
  root.style.visibility = "hidden";
  expect(child.checkVisibility()).toBe(true);
  expect(child.checkVisibility({ checkVisibilityCSS: true })).toBe(false);
  root.style.visibility = "";
  const style = document.createElement("style");
  style.textContent = "[data-role='item'] { display: none; }";
  document.head.appendChild(style);
  expect(child.checkVisibility()).toBe(false);
  window.close();
});

it("keeps matches() answers once a type selector is rejected by local name", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    '<ul><li class="x">one</li></ul><svg><clipPath></clipPath></svg><my_el></my_el><my-el></my-el>';
  const li = document.querySelector("li")!;
  const clipPath = document.querySelector("svg")!.firstElementChild!;
  const underscore = document.querySelector("my_el")!;
  const hyphen = document.querySelector("my-el")!;
  // The local-name check starts at a selector's second use, so each one is asked three times.
  const ask = (element: { matches(selector: string): boolean }, selector: string): unknown[] => {
    const answers: unknown[] = [];
    for (let round = 0; round < 3; round++) {
      try {
        answers.push(element.matches(selector));
      } catch (error) {
        answers.push((error as Error).name);
      }
    }
    return answers;
  };
  const always = (answer: unknown): unknown[] => [answer, answer, answer];

  for (const selector of ["li", "LI", " li ", "li.x", "li:not(.y)", "li:is(ul > *)"]) {
    expect(ask(li, selector), selector).toEqual(always(true));
    expect(ask(clipPath, selector), selector).toEqual(always(false));
  }
  // The first name of these isn't the type of the element they match.
  for (const selector of ["ul li", "ul > li", "td, li", "td,li", "*|li", "l\\69"]) {
    expect(ask(li, selector), selector).toEqual(always(true));
  }
  // Outside the HTML namespace a type name matches ignoring ASCII case.
  for (const selector of ["clippath", "clipPath", "CLIPPATH"]) {
    expect(ask(clipPath, selector), selector).toEqual(always(true));
  }
  // An underscore continues a name, and a hyphenated name isn't its first part.
  expect(ask(underscore, "my_el")).toEqual(always(true));
  expect(ask(underscore, "my")).toEqual(always(false));
  expect(ask(hyphen, "my-el")).toEqual(always(true));
  expect(ask(hyphen, "my_el")).toEqual(always(false));
  // An invalid selector throws for every element, whatever its name.
  for (const selector of ["td[", "td:nope(", "td >", "li..x"]) {
    expect(ask(li, selector), selector).toEqual(always("SyntaxError"));
    expect(ask(clipPath, selector), selector).toEqual(always("SyntaxError"));
  }
  window.close();
});
