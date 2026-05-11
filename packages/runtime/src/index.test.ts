import { describe, expect, it } from "vitest";
import {
  CSSMediaRule,
  CSSStyleRule,
  Comment,
  DocumentType,
  DocumentFragment,
  HTMLButtonElement,
  HTMLCanvasElement,
  HTMLFormElement,
  HTMLElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLinkElement,
  HTMLScriptElement,
  HTMLStyleElement,
  HTMLTableCellElement,
  HTMLTableElement,
  HTMLTableRowElement,
  HTMLTableSectionElement,
  HTMLTemplateElement,
  PopStateEvent,
  ShadowRoot,
  Text,
  Window,
  getRuntimeStats,
  resetRuntimeStats
} from "./index.js";

describe("runtime wrappers", () => {
  it("wraps parsed body content from the native core", () => {
    const window = new Window("<main id='app'><p>Hello <b>DOM</b></p></main>");

    const app = window.document.getElementById("app");

    expect(app).toBeInstanceOf(HTMLElement);
    expect(app?.nodeName).toBe("MAIN");
    expect(app?.textContent).toBe("Hello DOM");
    expect(window.document.body.innerHTML).toBe(
      '<main id="app"><p>Hello <b>DOM</b></p></main>'
    );
  });

  it("preserves wrapper identity for repeated queries", () => {
    const window = new Window("<button id='save'>Save</button>");

    expect(window.document.querySelector("#save")).toBe(
      window.document.getElementById("save")
    );
  });

  it("profiles runtime operation counters when enabled", () => {
    resetRuntimeStats(true);
    try {
      const window = new Window();
      const element = window.document.createElement("div");
      element.setAttribute("data-kind", "profile");
      element.textContent = "Hello";
      window.document.body.appendChild(element);

      const stats = getRuntimeStats();
      expect(stats.nativeCalls.parseHtmlDocumentNative).toBe(1);
      expect(stats.nativeCalls.createElement).toBe(1);
      expect(stats.nativeCalls.setAttribute).toBe(1);
      expect(stats.nativeCalls.setTextContent).toBe(1);
      expect(stats.nativeCalls.appendChild).toBe(1);
      expect(stats.operations.createElement).toBe(1);
      expect(stats.operations.setAttribute).toBe(1);
      expect(stats.operations.textContentSet).toBe(1);
      expect(stats.operations.appendChild).toBe(1);
      expect(stats.operations.mutationBumps).toBe(3);
      expect(stats.wrappers.created).toBeGreaterThanOrEqual(3);
      expect(stats.wrappers.byKind.DIV).toBe(1);
    } finally {
      resetRuntimeStats(false);
    }
  });

  it("returns lazy node lists from querySelectorAll", () => {
    const window = new Window("<ul><li class='item'>A</li><li class='item'>B</li></ul>");

    const list = window.document.querySelectorAll(".item");

    expect(list.length).toBe(2);
    expect(list.item(0)?.textContent).toBe("A");
    expect([...list].map((item) => item.textContent)).toEqual(["A", "B"]);
    expect(Array.prototype.slice.call(list).map((item: HTMLElement) => item.textContent)).toEqual([
      "A",
      "B"
    ]);
    const forEachText: string[] = [];
    list.forEach((item) => forEachText.push(item.textContent));
    expect(forEachText).toEqual(["A", "B"]);
    expect([...window.document.body.querySelectorAll("*")].map((item) => item.nodeName)).toEqual([
      "UL",
      "LI",
      "LI"
    ]);
  });

  it("supports selector groups and common combinators", () => {
    const window = new Window(
      "<main><section><p id='first' class='item'></p><span></span><p id='second' class='item'></p><em id='third'></em></section><aside id='side'></aside></main>"
    );

    expect([...window.document.querySelectorAll("section .item")].map((node) => node.id)).toEqual([
      "first",
      "second"
    ]);
    expect([...window.document.querySelectorAll("main > aside")].map((node) => node.id)).toEqual([
      "side"
    ]);
    expect(window.document.querySelector("span + p")?.id).toBe("second");
    expect(window.document.querySelector("p ~ em")?.id).toBe("third");
    expect([...window.document.querySelectorAll("#side, #first")].map((node) => node.id)).toEqual([
      "first",
      "side"
    ]);
  });

  it("supports compound selectors and common attribute operators", () => {
    const window = new Window(
      "<main><a id='target' class='item primary' href='https://example.test/page' data-id='row-42' title='Open details'></a><a id='other' class='item' href='/local'></a></main>"
    );

    expect(window.document.querySelector("a#target")?.id).toBe("target");
    expect(window.document.querySelector("a.item.primary")?.id).toBe("target");
    expect(window.document.querySelector("a.item[data-id^=row]")?.id).toBe("target");
    expect(window.document.querySelector("[href^='https://']")?.id).toBe("target");
    expect(window.document.querySelector("a[href$='/page']")?.id).toBe("target");
    expect(window.document.querySelector("a[title*=details]")?.id).toBe("target");
    expect(window.document.querySelector("a[href*='example.test']")?.id).toBe("target");
    expect(
      [...window.document.querySelectorAll("a.item[href*=local]")].map((node) => node.id)
    ).toEqual(["other"]);
  });

  it("matches simple selectors on detached elements", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.id = "panel";
    element.className = "item selected";
    element.setAttribute("data-kind", "primary");

    expect(element.matches(".selected")).toBe(true);
    expect(element.matches("div#panel.item[data-kind=primary]")).toBe(true);
    expect(element.matches(".missing")).toBe(false);
    expect(element.matches(".tem")).toBe(false);
  });

  it("replaces document body content through body.innerHTML", () => {
    const window = new Window();
    const body = window.document.body;

    window.document.body.innerHTML = "<section id='next'>Next</section>";

    expect(window.document.body).toBe(body);
    expect(window.document.head.nodeName).toBe("HEAD");
    expect(window.document.getElementById("next")?.nodeName).toBe("SECTION");
    expect(window.document.body.innerHTML).toBe('<section id="next">Next</section>');
  });

  it("replaces element children through innerHTML without replacing the document", () => {
    const window = new Window("<main id='app'><p>Old</p></main>");
    const app = window.document.getElementById("app") as HTMLElement;
    const body = window.document.body;

    app.innerHTML = "<section><h1>New</h1><p id='copy'>Copy</p></section>";

    expect(window.document.body).toBe(body);
    expect(window.document.getElementById("app")).toBe(app);
    expect(window.document.getElementById("copy")?.textContent).toBe("Copy");
    expect(app.innerHTML).toBe(
      '<section><h1>New</h1><p id="copy">Copy</p></section>'
    );
  });

  it("looks up ids without interpreting them as selectors", () => {
    const window = new Window(
      '<label for="v-0:1">Option</label><button id="v-0:1" role="checkbox"></button>'
    );
    const button = window.document.getElementById("v-0:1") as HTMLElement;
    const label = window.document.querySelector("label") as HTMLElement;

    expect(button.nodeName).toBe("BUTTON");
    expect([...(button.labels ?? [])]).toEqual([label]);
  });

  it("returns duplicate ids in scoped tree order", () => {
    const window = new Window(
      "<main><section id='same'>First</section><section id='same'>Second</section></main><aside id='same'>Outside</aside>"
    );
    const main = window.document.querySelector("main") as HTMLElement;
    const fragment = window.document.createDocumentFragment();
    const nested = window.document.createElement("div");
    nested.id = "same";
    fragment.append(nested);

    expect(window.document.getElementById("same")?.textContent).toBe("First");
    expect(main.querySelector("#same")?.textContent).toBe("First");
    expect(fragment.getElementById("same")).toBe(nested);
  });

  it("creates elements, attributes, and text nodes through native mutations", () => {
    const window = new Window();
    const card = window.document.createElement("article");
    const text = window.document.createTextNode("Hello");

    card.id = "card";
    card.className = "panel selected";
    card.setAttribute("data-kind", "demo");
    card.appendChild(text);
    window.document.body.appendChild(card);

    expect(card.attributes).toBeInstanceOf(window.NamedNodeMap);
    expect(card.attributes.item(0)?.name).toBe("id");
    expect(card.attributes.getNamedItem("class")?.value).toBe("panel selected");
    expect(card.hasAttributes()).toBe(true);
    expect(window.document.getElementById("card")).toBe(card);
    expect(window.document.querySelector(".selected")).toBe(card);
    expect(card.getAttribute("data-kind")).toBe("demo");
    expect(card.outerHTML).toBe(
      '<article id="card" class="panel selected" data-kind="demo">Hello</article>'
    );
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

  it("invalidates cached selector results after mutations", () => {
    const window = new Window("<main><p class='item'>A</p></main>");
    const main = window.document.querySelector("main") as HTMLElement;

    expect(window.document.querySelector(".item")?.textContent).toBe("A");
    expect(window.document.querySelectorAll(".item").length).toBe(1);

    const next = window.document.createElement("p");
    next.className = "item";
    next.textContent = "B";
    main.appendChild(next);

    expect(window.document.querySelector(".item")?.textContent).toBe("A");
    expect(window.document.querySelectorAll(".item").length).toBe(2);
    expect(main.querySelectorAll(".item").length).toBe(2);

    next.className = "other";

    expect(window.document.querySelector(".other")).toBe(next);
    expect(window.document.querySelectorAll(".item").length).toBe(1);
    expect(main.querySelectorAll(".other").length).toBe(1);

    window.document.body.innerHTML = "<section class='item'>Fresh</section>";

    expect(window.document.querySelectorAll(".item").length).toBe(1);
    expect(main.querySelector(".other")).toBe(next);
  });

  it("keeps selector caches versioned across repeated mutations", () => {
    const window = new Window("<main></main>");
    const main = window.document.querySelector("main") as HTMLElement;

    expect(window.document.querySelectorAll(".marker").length).toBe(0);

    for (let index = 0; index < 300; index++) {
      main.appendChild(window.document.createTextNode("."));
    }

    const marker = window.document.createElement("span");
    marker.className = "marker";
    main.appendChild(marker);

    expect(window.document.querySelector(".marker")).toBe(marker);
    expect(window.document.querySelectorAll(".marker").length).toBe(1);
    expect(main.getElementsByClassName("marker").length).toBe(1);
    expect(marker.matches(".marker")).toBe(true);
    expect(marker.closest("main")).toBe(main);
  });

  it("supports comments, document fragments, and containment helpers", () => {
    const window = new Window();
    const fragment = window.document.createDocumentFragment();
    const section = window.document.createElement("section");
    const comment = window.document.createComment("marker");

    expect(fragment).toBeInstanceOf(DocumentFragment);
    expect(fragment.nodeType).toBe(11);
    expect(comment).toBeInstanceOf(Comment);
    expect(comment.nodeType).toBe(8);
    expect(comment.nodeValue).toBe("marker");
    comment.textContent = "updated";
    expect(comment.nodeValue).toBe("updated");

    fragment.appendChild(section);
    fragment.appendChild(comment);
    expect(section.isConnected).toBe(false);

    window.document.body.appendChild(fragment);

    expect(fragment.childNodes.length).toBe(0);
    expect(section.isConnected).toBe(true);
    expect(section.parentElement).toBe(window.document.body);
    expect(window.document.body.contains(section)).toBe(true);
    expect(window.document.body.contains(comment)).toBe(true);
    expect(window.document.body.innerHTML).toBe("<section></section><!--updated-->");

    section.remove();
    expect(section.isConnected).toBe(false);
    expect(window.document.body.contains(section)).toBe(false);
  });

  it("stores template markup in a document fragment", () => {
    const window = new Window();
    const template = window.document.createElement("template") as HTMLTemplateElement;

    template.innerHTML = "<button>Save</button><span>Next</span>";

    expect(template).toBeInstanceOf(HTMLTemplateElement);
    expect(template.childNodes.length).toBe(0);
    expect(template.content).toBeInstanceOf(DocumentFragment);
    expect(template.content.innerHTML).toBe("<button>Save</button><span>Next</span>");
    expect(template.content.firstChild).toBeInstanceOf(HTMLElement);
    expect((template.content.firstChild as HTMLElement).outerHTML).toBe("<button>Save</button>");
    expect(template.content.firstChild?.cloneNode(true).textContent).toBe("Save");
    expect(template.outerHTML).toBe("<template><button>Save</button><span>Next</span></template>");
    expect(template.cloneNode(true)).toBeInstanceOf(HTMLTemplateElement);
    expect((template.cloneNode(true) as HTMLTemplateElement).innerHTML).toBe(
      "<button>Save</button><span>Next</span>"
    );
  });

  it("exposes parser-created template content as a detached fragment", () => {
    const window = new Window(
      "<template id='tpl'><button id='save'>Save</button><span>Next</span></template>"
    );
    const template = window.document.getElementById("tpl") as HTMLTemplateElement;

    expect(template).toBeInstanceOf(HTMLTemplateElement);
    expect(template.childNodes.length).toBe(0);
    expect(template.innerHTML).toBe('<button id="save">Save</button><span>Next</span>');
    expect(template.outerHTML).toBe(
      '<template id="tpl"><button id="save">Save</button><span>Next</span></template>'
    );
    expect(template.textContent).toBe("");
    expect(template.content.textContent).toBe("SaveNext");
    expect(window.document.getElementById("save")).toBeNull();
    expect((template.content.firstChild as HTMLElement).id).toBe("save");
  });

  it("routes template child mutations through the content fragment", () => {
    const window = new Window();
    const template = window.document.createElement("template") as HTMLTemplateElement;
    const div = window.document.createElement("div");
    const span = window.document.createElement("span");
    const em = window.document.createElement("em");
    const strong = window.document.createElement("strong");

    div.textContent = "A";
    span.textContent = "B";
    em.textContent = "C";
    strong.textContent = "D";

    template.appendChild(div);
    template.appendChild(span);
    template.insertBefore(em, span);
    const removed = template.replaceChild(strong, em);
    template.removeChild(div);

    expect(template.childNodes.length).toBe(0);
    expect(template.content.childNodes.length).toBe(2);
    expect(template.firstChild).toBe(strong);
    expect(template.lastChild).toBe(span);
    expect(removed.parentNode).toBeNull();
    expect(template.innerHTML).toBe("<strong>D</strong><span>B</span>");

    template.replaceChildren("Start ", window.document.createElement("button"));
    expect(template.childNodes.length).toBe(0);
    expect(template.innerHTML).toBe("Start <button></button>");
  });

  it("supports DocumentFragment parent-node queries", () => {
    const window = new Window();
    const fragment = window.document.createDocumentFragment();
    const div = window.document.createElement("div");
    const span = window.document.createElement("span");

    div.id = "root";
    span.className = "item";
    span.textContent = "Item";
    div.appendChild(span);
    fragment.append("text", div, window.document.createComment("marker"));

    expect([...fragment.children]).toEqual([div]);
    expect(fragment.childElementCount).toBe(1);
    expect(fragment.firstElementChild).toBe(div);
    expect(fragment.lastElementChild).toBe(div);
    expect(fragment.querySelector(".item")).toBe(span);
    expect([...fragment.querySelectorAll("span")]).toEqual([span]);
    expect(fragment.getElementById("root")).toBe(div);
    expect(fragment.getElementById("missing")).toBeNull();
  });

  it("adopts nodes into the target document", () => {
    const sourceWindow = new Window();
    const targetWindow = new Window();
    const section = sourceWindow.document.createElement("section");

    section.innerHTML = "<span>Moved</span>";
    sourceWindow.document.body.appendChild(section);

    const adopted = targetWindow.document.adoptNode(section);
    targetWindow.document.body.appendChild(adopted);

    expect(adopted.ownerDocument).toBe(targetWindow.document);
    expect(adopted.outerHTML).toBe("<section><span>Moved</span></section>");
    expect(sourceWindow.document.querySelector("section")).toBeNull();
    expect(targetWindow.document.body.innerHTML).toBe("<section><span>Moved</span></section>");
  });

  it("imports template content across documents", () => {
    const sourceWindow = new Window();
    const targetWindow = new Window();
    const template = sourceWindow.document.createElement("template") as HTMLTemplateElement;

    template.innerHTML = "<button>Save</button>";

    const imported = targetWindow.document.importNode(template, true) as HTMLTemplateElement;

    expect(imported.ownerDocument).toBe(targetWindow.document);
    expect(imported.childNodes.length).toBe(0);
    expect(imported.innerHTML).toBe("<button>Save</button>");
    expect(imported.content.firstChild?.ownerDocument).toBe(targetWindow.document);
  });

  it("creates canvas elements with patchable drawing methods", () => {
    const window = new Window();
    const canvas = window.document.createElement("canvas") as HTMLCanvasElement;

    canvas.width = 640;
    canvas.height = 480;

    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(480);
    expect(canvas.getContext("2d")).toBeNull();
    expect(canvas.toDataURL()).toBe("data:,");
  });

  it("supports hasAttribute, classList, and dataset", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    expect(element.hasAttribute("hidden")).toBe(false);
    element.setAttribute("hidden", "");
    expect(element.hasAttribute("hidden")).toBe(true);

    element.className = "panel selected";
    expect(element.classList.contains("panel")).toBe(true);
    expect(element.classList.item(1)).toBe("selected");
    element.classList.add("active", "panel");
    element.classList.remove("selected");
    expect(element.className).toBe("panel active");
    expect(element.classList.toggle("active")).toBe(false);
    expect(element.classList.toggle("forced", true)).toBe(true);
    expect([...element.classList]).toEqual(["panel", "forced"]);

    element.dataset.userId = "42";
    element.setAttribute("data-mode", "test");
    expect(element.getAttribute("data-user-id")).toBe("42");
    expect(element.dataset.userId).toBe("42");
    expect(element.dataset.mode).toBe("test");
    expect(Object.keys(element.dataset)).toEqual(["userId", "mode"]);
    delete element.dataset.userId;
    expect(element.hasAttribute("data-user-id")).toBe(false);
  });

  it("supports inline style and getComputedStyle basics", () => {
    const window = new Window();
    const element = window.document.createElement("button");
    const child = window.document.createElement("span");

    expect(window.Node.ELEMENT_NODE).toBe(1);
    expect(element.ELEMENT_NODE).toBe(1);
    expect(element.TEXT_NODE).toBe(3);

    element.style.display = "none";
    element.style.flexDirection = "column";
    element.style.backgroundColor = "red";
    element.style.left = "12px";
    element.style.width = "140px";
    element.style.inlineSize = "100%";
    element.style.outlineColor = "none";
    element.style.outlineStyle = "none";
    element.style.outlineWidth = "initial";
    element.style.outline = "none";
    element.style.animation = "none";
    element.style.minWidth = "max-content";
    element.style.border = "0";
    element.style.wordWrap = "normal";
    element.style.clipPath = "inset(50%)";
    element.style.caretColor = "transparent";
    element.style.transitionDuration = "0s";
    element.style.animationDuration = "0s";
    element.style.animationName = "none";
    (element.style as unknown as { blockSize: number }).blockSize = 300;
    (element.style as unknown as { top: number }).top = 0;

    expect(element.getAttribute("style")).toBe(
      "display: none; flex-direction: column; background-color: red; left: 12px; width: 140px; inline-size: 100%; animation: none; min-width: max-content; border: 0px; word-wrap: normal; clip-path: inset(50%); caret-color: transparent; transition-duration: 0s; animation-duration: 0s; animation-name: none; block-size: 300px; top: 0px; outline-color: none; outline-style: none; outline-width: initial;"
    );
    expect(element.style.item(element.style.length - 1)).toBe("outline-width");
    expect(element.style.getPropertyValue("backgroundColor")).toBe("red");
    expect(element.style.getPropertyValue("outline-color")).toBe("none");
    expect(element.getAttributeNode("style")).toEqual({
      localName: "style",
      name: "style",
      value:
        "display: none; flex-direction: column; background-color: red; left: 12px; width: 140px; inline-size: 100%; animation: none; min-width: max-content; border: 0px; word-wrap: normal; clip-path: inset(50%); caret-color: transparent; transition-duration: 0s; animation-duration: 0s; animation-name: none; block-size: 300px; top: 0px; outline-color: none; outline-style: none; outline-width: initial;"
    });
    expect(window.getComputedStyle(element).display).toBe("none");
    expect(window.getComputedStyle(window.document.createElement("div")).display).toBe("block");
    expect(window.getComputedStyle(window.document.createElement("input")).display).toBe(
      "inline-block"
    );

    element.style.removeProperty("display");
    expect(element.style.display).toBe("");
    element.style.visibility = "hidden";
    element.style.opacity = "0";
    element.style.content = '"*"';
    element.appendChild(child);
    expect(window.getComputedStyle(child).visibility).toBe("hidden");
    expect(window.getComputedStyle(element).opacity).toBe("0");
    expect(window.getComputedStyle(element, "::before").content).toBe('"*"');

    element.hidden = true;
    expect(element.hasAttribute("hidden")).toBe(true);
    expect(window.getComputedStyle(element).display).toBe("none");
  });

  it("supports basic CSSStyleSheet and style elements", () => {
    const window = new Window();
    const sheet = new window.CSSStyleSheet();

    expect(sheet.cssRules).toHaveLength(0);
    expect(sheet.insertRule("body { color: red; margin: 1px; }")).toBe(0);
    expect(sheet.cssRules).toHaveLength(1);
    expect(sheet.cssRules[0]).toBeInstanceOf(window.CSSStyleRule);
    expect(sheet.cssRules[0].type).toBe(window.CSSRule.STYLE_RULE);
    expect(sheet.cssRules[0].parentStyleSheet).toBe(sheet);
    expect((sheet.cssRules[0] as CSSStyleRule).selectorText).toBe("body");
    expect((sheet.cssRules[0] as CSSStyleRule).style.color).toBe("red");
    expect((sheet.cssRules[0] as CSSStyleRule).style.margin).toBe("1px");
    expect((sheet.cssRules[0] as CSSStyleRule).style.parentRule).toBe(sheet.cssRules[0]);
    expect(sheet.insertRule("main { display: block; }", 1)).toBe(1);
    sheet.deleteRule(0);
    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual(["main { display: block; }"]);

    const mediaIndex = sheet.insertRule("@media screen { p { display: none; } }");
    const mediaRule = sheet.cssRules[mediaIndex] as CSSMediaRule;

    expect(mediaRule).toBeInstanceOf(window.CSSMediaRule);
    expect(mediaRule.conditionText).toBe("screen");
    expect(mediaRule.cssRules[0].parentRule).toBe(mediaRule);

    const style = window.document.createElement("style") as HTMLStyleElement;

    expect(style).toBeInstanceOf(window.HTMLStyleElement);
    expect(style.sheet).toBeNull();
    style.textContent = "h1 { color: blue; }\np { display: none; }";
    window.document.head.appendChild(style);

    expect(style.sheet).toBe(window.document.styleSheets[0]);
    expect(style.sheet?.cssRules).toHaveLength(2);
    expect((style.sheet?.cssRules[0] as CSSStyleRule).selectorText).toBe("h1");
    expect((style.sheet?.cssRules[0] as CSSStyleRule).style.color).toBe("blue");
    style.textContent = "section { visibility: hidden; }";
    expect(style.sheet?.cssRules.map((rule) => rule.cssText)).toEqual([
      "section { visibility: hidden; }"
    ]);
    style.remove();
    expect(window.document.styleSheets).toEqual([]);
    expect(style.sheet).toBeNull();
  });

  it("supports geometry stubs from inline styles", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.style.left = "7px";
    element.style.top = "11px";
    element.style.width = "123px";
    element.style.height = "45px";
    window.document.body.appendChild(element);

    expect(element.offsetWidth).toBe(123);
    expect(element.offsetHeight).toBe(45);
    expect(element.clientWidth).toBe(123);
    expect(element.getClientRects()).toHaveLength(1);
    expect(element.getBoundingClientRect().toJSON()).toEqual({
      x: 7,
      y: 11,
      width: 123,
      height: 45,
      top: 11,
      right: 130,
      bottom: 56,
      left: 7
    });
  });

  it("allows proxied nodes to register and dispatch listeners", () => {
    const window = new Window();
    const element = window.document.createElement("button");
    const proxy = new Proxy(element, {});
    const calls: string[] = [];

    proxy.addEventListener("click", () => calls.push("clicked"));
    element.dispatchEvent(new window.Event("click"));

    expect(calls).toEqual(["clicked"]);
  });

  it("identifies wrappers as DOM host objects", () => {
    const window = new Window();

    expect(Object.prototype.toString.call(window.document.body)).toBe("[object HTMLBodyElement]");
    expect(Object.prototype.toString.call(window.document)).toBe("[object Document]");
    expect(Object.prototype.toString.call(window)).toBe("[object Window]");
  });

  it("creates namespace-specific element wrappers", () => {
    const window = new Window();
    const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const math = window.document.createElementNS("http://www.w3.org/1998/Math/MathML", "math");

    expect(svg).toBeInstanceOf(window.SVGElement);
    expect(svg).not.toBeInstanceOf(window.HTMLElement);
    expect(svg.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(math).toBeInstanceOf(window.MathMLElement);
    expect(math.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
  });

  it("supports basic form element properties", () => {
    const window = new Window(
      "<label for='name'>Name</label><input id='name' value='Ada'><input id='agree' checked>"
    );
    const name = window.document.getElementById("name") as HTMLInputElement;
    const agree = window.document.getElementById("agree") as HTMLInputElement;
    const button = window.document.createElement("button") as HTMLButtonElement;
    const span = window.document.createElement("span");
    const label = window.document.querySelector("label") as HTMLElement;

    expect(name.type).toBe("text");
    name.type = "email";
    name.accept = "application/pdf";
    name.name = "contact";
    name.placeholder = "name@example.com";
    expect(name.value).toBe("Ada");
    name.value = "Grace";
    name.required = true;
    name.readOnly = true;
    expect(name.getAttribute("type")).toBe("email");
    expect(name.getAttribute("accept")).toBe("application/pdf");
    expect(name.getAttribute("name")).toBe("contact");
    expect(name.getAttribute("placeholder")).toBe("name@example.com");
    expect(name.value).toBe("Grace");
    expect(name.defaultValue).toBe("Ada");
    expect(name.hasAttribute("required")).toBe(true);
    expect(name.hasAttribute("readonly")).toBe(true);
    expect(label.htmlFor).toBe("name");
    expect(label.control).toBe(name);
    expect([...(name.labels ?? [])]).toEqual([label]);
    expect(window.document.getElementsByTagName("input").length).toBe(2);
    expect(name).toBeInstanceOf(window.HTMLInputElement);
    expect(button).toBeInstanceOf(window.HTMLButtonElement);
    expect("required" in name).toBe(true);
    expect("required" in button).toBe(false);
    expect("disabled" in button).toBe(true);
    expect("disabled" in span).toBe(false);
    expect(Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set).toBeTypeOf(
      "function"
    );
    expect(Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set).toBeTypeOf(
      "function"
    );

    expect(agree.checked).toBe(true);
    agree.checked = false;
    expect(agree.checked).toBe(false);
    expect(agree.defaultChecked).toBe(true);
    agree.checked = true;
    expect(agree.checked).toBe(true);

    expect(button.disabled).toBe(false);
    button.disabled = true;
    expect(button.hasAttribute("disabled")).toBe(true);
    button.disabled = false;
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  it("supports focus and blur state with focus events", () => {
    const window = new Window();
    const input = window.document.createElement("input");
    const calls: string[] = [];

    (input as unknown as { onchange: (event: Event) => void }).onchange = (event) => {
      calls.push(`${event.type}:property`);
    };
    input.addEventListener("focus", (event) => {
      calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === input}`);
    });
    input.addEventListener("focusin", (event) => {
      calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === input}`);
    });
    input.addEventListener("blur", (event) => {
      calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === input}`);
    });
    input.addEventListener("focusout", (event) => {
      calls.push(`${event.type}:${event.bubbles}:${window.document.activeElement === input}`);
    });

    window.document.body.appendChild(input);

    expect(window.document.activeElement).toBe(window.document.body);
    input.focus();
    expect(window.document.activeElement).toBe(input);
    input.blur();
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    expect(window.document.activeElement).toBe(window.document.body);
    expect(calls).toEqual([
      "focus:false:true",
      "focusin:true:true",
      "blur:false:false",
      "focusout:true:false",
      "change:property"
    ]);
  });

  it("supports form ownership, select options, and submit/reset events", () => {
    const window = new Window(
      '<form id="profile"><input id="name" name="name" value="Ada"><input id="agree" type="checkbox" checked><textarea id="bio">Hello</textarea><select id="role"><option value="dev">Developer</option><option selected>Manager</option></select><button type="submit">Save</button></form>'
    );
    const form = window.document.getElementById("profile") as HTMLElement;
    const name = window.document.getElementById("name") as HTMLElement;
    const agree = window.document.getElementById("agree") as HTMLElement;
    const bio = window.document.getElementById("bio") as HTMLElement;
    const role = window.document.getElementById("role") as HTMLElement;
    const calls: string[] = [];

    form.addEventListener("submit", (event) => {
      calls.push(`${event.type}:${event.bubbles}:${event.cancelable}`);
      event.preventDefault();
    });
    form.addEventListener("reset", (event) => {
      calls.push(`${event.type}:${event.bubbles}:${event.cancelable}`);
    });

    expect(name.form).toBe(form);
    expect([...(form.elements ?? [])].map((element) => element.id)).toEqual([
      "name",
      "agree",
      "bio",
      "role",
      ""
    ]);
    expect(name.defaultValue).toBe("Ada");
    expect(agree.defaultChecked).toBe(true);
    expect(bio.value).toBe("Hello");
    expect(role.value).toBe("Manager");
    expect(role.selectedIndex).toBe(1);
    expect(
      [...(role.options ?? [])].map((option) => [option.value, option.text, option.selected])
    ).toEqual([
      ["dev", "Developer", false],
      ["Manager", "Manager", true]
    ]);

    name.value = "Grace";
    agree.checked = false;
    bio.value = "Updated";
    role.value = "dev";
    form.requestSubmit();
    form.reset();

    expect(calls).toEqual(["submit:true:true", "reset:true:true"]);
    expect(name.value).toBe("Ada");
    expect(agree.checked).toBe(true);
    expect(bio.value).toBe("Hello");
    expect(role.value).toBe("Manager");

    const detached = window.document.createElement("form") as HTMLFormElement;
    detached.innerHTML = '<input id="detached" name="detached" required>';
    expect([...(detached.elements ?? [])].map((element) => element.id)).toEqual(["detached"]);
    expect(detached.reportValidity()).toBe(false);
  });

  it("supports FormData and basic constraint validation", () => {
    const window = new Window(
      '<form id="profile"><input id="name" name="name" value="Ada" required><input name="skip" value="x" disabled><input name="agree" type="checkbox" checked><input name="off" type="checkbox"><textarea name="bio">Hello</textarea><select name="role"><option value="dev">Developer</option><option selected>Manager</option></select><button type="submit" name="button" value="save">Save</button></form><input id="external" form="profile" name="external" value="42">'
    );
    const form = window.document.getElementById("profile") as HTMLElement;
    const name = window.document.getElementById("name") as HTMLElement;
    const calls: string[] = [];

    form.addEventListener("submit", (event) => {
      calls.push(`${event.type}:${event instanceof window.SubmitEvent}:${event.defaultPrevented}`);
    });

    expect([...(form.elements ?? [])].map((element) => element.id || element.name)).toEqual([
      "name",
      "skip",
      "agree",
      "off",
      "bio",
      "role",
      "button",
      "external"
    ]);

    const formData = new window.FormData(form);
    expect([...formData.entries()]).toEqual([
      ["name", "Ada"],
      ["agree", "on"],
      ["bio", "Hello"],
      ["role", "Manager"],
      ["external", "42"]
    ]);
    formData.append("name", "Grace");
    formData.set("bio", "Updated");
    formData.delete("role");
    expect(formData.get("name")).toBe("Ada");
    expect(formData.getAll("name")).toEqual(["Ada", "Grace"]);
    expect(formData.get("bio")).toBe("Updated");
    expect(formData.has("role")).toBe(false);

    name.value = "";
    expect(name.willValidate).toBe(true);
    expect(name.validity?.valid).toBe(false);
    expect(name.validity?.valueMissing).toBe(true);
    expect(name.validationMessage).toBe("");
    expect(name.checkValidity()).toBe(false);
    expect(form.checkValidity()).toBe(false);
    expect(form.reportValidity()).toBe(false);
    form.requestSubmit();
    expect(calls).toEqual([]);

    name.value = "Ada";
    name.setCustomValidity("bad");
    expect(name.validity?.customError).toBe(true);
    expect(name.validationMessage).toBe("bad");
    expect(form.checkValidity()).toBe(false);
    name.setCustomValidity("");
    expect(form.checkValidity()).toBe(true);
    form.requestSubmit();
    expect(calls).toEqual(["submit:true:false"]);

    const typed = window.document.createElement("form");
    typed.innerHTML =
      '<input id="email" type="email" required><input id="age" type="number" min="18" max="100" required><input id="username" minlength="3" maxlength="5">';
    window.document.body.appendChild(typed);
    const email = window.document.getElementById("email") as HTMLInputElement;
    const age = window.document.getElementById("age") as HTMLInputElement;
    const username = window.document.getElementById("username") as HTMLInputElement;

    email.value = undefined as unknown as string;
    age.value = undefined as unknown as string;
    username.value = "ab";
    expect(email.validity?.typeMismatch).toBe(true);
    expect(age.value).toBe("");
    expect(age.validity?.valueMissing).toBe(true);
    expect(username.validity?.tooShort).toBe(true);
    age.value = "101";
    expect(age.validity?.rangeOverflow).toBe(true);
    age.value = "17";
    expect(age.validity?.rangeUnderflow).toBe(true);
    email.value = "test@example.com";
    age.value = "25";
    username.value = "valid";
    expect(typed.reportValidity()).toBe(true);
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

  it("supports element collection search helpers", () => {
    const window = new Window(
      "<main><section class='item selected' name='panel'></section><section class='item'></section><aside class='item selected' name='panel'></aside></main>"
    );
    const main = window.document.querySelector("main") as HTMLElement;

    expect([...window.document.getElementsByClassName("item selected")].map((node) => node.nodeName)).toEqual([
      "SECTION",
      "ASIDE"
    ]);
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

    expect(host.innerHTML).toBe(
      "start <span>first</span> before <em>last</em> after text"
    );

    last.replaceWith("done");
    expect(host.textContent).toBe("start first before done after text");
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
    expect(
      root.compareDocumentPosition(new Window().document.createElement("detached"))
    ).toBe(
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

  it("supports adjacent insertion, outerHTML replacement, toggleAttribute, and innerText", () => {
    const window = new Window("<section><div id='target'><span>A</span></div></section>");
    const section = window.document.querySelector("section") as HTMLElement;
    const target = window.document.getElementById("target") as HTMLElement;
    const before = window.document.createElement("i");
    const after = window.document.createElement("b");

    expect(target.insertAdjacentElement("beforebegin", before)).toBe(before);
    target.insertAdjacentText("afterbegin", "Start ");
    target.insertAdjacentHTML("beforeend", "<em>B</em> End");
    expect(target.insertAdjacentElement("afterend", after)).toBe(after);
    expect(target.toggleAttribute("hidden")).toBe(true);
    expect(target.toggleAttribute("hidden", false)).toBe(false);
    target.innerText = "Plain";
    target.outerHTML = "<article id='next'>Next</article><aside>Side</aside>";

    expect(section.innerHTML).toBe("<i></i><article id=\"next\">Next</article><aside>Side</aside><b></b>");
    expect((window.document.getElementById("next") as HTMLElement).innerText).toBe("Next");
    expect(() => section.insertAdjacentHTML("middle", "<p></p>")).toThrow(window.DOMException);
  });

  it("supports basic window and document metadata", () => {
    const window = new Window();

    expect(window.window).toBe(window);
    expect(window.self).toBe(window);
    expect(window.top).toBe(window);
    expect(window.parent).toBe(window);
    expect(window.location.href).toBe("about:blank");
    expect(window.location.origin).toBe("null");
    expect(window.location.toString()).toBe("about:blank");
    expect(window.location.protocol).toBe("about:");
    expect(window.location.host).toBe("");
    expect(window.location.pathname).toBe("blank");
    expect(window.navigator.userAgent).toContain("NativeDOM");
    expect(window.screen.orientation.type).toBe("landscape-primary");
    expect(window.innerWidth).toBe(1024);
    expect(window.setTimeout).toBeTypeOf("function");
    expect(window.clearTimeout).toBeTypeOf("function");
    expect(window.document.URL).toBe("about:blank");
    expect(window.document.documentURI).toBe("about:blank");
    expect(window.document.characterSet).toBe("UTF-8");
    expect(window.document.contentType).toBe("text/html");
    expect(window.document.readyState).toBe("interactive");
    expect(window.document.visibilityState).toBe("visible");
    expect(window.document.hidden).toBe(false);
    expect(window.document.hasFocus()).toBe(true);
    expect(window.document.styleSheets).toEqual([]);
    expect(window.NodeFilter.SHOW_ELEMENT).toBe(1);
    expect(new window.ResizeObserver(() => {}).disconnect()).toBeUndefined();
    expect(new window.IntersectionObserver(() => {}).takeRecords()).toEqual([]);

    window.document.title = "Native DOM";

    expect(window.document.title).toBe("Native DOM");
    expect(window.document.head.innerHTML).toBe("<title>Native DOM</title>");

    const created = window.document.implementation.createHTMLDocument("Ignored");

    expect(created.defaultView).not.toBe(window);
    expect(created.documentElement.outerHTML).toBe("<html><head></head><body></body></html>");
    expect(created.title).toBe("");
    expect(window.getSelection()).toBe(window.document.getSelection());
    expect(window.getSelection().rangeCount).toBe(0);
    const dataTransfer = new window.DataTransfer();
    dataTransfer.setData("text/plain", "hello");
    dataTransfer.items.add("file");
    expect(dataTransfer.getData("text/plain")).toBe("hello");
    expect(dataTransfer.items.length).toBe(1);
    expect(dataTransfer.files).toEqual(["file"]);
    expect(dataTransfer.files).toBeInstanceOf(window.FileList);
    expect(dataTransfer.files.item(0)).toBe("file");
  });

  it("supports URL constructors and blob object URLs", () => {
    const window = new Window();
    const url = new window.URL("/items?filter=all", "https://example.test/base");
    const params = new window.URLSearchParams("a=1&a=2");
    const blob = new window.Blob(["hello"], { type: "text/plain" });
    const firstObjectUrl = window.URL.createObjectURL(blob);
    const secondObjectUrl = window.URL.createObjectURL(blob);
    const file = new window.File(["abc"], "a.txt", {
      lastModified: 123,
      type: "text/plain"
    });

    expect(url.href).toBe("https://example.test/items?filter=all");
    expect(url.origin).toBe("https://example.test");
    expect(url.searchParams.get("filter")).toBe("all");
    expect(params.getAll("a")).toEqual(["1", "2"]);
    expect(blob.size).toBe(5);
    expect(blob.type).toBe("text/plain");
    expect(firstObjectUrl.startsWith("blob:")).toBe(true);
    expect(secondObjectUrl.startsWith("blob:")).toBe(true);
    expect(secondObjectUrl).not.toBe(firstObjectUrl);
    expect(window.URL.revokeObjectURL(firstObjectUrl)).toBeUndefined();
    expect(window.URL.revokeObjectURL(firstObjectUrl)).toBeUndefined();
    expect(file).toBeInstanceOf(window.File);
    expect(file).toBeInstanceOf(window.Blob);
    expect(file.name).toBe("a.txt");
    expect(file.type).toBe("text/plain");
    expect(file.size).toBe(3);
    expect(file.lastModified).toBe(123);
  });

  it("supports basic Fetch API globals", async () => {
    const window = new Window();
    const headers = new window.Headers({ "x-test": "1" });
    const request = new window.Request("data:text/plain,hello", { headers });
    const response = new window.Response("ok", {
      headers: { "content-type": "text/plain" },
      status: 201
    });
    const fetched = await window.fetch("data:text/plain,hello");

    expect(headers.get("x-test")).toBe("1");
    expect(request.url).toBe("data:text/plain,hello");
    expect(request.headers.get("x-test")).toBe("1");
    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toBe("text/plain");
    await expect(response.text()).resolves.toBe("ok");
    expect(fetched.status).toBe(200);
    expect(fetched.ok).toBe(true);
    expect(fetched.headers.get("content-type")).toBe("text/plain");
    await expect(fetched.text()).resolves.toBe("hello");
    expect(new window.AbortController().signal.aborted).toBe(false);
  });

  it("supports basic document cookies", () => {
    const window = new Window();

    expect(window.navigator.cookieEnabled).toBe(true);
    expect(window.document.cookie).toBe("");

    window.document.cookie = "a=1";
    window.document.cookie = "b = two words";
    window.document.cookie = "a=2";
    window.document.cookie = "bad";
    window.document.cookie = "empty=";

    expect(window.document.cookie).toBe("b=two words; a=2; bad; empty=");
  });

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

      attributeChangedCallback(
        name: string,
        oldValue: string | null,
        newValue: string | null
      ): void {
        (this as any).attributeChange = [name, oldValue, newValue];
      }
    }

    expect(window.customElements).toBeInstanceOf(window.CustomElementRegistry);
    expect(window.customElements.get("x-el")).toBeUndefined();
    expect(window.customElements.define("x-el", CustomElement)).toBeUndefined();
    await expect(whenDefined).resolves.toBeUndefined();
    expect(window.customElements.get("x-el")).toBe(CustomElement);
    expect(window.customElements.getName(CustomElement)).toBe("x-el");
    expect(() => window.customElements.define("x-el", CustomElement)).toThrow(
      window.DOMException
    );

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

    expect(calls).toEqual([
      "connected",
      "disconnected",
      "connected",
      "disconnected",
      "connected"
    ]);
  });

  it("supports basic shadow roots", () => {
    const window = new Window();
    const host = window.document.createElement("div");

    expect(host.shadowRoot).toBeNull();

    const root = host.attachShadow({ mode: "open", delegatesFocus: true });

    expect(root).toBeInstanceOf(ShadowRoot);
    expect(root).toBeInstanceOf(window.ShadowRoot);
    expect(root.host).toBe(host);
    expect(root.mode).toBe("open");
    expect(root.delegatesFocus).toBe(false);
    expect(host.shadowRoot).toBe(root);
    expect(root.nodeType).toBe(window.Node.DOCUMENT_FRAGMENT_NODE);
    expect(root.isConnected).toBe(false);

    root.innerHTML = '<span id="x">Shadow</span>';
    expect(root.innerHTML).toBe('<span id="x">Shadow</span>');
    expect(root.textContent).toBe("Shadow");
    expect(root.querySelector("#x")?.textContent).toBe("Shadow");
    expect(host.outerHTML).toBe("<div></div>");
    expect(() => host.attachShadow({ mode: "open" })).toThrow(window.DOMException);

    const closedHost = window.document.createElement("div");
    const closedRoot = closedHost.attachShadow({ mode: "closed" });

    expect(closedRoot.mode).toBe("closed");
    expect(closedRoot.host).toBe(closedHost);
    expect(closedHost.shadowRoot).toBeNull();
  });

  it("supports basic image elements", () => {
    const window = new Window("", "https://example.test/base/page.html");
    const image = window.document.createElement("img") as HTMLImageElement;

    expect(image).toBeInstanceOf(window.HTMLImageElement);
    expect(image).toBeInstanceOf(window.HTMLElement);
    expect(image.alt).toBe("");
    expect(image.src).toBe("");
    expect(image.currentSrc).toBe("");
    expect(image.complete).toBe(false);
    expect(image.naturalWidth).toBe(0);
    expect(image.naturalHeight).toBe(0);
    expect(image.width).toBe(0);
    expect(image.height).toBe(0);
    expect(image.loading).toBe("auto");
    expect(image.decoding).toBe("auto");
    expect(image.crossOrigin).toBeNull();
    expect(image.referrerPolicy).toBe("");

    image.alt = "Alt";
    image.src = "/image.png";
    image.width = 320;
    image.height = 240;
    image.loading = "lazy";
    image.decoding = "async";
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.sizes = "100vw";
    image.srcset = "/small.png 1x, /large.png 2x";

    expect(image.src).toBe("https://example.test/image.png");
    expect(image.currentSrc).toBe("https://example.test/image.png");
    expect(image.getAttribute("src")).toBe("/image.png");
    expect(image.width).toBe(320);
    expect(image.height).toBe(240);
    expect(image.outerHTML).toBe(
      '<img alt="Alt" src="/image.png" width="320" height="240" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer" sizes="100vw" srcset="/small.png 1x, /large.png 2x">'
    );

    const constructed = new window.Image(10, 20);

    expect(constructed).toBeInstanceOf(window.Image);
    expect(constructed).toBeInstanceOf(window.HTMLImageElement);
    expect(constructed.width).toBe(10);
    expect(constructed.height).toBe(20);
    expect(constructed.outerHTML).toBe('<img width="10" height="20">');
  });

  it("supports basic script and link elements", () => {
    const window = new Window("", "https://example.test/base/page.html");
    const script = window.document.createElement("script") as HTMLScriptElement;
    const link = window.document.createElement("link") as HTMLLinkElement;

    expect(script).toBeInstanceOf(window.HTMLScriptElement);
    expect(script.src).toBe("");
    expect(script.type).toBe("");
    expect(script.async).toBe(false);
    expect(script.defer).toBe(false);
    expect(script.crossOrigin).toBe("");
    expect(script.integrity).toBe("");
    expect(script.noModule).toBe(false);
    expect(script.referrerPolicy).toBe("");
    expect(script.text).toBe("");

    script.src = "/app.js";
    script.type = "module";
    script.charset = "utf-8";
    script.lang = "ts";
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.integrity = "sha";
    script.noModule = true;
    script.referrerPolicy = "no-referrer";
    script.text = "console.log(1)";

    expect(script.src).toBe("https://example.test/app.js");
    expect(script.getAttribute("src")).toBe("/app.js");
    expect(script.textContent).toBe("console.log(1)");
    expect(script.outerHTML).toBe(
      '<script src="/app.js" type="module" charset="utf-8" lang="ts" async="" defer="" crossorigin="anonymous" integrity="sha" nomodule="" referrerpolicy="no-referrer">console.log(1)</script>'
    );

    expect(link).toBeInstanceOf(window.HTMLLinkElement);
    expect(link.href).toBe("");
    expect(link.rel).toBe("");
    expect(link.as).toBe("");
    expect(link.type).toBe("");
    expect(link.media).toBe("");
    expect(link.crossOrigin).toBe("");
    expect(link.referrerPolicy).toBe("");
    expect(link.disabled).toBeUndefined();
    expect(link.sheet).toBeNull();

    link.href = "/style.css";
    link.rel = "stylesheet";
    link.as = "style";
    link.type = "text/css";
    link.media = "screen";
    link.crossOrigin = "use-credentials";
    link.referrerPolicy = "origin";
    link.disabled = true;

    expect(link.href).toBe("https://example.test/style.css");
    expect(link.getAttribute("href")).toBe("/style.css");
    expect(link.disabled).toBe(true);
    expect(link.outerHTML).toBe(
      '<link href="/style.css" rel="stylesheet" as="style" type="text/css" media="screen" crossorigin="use-credentials" referrerpolicy="origin">'
    );
  });

  it("supports basic table element collections and mutations", () => {
    const window = new Window();
    const table = window.document.createElement("table") as HTMLTableElement;

    expect(table).toBeInstanceOf(window.HTMLTableElement);
    expect(table.rows).toHaveLength(0);
    expect(table.tBodies).toHaveLength(0);
    expect(table.tHead).toBeNull();
    expect(table.caption).toBeNull();

    const head = table.createTHead();
    const headRow = head.insertRow();
    const headCell = headRow.insertCell();
    const body = table.createTBody();
    const row = table.insertRow();
    const secondCell = row.insertCell();
    const firstCell = row.insertCell(0);

    headCell.textContent = "H";
    firstCell.textContent = "A";
    secondCell.textContent = "B";
    firstCell.colSpan = 2;
    secondCell.rowSpan = 3;

    expect(head).toBeInstanceOf(window.HTMLTableSectionElement);
    expect(row).toBeInstanceOf(window.HTMLTableRowElement);
    expect(firstCell).toBeInstanceOf(window.HTMLTableCellElement);
    expect(table.rows).toHaveLength(2);
    expect(table.tBodies).toHaveLength(1);
    expect(head.rows).toHaveLength(1);
    expect(body.rows).toHaveLength(1);
    expect(row.cells).toHaveLength(2);
    expect(row.rowIndex).toBe(1);
    expect(row.sectionRowIndex).toBe(0);
    expect(firstCell.cellIndex).toBe(0);
    expect(secondCell.cellIndex).toBe(1);
    expect(firstCell.colSpan).toBe(2);
    expect(secondCell.rowSpan).toBe(3);
    expect([...table.rows].map((entry) => entry.textContent)).toEqual(["H", "AB"]);
    expect(table.outerHTML).toBe(
      '<table><thead><tr><td>H</td></tr></thead><tbody><tr><td colspan="2">A</td><td rowspan="3">B</td></tr></tbody></table>'
    );

    expect(() => table.insertRow(99)).toThrowError(window.DOMException);
    expect(() => row.insertCell(99)).toThrowError(window.DOMException);

    table.deleteRow(0);
    row.deleteCell(-1);

    expect(table.rows).toHaveLength(1);
    expect(row.cells).toHaveLength(1);
    expect(table.outerHTML).toBe(
      '<table><thead></thead><tbody><tr><td colspan="2">A</td></tr></tbody></table>'
    );
  });

  it("preserves document type nodes", () => {
    const window = new Window("<!DOCTYPE html><html><body><p>Hello</p></body></html>");
    const doctype = window.document.doctype;
    const created = window.document.implementation.createDocumentType("html", "pub", "sys");

    expect(doctype).toBeInstanceOf(DocumentType);
    expect(doctype?.nodeType).toBe(window.Node.DOCUMENT_TYPE_NODE);
    expect(doctype?.nodeName).toBe("html");
    expect(doctype?.name).toBe("html");
    expect(doctype?.publicId).toBe("");
    expect(doctype?.systemId).toBe("");
    expect(doctype?.nodeValue).toBeNull();
    expect(doctype?.textContent).toBe("");
    expect(doctype?.outerHTML).toBe("<!DOCTYPE html>");
    expect([...window.document.childNodes].map((node) => node.nodeName)).toEqual([
      "html",
      "HTML"
    ]);
    expect(created).toBeInstanceOf(DocumentType);
    expect(created.ownerDocument).toBe(window.document);
    expect(created.publicId).toBe("pub");
    expect(created.systemId).toBe("sys");
  });

  it("supports media queries and owned timers", async () => {
    const window = new Window();
    const mediaQuery = window.matchMedia("(min-width: 1px)");
    const changes: string[] = [];
    let fired = false;

    mediaQuery.addListener((event) => changes.push(event.type));
    mediaQuery.dispatchEvent(new window.MediaQueryListEvent("change", { media: mediaQuery.media }));
    window.setTimeout(() => {
      fired = true;
    }, 0);
    window.close();
    await new Promise((resolve) => globalThis.setTimeout(resolve, 5));

    expect(mediaQuery.matches).toBe(false);
    expect(changes).toEqual(["change"]);
    expect(fired).toBe(false);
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

  it("supports tree walking and scroll stubs", () => {
    const window = new Window("<main><p>A</p><!--note--><span>B</span></main>");
    const main = window.document.querySelector("main") as HTMLElement;
    const walker = window.document.createTreeWalker(main, window.NodeFilter.SHOW_ELEMENT);

    expect(walker.nextNode()).toBe(main.firstChild);
    expect(walker.nextNode()).toBe(main.lastChild);
    expect(walker.nextNode()).toBeNull();
    expect(main.scrollIntoView()).toBeUndefined();
  });

  it("supports NodeIterator basics", () => {
    const window = new Window("<main><p>A</p><p>B</p><!--note--></main>");
    const main = window.document.querySelector("main") as HTMLElement;
    const iterator = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ELEMENT);

    expect(window.NodeIterator).toBeTypeOf("function");
    expect(iterator.root).toBe(main);
    expect(iterator.nextNode()).toBe(main);
    expect(iterator.nextNode()).toBe(main.firstElementChild);
    expect(iterator.nextNode()).toBe(main.lastElementChild);
    expect(iterator.nextNode()).toBeNull();
    expect(iterator.previousNode()).toBe(main.firstElementChild);

    const filtered = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ALL, {
      acceptNode: (node) =>
        node.nodeType === window.Node.TEXT_NODE
          ? window.NodeFilter.FILTER_ACCEPT
          : window.NodeFilter.FILTER_SKIP
    });
    expect([filtered.nextNode()?.textContent, filtered.nextNode()?.textContent]).toEqual([
      "A",
      "B"
    ]);
    expect(filtered.nextNode()).toBeNull();
  });

  it("preserves non-html attribute casing", () => {
    const window = new Window();
    const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const div = window.document.createElement("div");

    svg.setAttribute("viewBox", "0 0 16 16");
    div.setAttribute("DATA-State", "ready");

    expect(svg.getAttribute("viewBox")).toBe("0 0 16 16");
    expect(svg.outerHTML).toContain('viewBox="0 0 16 16"');
    expect(div.getAttribute("data-state")).toBe("ready");
    expect(div.outerHTML).toBe('<div data-state="ready"></div>');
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

  it("supports location and history state basics", () => {
    const window = new Window();
    const states: unknown[] = [];

    window.addEventListener("popstate", (event) => {
      states.push((event as PopStateEvent).state);
    });

    window.location.href = "http://localhost/base";
    expect(window.location.origin).toBe("http://localhost");
    expect(window.location.protocol).toBe("http:");
    expect(window.location.host).toBe("localhost");
    expect(window.location.pathname).toBe("/base");

    window.history.replaceState({ page: 1 }, "", "/first?tab=a#top");
    expect(window.history.length).toBe(1);
    expect(window.history.state).toEqual({ page: 1 });
    expect(window.location.href).toBe("http://localhost/first?tab=a#top");
    expect(window.location.search).toBe("?tab=a");
    expect(window.location.hash).toBe("#top");

    window.history.pushState({ page: 2 }, "", "/second");
    expect(window.history.length).toBe(2);
    expect(window.history.state).toEqual({ page: 2 });
    expect(window.location.pathname).toBe("/second");

    window.history.back();
    expect(window.history.state).toEqual({ page: 1 });
    expect(window.location.pathname).toBe("/first");
    expect(states).toEqual([{ page: 1 }]);

    window.location.assign("/assigned");
    expect(window.location.href).toBe("http://localhost/assigned");
    window.location.replace("/replaced#hash");
    expect(window.location.href).toBe("http://localhost/replaced#hash");
  });

  it("provides in-memory web storage", () => {
    const window = new Window();

    expect(window.localStorage).toBeInstanceOf(window.Storage);
    expect(window.localStorage.length).toBe(0);

    window.localStorage.setItem("theme", "dark");
    window.localStorage.setItem("count", "1");

    expect(window.localStorage.getItem("theme")).toBe("dark");
    expect(window.localStorage.key(1)).toBe("count");
    expect(window.localStorage.length).toBe(2);

    window.localStorage.removeItem("theme");
    expect(window.localStorage.getItem("theme")).toBeNull();

    window.localStorage.clear();
    expect(window.localStorage.length).toBe(0);
  });

  it("supports basic document ranges", () => {
    const window = new Window("<section><p>A</p><p>B</p></section>");
    const section = window.document.querySelector("section") as HTMLElement;
    const first = section.firstChild as HTMLElement;
    const range = window.document.createRange();

    range.selectNodeContents(section);

    expect(range.startContainer).toBe(section);
    expect(range.startOffset).toBe(0);
    expect(range.endContainer).toBe(section);
    expect(range.endOffset).toBe(2);
    expect(range.collapsed).toBe(false);
    expect(range.commonAncestorContainer).toBe(section);
    expect(String(range)).toBe("AB");
    expect([...range.cloneContents().childNodes].map((node) => node.nodeName)).toEqual(["P", "P"]);

    const fragment = range.createContextualFragment("<em>C</em>text");
    expect([...fragment.childNodes].map((node) => `${node.nodeName}:${node.textContent}`)).toEqual([
      "EM:C",
      "#text:text"
    ]);

    range.selectNode(first);
    expect(range.startContainer).toBe(section);
    expect(range.endOffset).toBe(1);
    range.collapse(true);
    expect(range.collapsed).toBe(true);
  });

  it("supports DOMParser and XMLSerializer basics", () => {
    const window = new Window();
    const parsed = new window.DOMParser().parseFromString("<main><p>A</p></main>", "text/html");
    const element = window.document.createElement("div");
    const serializer = new window.XMLSerializer();

    element.innerHTML = "<span>B</span>";

    expect(parsed.body.innerHTML).toBe("<main><p>A</p></main>");
    expect(parsed.documentElement.outerHTML).toBe(
      "<html><head></head><body><main><p>A</p></main></body></html>"
    );
    expect(serializer.serializeToString(element)).toBe(
      '<div xmlns="http://www.w3.org/1999/xhtml"><span>B</span></div>'
    );
    expect(serializer.serializeToString(window.document.createTextNode("x<y"))).toBe("x&lt;y");
    expect(serializer.serializeToString(window.document.createComment("ok"))).toBe("<!--ok-->");
  });

  it("delivers basic mutation observer records asynchronously", async () => {
    const window = new Window("<section id='host'><p>Old</p></section>");
    const host = window.document.getElementById("host") as HTMLElement;
    const child = host.firstChild as HTMLElement;
    const records: string[] = [];
    const observer = new window.MutationObserver((mutations) => {
      for (const mutation of mutations) {
        records.push(
          [
            mutation.type,
            mutation.target.nodeName,
            mutation.attributeName ?? "",
            mutation.oldValue ?? "",
            mutation.addedNodes.length,
            mutation.removedNodes.length
          ].join(":")
        );
      }
    });

    observer.observe(host, {
      attributes: true,
      attributeOldValue: true,
      childList: true,
      characterData: true,
      characterDataOldValue: true,
      subtree: true
    });

    host.setAttribute("data-state", "ready");
    child.textContent = "New";
    host.appendChild(window.document.createElement("span"));
    host.removeChild(child);

    expect(records).toEqual([]);
    await Promise.resolve();

    expect(records).toEqual([
      "attributes:SECTION:data-state::0:0",
      "childList:P:::0:1",
      "childList:P:::1:0",
      "childList:SECTION:::1:0",
      "childList:SECTION:::0:1"
    ]);
    observer.disconnect();
  });

  it("normalizes mutation observer options", async () => {
    const window = new Window();
    const target = window.document.createElement("div");
    const text = window.document.createTextNode("old");
    const records: string[] = [];

    target.appendChild(text);
    new window.MutationObserver((batch) => {
      for (const mutation of batch) {
        records.push(`${mutation.type}:${mutation.attributeName ?? ""}:${mutation.oldValue ?? ""}`);
      }
    }).observe(target, {
      attributeFilter: ["DATA-STATE"],
      attributeOldValue: true,
      subtree: true,
      characterDataOldValue: true
    });

    target.setAttribute("data-state", "ready");
    target.setAttribute("data-other", "ignored");
    text.data = "new";
    await Promise.resolve();

    expect(records).toEqual(["attributes:data-state:", "characterData::old"]);

    const observer = new window.MutationObserver(() => {});
    expect(() => observer.observe(target, {})).toThrow(/must set at least one/);
    expect(() => observer.observe(target, { attributes: false, attributeOldValue: true })).toThrow(
      /attributeOldValue/
    );
    expect(() =>
      observer.observe(target, { attributes: false, attributeFilter: ["data-state"] })
    ).toThrow(/attributeFilter/);
    expect(() =>
      observer.observe(target, { characterData: false, characterDataOldValue: true })
    ).toThrow(/characterDataOldValue/);
  });

  it("reports mutation observer sibling metadata for removals", async () => {
    const window = new Window("<section id='host'><span>A</span><span>B</span></section>");
    const host = window.document.getElementById("host") as HTMLElement;
    const first = host.firstChild as HTMLElement;
    const second = first.nextSibling as HTMLElement;
    const records: string[] = [];

    new window.MutationObserver((batch) => {
      for (const mutation of batch) {
        records.push(
          [
            mutation.type,
            mutation.target.nodeName,
            mutation.attributeName ?? "",
            mutation.previousSibling?.nodeName ?? "",
            mutation.nextSibling?.nodeName ?? "",
            mutation.addedNodes.length,
            mutation.removedNodes.length
          ].join(":")
        );
      }
    }).observe(host, { childList: true, attributes: true, attributeOldValue: true });

    host.removeAttribute("missing");
    host.setAttribute("data-state", "ready");
    host.setAttribute("data-state", "ready");
    host.removeChild(first);
    await Promise.resolve();

    expect(records).toEqual([
      "attributes:SECTION:data-state:::0:0",
      "attributes:SECTION:data-state:::0:0",
      `childList:SECTION:::${second.nodeName}:0:1`
    ]);
  });

  it("sets textContent through native mutations", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.textContent = "Updated";
    window.document.body.appendChild(element);

    expect(element.textContent).toBe("Updated");
    expect(window.document.body.innerHTML).toBe("<div>Updated</div>");
  });

  it("dispatches click events with bubbling", () => {
    const window = new Window();
    const parent = window.document.createElement("section");
    const button = window.document.createElement("button");
    const calls: string[] = [];

    button.addEventListener("click", (event) => {
      calls.push(`button:${event.target === button}:${event.currentTarget === button}`);
    });
    parent.addEventListener("click", (event) => {
      calls.push(`parent:${event.target === button}:${event.currentTarget === parent}`);
    });

    parent.appendChild(button);
    window.document.body.appendChild(parent);
    button.click();

    expect(calls).toEqual(["button:true:true", "parent:true:true"]);
  });

  it("supports event phases, listener options, and composed paths", () => {
    const window = new Window();
    const parent = window.document.createElement("section");
    const button = window.document.createElement("button");
    const calls: string[] = [];

    window.document.body.appendChild(parent);
    parent.appendChild(button);

    parent.addEventListener(
      "activate",
      (event) => {
        calls.push(`parent-capture:${event.eventPhase}:${event.currentTarget === parent}`);
      },
      true
    );
    parent.addEventListener("activate", (event) => {
      calls.push(`parent-bubble:${event.eventPhase}:${event.currentTarget === parent}`);
    });
    button.addEventListener(
      "activate",
      (event) => {
        calls.push(`button-capture:${event.eventPhase}:${event.currentTarget === button}`);
      },
      { capture: true }
    );
    button.addEventListener("activate", {
      handleEvent(event) {
        calls.push(`button-object:${event.eventPhase}:${event.currentTarget === button}`);
      }
    });
    button.addEventListener(
      "activate",
      (event) => {
        calls.push(`button-once:${event.eventPhase}`);
        event.preventDefault();
      },
      { once: true }
    );

    const event = new window.CustomEvent("activate", {
      bubbles: true,
      cancelable: true,
      composed: true,
      detail: { id: "save" }
    });

    expect(button.dispatchEvent(event)).toBe(false);
    button.dispatchEvent(new window.CustomEvent("activate", { bubbles: true }));

    expect(event.defaultPrevented).toBe(true);
    expect(event.detail).toEqual({ id: "save" });
    expect(event.eventPhase).toBe(window.Event.NONE);
    expect(event.currentTarget).toBeNull();
    expect(
      event
        .composedPath()
        .map((target) => (target instanceof window.Node ? target.nodeName : "window"))
    ).toEqual(["BUTTON", "SECTION", "BODY", "HTML", "#document", "window"]);
    expect(calls).toEqual([
      "parent-capture:1:true",
      "button-capture:1:true",
      "button-object:2:true",
      "button-once:2",
      "parent-bubble:3:true",
      "parent-capture:1:true",
      "button-capture:1:true",
      "button-object:2:true",
      "parent-bubble:3:true"
    ]);
  });

  it("creates legacy events", () => {
    const window = new Window();
    const event = window.document.createEvent("Event");
    const customEvent = window.document.createEvent("CustomEvent") as any;
    const detail = { id: 1 };

    event.initEvent("click", true, true);
    customEvent.initCustomEvent("save", true, true, detail);

    expect(event).toBeInstanceOf(window.Event);
    expect(event.type).toBe("click");
    expect(event.bubbles).toBe(true);
    expect(event.cancelable).toBe(true);
    expect(customEvent).toBeInstanceOf(window.CustomEvent);
    expect(customEvent.type).toBe("save");
    expect(customEvent.detail).toBe(detail);
  });

  it("continues bubbling after a listener redefines currentTarget", () => {
    const window = new Window("<button>Save</button>");
    const button = window.document.querySelector("button") as HTMLElement;
    const calls: string[] = [];

    window.document.addEventListener("click", (event) => {
      calls.push("document");
      Object.defineProperty(event, "currentTarget", {
        configurable: true,
        get() {
          return window.document;
        }
      });
    });
    window.addEventListener("click", () => calls.push("window"));

    expect(() => button.click()).not.toThrow();
    expect(calls).toEqual(["document", "window"]);
  });

  it("supports stopImmediatePropagation and mouse event coordinates", () => {
    const window = new Window();
    const button = window.document.createElement("button");
    const calls: string[] = [];

    button.addEventListener("click", (event) => {
      calls.push(`${event.eventPhase}:${(event as typeof event & { clientX: number }).clientX}`);
      event.stopImmediatePropagation();
    });
    button.addEventListener("click", () => {
      calls.push("skipped");
    });

    const event = new window.MouseEvent("click", {
      bubbles: true,
      button: 1,
      clientX: 12,
      clientY: 34
    });

    expect(button.dispatchEvent(event)).toBe(true);
    expect(event.button).toBe(1);
    expect(event.clientY).toBe(34);
    expect(calls).toEqual(["2:12"]);
  });

  it("supports common event constructors", () => {
    const window = new Window();
    const input = window.document.createElement("input");
    const button = window.document.createElement("button");
    const keyboard = new window.KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "A",
      code: "KeyA",
      location: 1,
      repeat: true,
      isComposing: true,
      ctrlKey: true,
      shiftKey: true
    });
    const inputEvent = new window.InputEvent("input", {
      bubbles: true,
      data: "x",
      inputType: "insertText",
      isComposing: true
    });
    const focus = new window.FocusEvent("focusin", { bubbles: true, relatedTarget: button });
    const submit = new window.SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
      submitter: button
    });
    const ui = new window.UIEvent("scroll", { bubbles: true, detail: 7, view: window });
    const calls: string[] = [];

    input.addEventListener("keydown", (event) => {
      calls.push(`${event.type}:${event instanceof window.KeyboardEvent}`);
    });
    input.dispatchEvent(keyboard);

    expect(ui.detail).toBe(7);
    expect(ui.view).toBe(window);
    expect(keyboard.key).toBe("A");
    expect(keyboard.code).toBe("KeyA");
    expect(keyboard.location).toBe(1);
    expect(keyboard.repeat).toBe(true);
    expect(keyboard.isComposing).toBe(true);
    expect(keyboard.keyCode).toBe(0);
    expect(keyboard.which).toBe(0);
    expect(keyboard.getModifierState("Control")).toBe(true);
    expect(keyboard.getModifierState("Shift")).toBe(true);
    expect(keyboard.getModifierState("Alt")).toBe(false);
    expect(inputEvent.data).toBe("x");
    expect(inputEvent.inputType).toBe("insertText");
    expect(inputEvent.dataTransfer).toBeNull();
    expect(inputEvent.isComposing).toBe(true);
    expect(focus.relatedTarget).toBe(button);
    expect(submit.submitter).toBe(button);
    expect(calls).toEqual(["keydown:true"]);
  });

  it("supports pointer and clipboard events", () => {
    const window = new Window();
    const dataTransfer = new window.DataTransfer();
    const pointer = new window.PointerEvent("pointerdown", {
      button: 1,
      buttons: 2,
      clientX: 11,
      clientY: 12,
      height: 3,
      isPrimary: true,
      pointerId: 7,
      pointerType: "pen",
      pressure: 0.5,
      tangentialPressure: 0.25,
      tiltX: 10,
      tiltY: -10,
      twist: 45,
      width: 2
    });

    dataTransfer.setData("text/plain", "hello");
    const clipboard = new window.ClipboardEvent("copy", {
      bubbles: true,
      clipboardData: dataTransfer
    });

    expect(pointer).toBeInstanceOf(window.MouseEvent);
    expect(pointer.pointerId).toBe(7);
    expect(pointer.pointerType).toBe("pen");
    expect(pointer.pressure).toBe(0.5);
    expect(pointer.tangentialPressure).toBe(0.25);
    expect(pointer.width).toBe(2);
    expect(pointer.height).toBe(3);
    expect(pointer.tiltX).toBe(10);
    expect(pointer.tiltY).toBe(-10);
    expect(pointer.twist).toBe(45);
    expect(pointer.isPrimary).toBe(true);
    expect(pointer.clientX).toBe(11);
    expect(clipboard).toBeInstanceOf(window.Event);
    expect(clipboard.clipboardData?.getData("text/plain")).toBe("hello");
    expect(new window.ClipboardEvent("copy").clipboardData).toBeNull();
  });

  it("supports touch events", () => {
    const window = new Window();
    const target = window.document.createElement("button");
    const touch = new window.Touch({
      clientX: 11,
      clientY: 12,
      force: 0.5,
      identifier: 7,
      pageX: 13,
      pageY: 14,
      radiusX: 2,
      radiusY: 3,
      rotationAngle: 45,
      screenX: 15,
      screenY: 16,
      target
    });
    const event = new window.TouchEvent("touchstart", {
      altKey: true,
      changedTouches: [touch],
      ctrlKey: true,
      metaKey: true,
      shiftKey: true,
      targetTouches: [touch],
      touches: [touch]
    });
    const legacy = window.document.createEvent("TouchEvent");

    expect(touch.identifier).toBe(7);
    expect(touch.target).toBe(target);
    expect(touch.clientX).toBe(11);
    expect(touch.radiusY).toBe(3);
    expect(touch.rotationAngle).toBe(45);
    expect(event).toBeInstanceOf(window.UIEvent);
    expect(event.altKey).toBe(true);
    expect(event.ctrlKey).toBe(true);
    expect(event.metaKey).toBe(true);
    expect(event.shiftKey).toBe(true);
    expect(event.touches).toEqual([touch]);
    expect(event.targetTouches).toEqual([touch]);
    expect(event.changedTouches).toEqual([touch]);
    expect(legacy).toBeInstanceOf(window.TouchEvent);
    expect(new window.TouchEvent("touchstart").touches).toEqual([]);
  });
});
