import { createRequire } from "node:module";
import { HAPPY_DOM_API } from "./internal-symbols.js";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  Attr,
  CSSMediaRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  Comment,
  DocumentType,
  DocumentFragment,
  Element,
  Event,
  FocusEvent,
  HTMLAnchorElement,
  HTMLAreaElement,
  HTMLBaseElement,
  HTMLBodyElement,
  HTMLButtonElement,
  HTMLCanvasElement,
  HTMLDataElement,
  HTMLDataListElement,
  HTMLDetailsElement,
  HTMLDialogElement,
  HTMLEmbedElement,
  HTMLFieldSetElement,
  HTMLFormElement,
  HTMLElement,
  HTMLIFrameElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLegendElement,
  HTMLLIElement,
  HTMLLinkElement,
  HTMLMapElement,
  HTMLAudioElement,
  HTMLMediaElement,
  HTMLMetaElement,
  HTMLModElement,
  HTMLMeterElement,
  HTMLObjectElement,
  HTMLOListElement,
  HTMLOptGroupElement,
  HTMLOptionElement,
  HTMLProgressElement,
  HTMLOutputElement,
  HTMLQuoteElement,
  HTMLScriptElement,
  HTMLSelectElement,
  HTMLSlotElement,
  HTMLSourceElement,
  HTMLStyleElement,
  HTMLTableCaptionElement,
  HTMLTableCellElement,
  HTMLTableColElement,
  HTMLTableElement,
  HTMLTableRowElement,
  HTMLTableSectionElement,
  HTMLTemplateElement,
  HTMLTextAreaElement,
  HTMLTimeElement,
  HTMLTrackElement,
  HTMLVideoElement,
  MediaStream,
  MediaStreamTrack,
  NamedNodeMap,
  PopStateEvent,
  RadioNodeList,
  ShadowRoot,
  SubmitEvent,
  Text,
  TimeRanges,
  Window,
  type CSSAnimation,
  type CSSTransition
} from "./index.js";
import { getRuntimeStats, resetRuntimeStats } from "./stats.js";

describe("runtime elements", () => {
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

  it("adopts template content with the template wrapper", () => {
    const sourceWindow = new Window();
    const targetWindow = new Window();
    const template = sourceWindow.document.createElement("template") as HTMLTemplateElement;
    const content = template.content;

    template.innerHTML = "<button>Save</button>";
    const button = template.content.firstElementChild;
    const adopted = targetWindow.document.adoptNode(template);

    expect(adopted).toBe(template);
    expect(adopted.content).toBe(content);
    expect(adopted.ownerDocument).toBe(targetWindow.document);
    expect(adopted.content.ownerDocument).toBe(targetWindow.document);
    expect(button?.ownerDocument).toBe(targetWindow.document);
    expect(adopted.innerHTML).toBe("<button>Save</button>");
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
    expect(imported.getInnerHTML()).toBe("<button>Save</button>");
    expect(imported.getHTML()).toBe("<button>Save</button>");
    expect(imported.content.firstChild?.ownerDocument).toBe(targetWindow.document);

    const host = targetWindow.document.createElement("section");
    host.appendChild(imported);
    expect(host.getInnerHTML()).toBe("<template><button>Save</button></template>");
    expect(host.getHTML()).toBe("<template><button>Save</button></template>");
  });

  it("serializes raw-text, void, and SVG elements by the HTML serialization rules", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      "<script>if (a < b && c) f()</script><style>.a > .b {}</style><noscript><img src=x></noscript>" +
      "<div title='a<b>&quot; '>x&nbsp;</div><keygen>" +
      "<svg viewBox='0 0 1 1'><style>.a > .b {}</style><foreignObject><style>p > a {}</style></foreignObject></svg>";

    expect(document.body.innerHTML).toBe(
      "<script>if (a < b && c) f()</script><style>.a > .b {}</style><noscript><img src=x></noscript>" +
        '<div title="a&lt;b&gt;&quot;&nbsp;">x&nbsp;</div><keygen>' +
        '<svg viewBox="0 0 1 1"><style>.a &gt; .b {}</style><foreignObject><style>p > a {}</style></foreignObject></svg>'
    );
    expect(document.querySelector("script")?.innerHTML).toBe("if (a < b && c) f()");

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = "a > b";
    svg.appendChild(style);
    expect(svg.outerHTML).toBe("<svg><style>a &gt; b</style></svg>");

    const parent = document.createElement("section");
    const host = parent.appendChild(document.createElement("div"));
    const shadowRoot = host.attachShadow({ mode: "open", serializable: true });
    shadowRoot.innerHTML = "<style>:host > p {}</style><p>x</p>";
    expect(parent.getHTML({ serializableShadowRoots: true })).toBe(
      '<div><template shadowrootmode="open" shadowrootserializable=""><style>:host > p {}</style><p>x</p></template></div>'
    );
  });

  it("keeps the prefixes of parsed xlink, xml, and xmlns attributes", () => {
    const window = new Window();
    const { document } = window;
    const html =
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"></use>' +
      '<use href="#b" xlink:href="#c"></use><text xml:lang="en"></text></svg>';
    document.body.innerHTML = html;

    expect(document.body.innerHTML).toBe(html);
    const [single, both] = document.querySelectorAll("use");
    expect(single.getAttributeNames()).toEqual(["xlink:href"]);
    expect(single.getAttribute("xlink:href")).toBe("#a");
    expect(single.hasAttribute("href")).toBe(false);
    expect(both.getAttributeNames()).toEqual(["href", "xlink:href"]);
    expect([both.getAttribute("href"), both.getAttribute("xlink:href")]).toEqual(["#b", "#c"]);

    // The href property falls back to xlink:href, as in SVG 2.
    const href = (element: unknown) => (element as { href: { baseVal: string } }).href;
    expect([href(single).baseVal, href(both).baseVal]).toEqual(["#a", "#b"]);
    href(single).baseVal = "#d";
    expect(single.getAttributeNames()).toEqual(["xlink:href"]);
    expect(single.getAttribute("xlink:href")).toBe("#d");
    href(both).baseVal = "#e";
    expect([both.getAttribute("href"), both.getAttribute("xlink:href")]).toEqual(["#e", "#c"]);
  });

  it("puts parsed xlink, xml, and xmlns attributes of foreign elements in their namespaces", () => {
    const XLINK = "http://www.w3.org/1999/xlink";
    const XML = "http://www.w3.org/XML/1998/namespace";
    const XMLNS = "http://www.w3.org/2000/xmlns/";
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
      '<use xlink:href="#a" xlink:foo="f"></use><use xlink:href="#b"></use>' +
      '<use xlink:href="#c"></use><text xml:lang="en"></text></svg>' +
      '<math><mi xml:lang="fr"></mi></math><a xlink:href="#h"></a>';
    const names = (element: Element) =>
      Array.from(element.attributes, (attribute) => [
        attribute.name,
        attribute.namespaceURI,
        attribute.prefix,
        attribute.localName
      ]);
    const [first, second, third] = document.querySelectorAll("use");

    expect(names(document.querySelector("svg")!)).toEqual([
      ["xmlns", XMLNS, null, "xmlns"],
      ["xmlns:xlink", XMLNS, "xmlns", "xlink"]
    ]);
    // Only the names in the parser's table get a namespace, and only on SVG
    // and MathML elements.
    expect(names(first)).toEqual([
      ["xlink:href", XLINK, "xlink", "href"],
      ["xlink:foo", null, null, "xlink:foo"]
    ]);
    expect(names(document.querySelector("text")!)).toEqual([["xml:lang", XML, "xml", "lang"]]);
    expect(names(document.querySelector("mi")!)).toEqual([["xml:lang", XML, "xml", "lang"]]);
    expect(names(document.querySelector("a")!)).toEqual([["xlink:href", null, null, "xlink:href"]]);

    expect(second.getAttributeNS(XLINK, "href")).toBe("#b");
    expect(second.getAttributeNodeNS(XLINK, "href")?.name).toBe("xlink:href");
    expect(third.getAttributeNode("xlink:href")?.namespaceURI).toBe(XLINK);

    second.setAttributeNS(XLINK, "xlink:href", "#z");
    expect(second.getAttributeNames()).toEqual(["xlink:href"]);
    expect(second.getAttribute("xlink:href")).toBe("#z");
    expect(second.outerHTML).toBe('<use xlink:href="#z"></use>');
    third.removeAttributeNS(XLINK, "href");
    expect(third.hasAttributes()).toBe(false);
  });

  it("creates canvas elements with patchable drawing methods", async () => {
    const window = new Window();
    const canvas = window.document.createElement("canvas") as HTMLCanvasElement;

    canvas.width = 640;
    canvas.height = 480;

    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(480);
    const context = canvas.getContext("2d");
    expect(context).toBeInstanceOf(window.CanvasRenderingContext2D);
    expect(context?.canvas).toBe(canvas);
    expect(canvas.getContext("2d")).toBe(context);
    expect(canvas.getContext("webgl")).toBeNull();
    expect(context?.measureText("abc")).toBeInstanceOf(window.TextMetrics);
    expect(context?.measureText("abc").width).toBe(30);
    expect(context?.getLineDash()).toEqual([]);
    context?.setLineDash([4, 2]);
    expect(context?.getLineDash()).toEqual([4, 2]);
    context?.setLineDash([5]);
    expect(context?.getLineDash()).toEqual([5, 5]);
    context?.setLineDash([1, -1]);
    expect(context?.getLineDash()).toEqual([5, 5]);
    const imageData = context?.createImageData(2, 3);
    expect(imageData).toBeInstanceOf(window.ImageData);
    expect(imageData?.data).toHaveLength(24);
    expect(context?.getImageData(0, 0, 1, 2).height).toBe(2);
    expect(context?.createLinearGradient(0, 0, 1, 1)).toBeInstanceOf(window.CanvasGradient);
    expect(context?.createPattern(canvas, "repeat")).toBeInstanceOf(window.CanvasPattern);
    expect(canvas.toDataURL()).toBe("data:image/png;base64,");
    expect(canvas.captureStream().getVideoTracks()).toHaveLength(1);
    expect(Object.getOwnPropertyNames(window.HTMLCanvasElement.prototype)).toContain(
      "oncontextlost"
    );
    const contextEvents: string[] = [];
    canvas.oncontextlost = (event) => contextEvents.push(event.type);
    canvas.setAttribute("oncontextrestored", "this.dataset.restored = event.type");
    canvas.dispatchEvent(new window.Event("contextlost"));
    canvas.dispatchEvent(new window.Event("contextrestored"));
    expect(contextEvents).toEqual(["contextlost"]);
    expect(canvas.dataset.restored).toBe("contextrestored");

    canvas.setAttribute("width", "bad");
    canvas.setAttribute("height", "-1");
    expect(canvas.width).toBe(300);
    expect(canvas.height).toBe(150);

    const blobs: Blob[] = [];
    canvas.toBlob((value) => {
      if (value) {
        blobs.push(value);
      }
    }, "image/jpeg");
    expect(blobs[0]).toBeInstanceOf(window.Blob);
    expect(blobs[0].type).toBe("image/jpeg");

    canvas.toBlob((value) => {
      if (value) {
        blobs.push(value);
      }
    }, "text/plain");
    expect(blobs[1].type).toBe("image/png");

    canvas.width = 320.8;
    canvas.height = 240.2;
    const offscreen = canvas.transferControlToOffscreen();
    expect(offscreen).toBeInstanceOf(window.OffscreenCanvas);
    expect(offscreen.width).toBe(320);
    expect(offscreen.height).toBe(240);
    expect(offscreen.getContext("2d")).toBeInstanceOf(window.CanvasRenderingContext2D);
    expect(offscreen.getContext("webgl")).toBeNull();
    expect((await offscreen.convertToBlob({ type: "image/webp" })).type).toBe("image/webp");
    expect((await offscreen.convertToBlob({ type: "application/json" })).type).toBe("image/png");
    const imageBitmap = offscreen.transferToImageBitmap();
    expect(imageBitmap).toBeInstanceOf(window.ImageBitmap);
    expect(imageBitmap.width).toBe(320);
    expect(imageBitmap.height).toBe(240);
  });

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

  it("renders connected innerText with block breaks and text transforms", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.innerHTML =
      "<div>The <strong>quick</strong> brown fox</div><script>ignored()</script><style>span { text-transform: uppercase; display: block; }</style><span>jumped over the lazy dog</span><svg>Hidden</svg>";
    expect(element.innerText).toBe(
      "The quick brown foxignored()span { text-transform: uppercase; display: block; }jumped over the lazy dogHidden"
    );

    window.document.body.appendChild(element);
    expect(element.innerText).toBe("The quick brown fox\nJUMPED OVER THE LAZY DOG");
    expect((element.querySelector("script") as HTMLElement).innerText).toBe("ignored()");
    expect((element.querySelector("style") as HTMLElement).innerText).toBe(
      "span { text-transform: uppercase; display: block; }"
    );
  });

  it("turns line breaks into br elements when setting innerText and outerText", () => {
    const window = new Window();
    const { document } = window;
    const span = document.createElement("span");

    span.innerText = "a\nb\r\nc\rd";
    expect(span.innerHTML).toBe("a<br>b<br>c<br>d");
    span.innerText = "\n\nx\n";
    expect(span.innerHTML).toBe("<br><br>x<br>");
    expect(span.childNodes.length).toBe(4);
    span.innerText = "plain <b>";
    expect(span.innerHTML).toBe("plain &lt;b&gt;");
    expect(span.childNodes.length).toBe(1);
    span.innerText = "";
    expect(span.childNodes.length).toBe(0);

    const host = document.createElement("div");
    host.innerHTML = "x<i></i>y";
    document.body.appendChild(host);
    (host.querySelector("i") as HTMLElement).outerText = "1\r\n2";
    expect(host.innerHTML).toBe("x1<br>2y");
    expect(host.childNodes.length).toBe(3);
  });

  it("supports Attr nodes and NamedNodeMap mutations", () => {
    const window = new Window();
    const element = window.document.createElement("div");
    const attribute = window.document.createAttribute("data-kind");

    expect(attribute.value).toBe("");
    expect(attribute.ownerDocument).toBe(window.document);
    attribute.value = "card";
    expect(attribute.nodeType).toBe(2);
    expect(attribute.ownerElement).toBeNull();
    expect(element.setAttributeNode(attribute)).toBeNull();
    expect(attribute.ownerElement).toBe(element);
    expect(element.getAttribute("data-kind")).toBe("card");
    expect(element.getAttributeNode("data-kind")).toBe(attribute);

    attribute.value = "panel";
    expect(element.getAttribute("data-kind")).toBe("panel");

    const replacement = window.document.createAttribute("data-kind");
    replacement.value = "dialog";
    expect(element.attributes.setNamedItem(replacement)).toBe(attribute);
    expect(attribute.ownerElement).toBeNull();
    expect(replacement.ownerElement).toBe(element);
    expect(element.attributes.toString()).toBe("[object NamedNodeMap]");
    expect(element.attributes.getNamedItem("data-kind")).toBe(replacement);
    expect(element.attributes.removeNamedItem("data-kind")).toBe(replacement);
    expect(element.getAttribute("data-kind")).toBeNull();
    expect(replacement.ownerElement).toBeNull();
    expect(() => element.attributes.removeNamedItem("data-kind")).toThrow(window.DOMException);

    const clone = replacement.cloneNode();
    expect(clone).toBeInstanceOf(Attr);
    expect(clone.ownerElement).toBeNull();
    expect(clone.name).toBe("data-kind");
    expect(clone.value).toBe("dialog");
  });

  it("keeps one live NamedNodeMap and children collection per node", () => {
    const window = new Window();
    const document = window.document;
    const element = document.createElement("div");
    const attributes = element.attributes as NamedNodeMap & Record<string, Attr | undefined>;
    const children = element.children;
    expect(element.attributes).toBe(attributes);
    expect(element.children).toBe(children);
    expect(document.children).toBe(document.children);
    const fragment = document.createDocumentFragment();
    expect(fragment.children).toBe(fragment.children);

    expect(attributes.length).toBe(0);
    element.setAttribute("data-a", "1");
    element.setAttribute("data-b", "2");
    expect(attributes.length).toBe(2);
    expect(attributes[1]?.name).toBe("data-b");
    expect(attributes.getNamedItem("data-a")?.value).toBe("1");
    expect(Object.getOwnPropertyNames(attributes)).toContain("data-b");
    element.removeAttribute("data-b");
    expect(attributes.length).toBe(1);
    expect(attributes["data-b"]).toBeUndefined();
    expect(Object.getOwnPropertyNames(attributes)).not.toContain("data-b");
    expect(Array.from(attributes, (attribute) => attribute.name)).toEqual(["data-a"]);
    // Namespaced attributes that share a qualified name change only the Attr records.
    element.setAttributeNS("urn:a", "key", "1");
    element.setAttributeNS("urn:b", "key", "2");
    expect(attributes.getNamedItem("key")?.value).toBe("1");
    expect(attributes.removeNamedItem("key").value).toBe("1");
    expect(attributes.getNamedItem("key")?.value).toBe("2");
    expect(attributes.removeNamedItem("key").value).toBe("2");
    expect(attributes.length).toBe(1);

    expect(children.length).toBe(0);
    const first = element.appendChild(document.createElement("span"));
    element.appendChild(document.createTextNode("text"));
    const second = element.appendChild(document.createElement("b"));
    expect(children.length).toBe(2);
    expect([...children]).toEqual([first, second]);
    first.remove();
    expect(children.item(0)).toBe(second);

    // The map and the collection follow their node into another document.
    const other = document.implementation.createHTMLDocument("");
    other.body.appendChild(element);
    expect(element.ownerDocument).toBe(other);
    expect(element.attributes).toBe(attributes);
    expect(element.children).toBe(children);
    element.setAttribute("data-c", "3");
    expect(attributes.length).toBe(2);
    expect(children.length).toBe(1);
    expect(children.item(0)).toBe(second);
    element.appendChild(other.createElement("i"));
    expect(children.length).toBe(2);
    expect(element.childNodes.length).toBe(3);
  });

  it("exposes NamedNodeMap named properties as unenumerable own properties", () => {
    const window = new Window();
    const element = window.document.createElement("div");
    element.setAttribute("id", "card");
    element.setAttribute("data-kind", "panel");
    const attributes = element.attributes as NamedNodeMap & Record<string, Attr | undefined>;

    expect(attributes[0]?.name).toBe("id");
    expect(attributes.ID).toBe(attributes[0]);
    expect("data-kind" in attributes).toBe(true);
    expect(Object.keys(attributes)).toEqual(["0", "1"]);
    expect(Object.getOwnPropertyNames(attributes)).toEqual(
      expect.arrayContaining(["0", "1", "length", "id", "data-kind"])
    );
    expect(Object.getOwnPropertyDescriptor(attributes, "id")?.enumerable).toBe(false);
    expect(Object.getOwnPropertyDescriptor(attributes, "data-kind")?.get?.()).toBe(attributes[1]);
    expect([...attributes].map((attribute) => attribute.value)).toEqual(["card", "panel"]);
    expect(attributes.item(1)).toBe(attributes[1]);
  });

  it("tracks namespace attributes in Attr nodes and NamedNodeMap", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.setAttributeNS("urn:test", "global:key", "one");
    element.setAttributeNS("urn:test", "global:key", "two");
    element.setAttributeNS("urn:other", "key", "three");
    element.setAttribute("ns1:key", "plain-one");
    element.setAttribute("ns2:key", "plain-two");

    expect(element.getAttributeNS("urn:test", "key")).toBe("two");
    expect(element.getAttributeNS("urn:other", "key")).toBe("three");
    expect(element.getAttribute("ns1:key")).toBe("plain-one");
    expect(element.getAttribute("ns2:key")).toBe("plain-two");
    expect(element.getAttributeNames()).toEqual(["global:key", "key", "ns1:key", "ns2:key"]);
    expect(element.hasAttributeNS("urn:test", "key")).toBe(true);
    expect(element.attributes.getNamedItemNS("urn:test", "key")?.name).toBe("global:key");
    expect(element.attributes.getNamedItemNS("urn:test", "key")?.ownerDocument).toBe(
      window.document
    );
    expect((element.attributes as NamedNodeMap & Record<string, Attr | null>)["global:key"]).toBe(
      element.attributes.getNamedItem("global:key")
    );

    element.removeAttributeNS("urn:test", "key");
    expect(element.hasAttributeNS("urn:test", "key")).toBe(false);
    expect(element.getAttributeNames()).toEqual(["key", "ns1:key", "ns2:key"]);

    element.setAttribute("key", "plain");
    const namespaced = window.document.createAttributeNS("urn:third", "key");
    namespaced.value = "namespaced";
    expect(element.attributes.setNamedItem(namespaced)).toBeNull();
    expect(element.getAttribute("key")).toBe("plain");
    expect(element.getAttributeNS("urn:third", "key")).toBe("namespaced");
  });

  it("keeps namespaced Attr node casing and named lookups namespace-aware", () => {
    const window = new Window();
    const document = window.document;
    const element = document.createElement("div");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const htmlNamespaced = document.createAttributeNS("http://www.w3.org/2000/svg", "KEY1");
    const htmlPlain = document.createAttribute("KEY2");
    const svgNamespaced = document.createAttributeNS("http://www.w3.org/2000/svg", "KEY1");
    const svgPlain = document.createAttribute("KEY2");

    htmlNamespaced.value = "one";
    htmlPlain.value = "two";
    svgNamespaced.value = "one";
    svgPlain.value = "two";
    element.setAttributeNode(htmlNamespaced);
    element.setAttributeNode(htmlPlain);
    svg.setAttributeNode(svgNamespaced);
    svg.setAttributeNode(svgPlain);

    expect(element.getAttributeNames()).toEqual(["KEY1", "key2"]);
    expect(element.getAttributeNode("key1")).toBeNull();
    expect(element.getAttributeNode("KEY2")).toBe(htmlPlain);
    expect((element.attributes as NamedNodeMap & Record<string, Attr | undefined>)["KEY1"]).toBe(
      undefined
    );
    expect((element.attributes as NamedNodeMap & Record<string, Attr | undefined>)["KeY2"]).toBe(
      htmlPlain
    );
    expect(svg.getAttributeNames()).toEqual(["KEY1", "key2"]);
    expect(svg.getAttributeNode("KEY1")).toBe(svgNamespaced);
    expect(svg.getAttributeNode("KEY2")).toBeNull();
    expect((svg.attributes as NamedNodeMap & Record<string, Attr | undefined>)["KEY1"]).toBe(
      svgNamespaced
    );
    expect((svg.attributes as NamedNodeMap & Record<string, Attr | undefined>)["KeY2"]).toBe(
      undefined
    );
  });

  it("infers common XML namespaces for SVG attributes", () => {
    const window = new Window();
    const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");

    svg.setAttribute("xmlns:xlink", "test");
    svg.setAttribute("xlink:href", "#a");

    expect(svg.attributes.getNamedItem("xmlns:xlink")?.namespaceURI).toBe(
      "http://www.w3.org/2000/xmlns/"
    );
    expect(svg.attributes.getNamedItem("xlink:href")?.namespaceURI).toBe(
      "http://www.w3.org/1999/xlink"
    );
    expect(svg.getAttributeNS("http://www.w3.org/1999/xlink", "href")).toBe("#a");
  });

  it("keeps native attribute order after namespaced Attr wrappers are materialized", () => {
    const window = new Window();
    const svg = window.document
      .createRange()
      .createContextualFragment(
        '<svg viewBox="0 0 10 10" stroke="red" fill="grey" xmlns="http://www.w3.org/2000/svg"></svg>'
      ).firstElementChild as Element;
    const xmlns = svg.getAttribute("xmlns") as string;

    svg.removeAttribute("xmlns");
    svg.setAttributeNS("http://www.w3.org/2000/xmlns/", "xmlns", xmlns);
    Array.from(svg.attributes);

    expect(svg.getAttributeNames()).toEqual(["viewBox", "stroke", "fill", "xmlns"]);
    expect(Array.from(svg.attributes).map((attribute) => attribute.name)).toEqual([
      "viewBox",
      "stroke",
      "fill",
      "xmlns"
    ]);
    expect((svg.attributes as NamedNodeMap & Record<string, Attr | undefined>).fill?.name).toBe(
      "fill"
    );

    const svgWithUnknownNamespace = window.document
      .createRange()
      .createContextualFragment(
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:unknown="http://test.com"></svg>'
      ).firstElementChild as Element;
    svgWithUnknownNamespace.setAttributeNS(
      "http://www.w3.org/2000/xmlns/",
      "xmlns",
      svgWithUnknownNamespace.getAttribute("xmlns") as string
    );

    expect(svgWithUnknownNamespace.getAttributeNames()).toEqual(["xmlns", "xmlns:unknown"]);
    expect(
      Array.from(svgWithUnknownNamespace.attributes).map((attribute) => attribute.name)
    ).toEqual(["xmlns", "xmlns:unknown"]);
  });

  it("reports invalid iframe sandbox flags once", () => {
    const window = new Window();
    const iframe = window.document.createElement("iframe") as HTMLElement & { sandbox: string };

    iframe.sandbox = "invalid";

    expect(window[HAPPY_DOM_API].virtualConsolePrinter.readAsString()).toBe(
      "Error while parsing the 'sandbox' attribute: 'invalid' is an invalid sandbox flag.\n"
    );
  });

  it("exposes connected id elements as window named properties", () => {
    const window = new Window("<main id='app'></main>");
    const namedWindow = window as Window & Record<string, unknown>;
    const app = window.document.getElementById("app");

    expect(namedWindow.app).toBe(app);
    expect(window.opener).toBeNull();

    const panel = window.document.createElement("section");
    panel.id = "panel";
    expect(namedWindow.panel).toBeUndefined();

    window.document.body.appendChild(panel);
    expect(namedWindow.panel).toBe(panel);

    panel.remove();
    expect(namedWindow.panel).toBeUndefined();

    const first = window.document.createElement("div");
    const second = window.document.createElement("span");
    first.id = "shared";
    second.id = "shared";
    window.document.body.append(first, second);

    const shared = namedWindow.shared as {
      item(index: number): Element | null;
      length: number;
    };
    expect(shared).toBeInstanceOf(window.HTMLCollection);
    expect(shared.length).toBe(2);
    expect(shared.item(0)).toBe(first);
    expect(shared.item(1)).toBe(second);

    first.id = "renamed";
    expect(namedWindow.shared).toBe(second);
    expect(namedWindow.renamed).toBe(first);

    const opener = window.document.createElement("div");
    opener.id = "opener";
    window.document.body.appendChild(opener);
    expect(window.opener).toBeNull();
  });

  it("gives an environment global the window's named objects, live", () => {
    const window = new Window("<div id='container'></div>");
    const document = window.document;
    const global: Record<string, unknown> = {};
    const restore = window._installNamedPropertiesObject(global);
    // A bare identifier, as a test script reads it from the global.
    const bare = (name: string): unknown =>
      new Function(
        "global",
        `with (global) { return typeof ${name} === "undefined" ? undefined : ${name}; }`
      )(global);

    expect(global.container).toBe(document.getElementById("container"));
    const container = document.getElementById("container")!;
    container.innerHTML = "<div id=host>Second</div>";
    const host = document.getElementById("host");
    expect(bare("host")).toBe(host);
    expect("host" in global).toBe(true);

    // Removal and renaming update the names, with no stale property left behind.
    container.innerHTML = "";
    expect("host" in global).toBe(false);
    expect(bare("host")).toBeUndefined();
    container.insertAdjacentHTML("beforeend", "<p id=one></p>");
    const one = document.getElementById("one")!;
    one.id = "two";
    expect("one" in global).toBe(false);
    expect(global.two).toBe(one);

    // The names of embed, form, img and object elements count, in tree order with ids.
    container.innerHTML = "<img name=n><div name=n></div><form name=n></form><b id=n></b>";
    const named = global.n as HTMLCollection;
    expect(named).toBeInstanceOf(window.HTMLCollection);
    expect([...named].map((element) => element.localName)).toEqual(["img", "form", "b"]);
    container.querySelector("img")!.setAttribute("name", "m");
    expect([...named].map((element) => element.localName)).toEqual(["form", "b"]);
    expect(global.m).toBe(container.querySelector("img"));

    // The first frame by name gives its window.
    const iframe = document.createElement("iframe") as HTMLIFrameElement;
    iframe.name = "frame";
    container.append(iframe);
    expect(global.frame).toBe(iframe.contentWindow);

    // Shadow trees are not searched.
    const shadow = document.createElement("div");
    container.append(shadow);
    shadow.attachShadow({ mode: "open" }).innerHTML = "<span id=inside></span>";
    expect("inside" in global).toBe(false);

    // The global's own properties shadow named ones.
    global.two = 5;
    expect(global.two).toBe(5);

    restore();
    expect("m" in global).toBe(false);
  });

  it("shares window accessors without mixing up windows", () => {
    const first = new Window("<main id='app'>first</main>");
    const second = new Window("<main id='app'>second</main>");
    const firstNamed = first as Window & Record<string, unknown>;
    const secondNamed = second as Window & Record<string, unknown>;
    const getter = (window: Window, name: string) =>
      Object.getOwnPropertyDescriptor(window, name)?.get;

    // Identical getters keep every window on one V8 hidden class instead of dictionary mode.
    expect(getter(first, "app")).toBe(getter(second, "app"));
    expect(getter(first, "scrollX")).toBe(getter(second, "scrollX"));
    expect(firstNamed.app).toBe(first.document.getElementById("app"));
    expect(secondNamed.app).toBe(second.document.getElementById("app"));
    second.scroll(5, 7);
    expect([first.scrollX, first.pageYOffset]).toEqual([0, 0]);
    expect([second.scrollX, second.pageYOffset]).toEqual([5, 7]);

    firstNamed.app = "replaced";
    expect(firstNamed.app).toBe("replaced");
    expect(secondNamed.app).toBe(second.document.getElementById("app"));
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

    // Chromium: the animation longhands set later fold into the shorthand, which
    // lists every component; word-wrap is an alias of overflow-wrap; a unitless
    // block-size is invalid.
    const expectedStyle =
      "display: none; flex-direction: column; background-color: red; left: 12px; width: 140px; inline-size: 100%; outline: none; animation: 0s ease 0s 1 normal none running none; min-width: max-content; border: 0px; overflow-wrap: normal; clip-path: inset(50%); caret-color: transparent; transition-duration: 0s; top: 0px;";
    expect(element.getAttribute("style")).toBe(expectedStyle);
    // As in Chromium, the outline shorthand serializes in place.
    expect(element.style.item(element.style.length - 1)).toBe("top");
    expect(element.style.outlineStyle).toBe("none");
    expect(element.style.getPropertyValue("backgroundColor")).toBe("red");
    expect(element.style.getPropertyValue("outline-color")).toBe("initial");
    const styleAttribute = element.getAttributeNode("style");
    expect(styleAttribute).toBeInstanceOf(Attr);
    expect(styleAttribute?.localName).toBe("style");
    expect(styleAttribute?.name).toBe("style");
    expect(styleAttribute?.value).toBe(expectedStyle);
    // As in Chromium, only connected elements have a computed style.
    expect(window.getComputedStyle(element).display).toBe("");
    window.document.body.append(element);
    expect(window.getComputedStyle(element).display).toBe("none");
    const connected = (name: string) =>
      window.document.body.appendChild(window.document.createElement(name));
    expect(window.getComputedStyle(connected("div")).display).toBe("block");
    expect(window.getComputedStyle(connected("input")).display).toBe("inline-block");

    element.style.removeProperty("display");
    expect(element.style.display).toBe("");
    element.style.visibility = "hidden";
    element.style.opacity = "0";
    element.style.content = '"*"';
    element.appendChild(child);
    expect(window.getComputedStyle(child).visibility).toBe("hidden");
    expect(window.getComputedStyle(element).opacity).toBe("0");
    expect(window.getComputedStyle(element).content).toBe('"*"');
    // content is not inherited, and no rule styles the ::before.
    expect(window.getComputedStyle(element, "::before").content).toBe("none");

    element.hidden = true;
    expect(element.hasAttribute("hidden")).toBe(true);
    expect(window.getComputedStyle(element).display).toBe("none");
  });

  it("serializes zero lengths, numbers, and ratios in canonical form", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    const style = element.style;
    (style as unknown as { flexBasis: number }).flexBasis = 0;
    style.setProperty("flex-grow", "30.0");
    style.setProperty("flex-shrink", "01");
    style.setProperty("line-height", "1.50");
    style.setProperty("margin-top", "0");
    style.setProperty("padding-left", "-0");
    style.setProperty("border-top-width", "0");
    (style as unknown as { aspectRatio: number }).aspectRatio = 2;

    expect(element.getAttribute("style")).toBe(
      // Chromium folds the three flex longhands into the shorthand.
      "flex: 30 1 0px; line-height: 1.5; margin-top: 0px; padding-left: 0px; border-top-width: 0px; aspect-ratio: 2 / 1;"
    );

    style.setProperty("aspect-ratio", "16/9");
    expect(style.getPropertyValue("aspect-ratio")).toBe("16 / 9");
    style.setProperty("aspect-ratio", "auto");
    expect(style.getPropertyValue("aspect-ratio")).toBe("auto");
    style.setProperty("line-height", "1.5em");
    expect(style.getPropertyValue("line-height")).toBe("1.5em");
    style.setProperty("flex-basis", "10%");
    expect(style.getPropertyValue("flex-basis")).toBe("10%");
    element.setAttribute("style", "flex-grow: 2.0; aspect-ratio: 1.5");
    expect(style.getPropertyValue("flex-grow")).toBe("2");
    expect(style.getPropertyValue("aspect-ratio")).toBe("1.5 / 1");
  });

  it("serializes hex colors in color properties as rgb(), as browsers do", () => {
    const window = new Window();
    const style = window.document.createElement("div").style;

    style.setProperty("color", "#1d1d1d");
    expect(style.getPropertyValue("color")).toBe("rgb(29, 29, 29)");
    style.setProperty("background-color", "#ABC");
    expect(style.getPropertyValue("background-color")).toBe("rgb(170, 187, 204)");
    style.setProperty("fill", "#11223380");
    expect(style.getPropertyValue("fill")).toBe("rgba(17, 34, 51, 0.5)");
    style.setProperty("stroke", "#1122");
    expect(style.getPropertyValue("stroke")).toBe("rgba(17, 17, 34, 0.133)");
    style.setProperty("border-color", "#000 #fff");
    expect(style.getPropertyValue("border-color")).toBe("rgb(0, 0, 0) rgb(255, 255, 255)");

    // Named colors, keywords, and var() stay as written, as do shorthands
    // that browsers reorder and properties that are not colors.
    style.setProperty("color", "red");
    expect(style.getPropertyValue("color")).toBe("red");
    style.setProperty("outline-color", "var(--ring, #fff)");
    expect(style.getPropertyValue("outline-color")).toBe("var(--ring, #fff)");
    style.setProperty("box-shadow", "0 0 1px #fff");
    // Chromium serializes a shadow with its color first, as rgb().
    expect(style.getPropertyValue("box-shadow")).toBe("rgb(255, 255, 255) 0px 0px 1px");
    style.setProperty("content", '"#fff"');
    expect(style.getPropertyValue("content")).toBe('"#fff"');
  });

  it("defines the offset members on HTMLElement.prototype", () => {
    const window = new Window();
    const names = ["offsetWidth", "offsetHeight", "offsetLeft", "offsetTop"];
    for (const name of names) {
      expect(Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, name)?.get).toBeTypeOf(
        "function"
      );
      expect(Object.getOwnPropertyDescriptor(window.Element.prototype, name)).toBeUndefined();
    }

    const div = window.document.createElement("div");
    div.style.width = "40px";
    div.style.height = "12px";
    window.document.body.appendChild(div);
    // Layout off: geometry is zero (docs/design/defaults.md).
    expect(div.offsetWidth).toBe(0);
    expect(div.offsetHeight).toBe(0);
    const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");
    expect("offsetWidth" in svg).toBe(false);

    // Tests commonly patch and restore the HTMLElement descriptor.
    const original = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, "offsetHeight")!;
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get: () => 99
    });
    expect(div.offsetHeight).toBe(99);
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", original);
    expect(div.offsetHeight).toBe(0);
  });

  it("finds head and body in the current tree after they are replaced", () => {
    const window = new Window();
    const document = window.document;
    const html = document.documentElement;
    const originalBody = document.body;

    // The fragment parser creates a new head and body for an <html> context.
    html.innerHTML = "";
    expect(html.outerHTML).toBe("<html><head></head><body></body></html>");
    expect(originalBody.isConnected).toBe(false);
    expect(document.body).not.toBe(originalBody);
    expect(document.body).toBe(html.lastElementChild);
    expect(document.head).toBe(html.firstElementChild);
    const container = document.createElement("div");
    container.id = "popper-container";
    document.body.appendChild(container);
    expect(document.querySelector("#popper-container")).toBe(container);
    expect(document.getElementById("popper-container")).toBe(container);

    document.body.remove();
    expect(document.body).toBeNull();
    const frameset = document.createElement("frameset");
    const body = document.createElement("body");
    html.append(frameset, body);
    expect(document.body).toBe(frameset);
    frameset.remove();
    expect(document.body).toBe(body);

    document.head.remove();
    expect(document.head).toBeNull();
    const head = document.createElement("head");
    html.prepend(head);
    expect(document.head).toBe(head);

    html.remove();
    expect(document.documentElement).toBeNull();
    expect(document.body).toBeNull();
    expect(document.head).toBeNull();
    document.appendChild(html);
    expect(document.documentElement).toBe(html);
    expect(document.body).toBe(body);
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

  it("gives each simple HTML element interface its own class", () => {
    const window = new Window();
    const document = window.document;
    const interfaces: Array<[string, string[]]> = [
      ["HTMLBRElement", ["br"]],
      ["HTMLDivElement", ["div"]],
      ["HTMLDListElement", ["dl"]],
      ["HTMLHeadElement", ["head"]],
      ["HTMLHeadingElement", ["h1", "h2", "h3", "h4", "h5", "h6"]],
      ["HTMLHRElement", ["hr"]],
      ["HTMLMenuElement", ["menu"]],
      ["HTMLParagraphElement", ["p"]],
      ["HTMLPictureElement", ["picture"]],
      ["HTMLPreElement", ["pre", "listing", "xmp"]],
      ["HTMLSpanElement", ["span"]]
    ];
    const windowRecord = window as unknown as Record<string, new () => HTMLElement>;
    const constructors = interfaces.map(([name]) => windowRecord[name]);
    expect(new Set(constructors).size).toBe(interfaces.length);

    const host = document.createElement("section");
    for (const [name, localNames] of interfaces) {
      const constructor = windowRecord[name];
      expect(constructor).not.toBe(window.HTMLElement);
      expect(constructor.prototype).toBeInstanceOf(window.HTMLElement);
      for (const localName of localNames) {
        const elements: Element[] = [document.createElement(localName)];
        // The parser drops <head> in body content, as browsers do.
        if (localName !== "head") {
          host.innerHTML = `<${localName}></${localName}>`;
          elements.push(host.firstElementChild!);
        }
        for (const element of elements) {
          expect(element).toBeInstanceOf(constructor);
          expect(Object.prototype.toString.call(element)).toBe(`[object ${name}]`);
          for (const other of constructors) {
            if (other !== constructor) {
              expect(element).not.toBeInstanceOf(other);
            }
          }
        }
      }
    }

    const section = document.createElement("section");
    expect(section).toBeInstanceOf(window.HTMLElement);
    for (const constructor of constructors) {
      expect(section).not.toBeInstanceOf(constructor);
    }
  });

  it("keeps custom property names case-sensitive", () => {
    const window = new Window();
    const element = window.document.createElement("div");
    const style = element.style;

    style.setProperty("--ui-pointerEvents", "all");
    style.setProperty("--Foo", "1");
    expect(element.getAttribute("style")).toBe("--ui-pointerEvents: all; --Foo: 1;");
    expect(style.getPropertyValue("--ui-pointerEvents")).toBe("all");
    expect(style.getPropertyValue("--ui-pointer-events")).toBe("");
    expect(style.getPropertyValue("--foo")).toBe("");
    expect(style.item(1)).toBe("--Foo");
    expect(style.removeProperty("--Foo")).toBe("1");
    expect(style.length).toBe(1);

    element.setAttribute("style", "--myVar: red; --myvar: blue; color: var(--myVar)");
    expect(style.getPropertyValue("--myVar")).toBe("red");
    expect(style.getPropertyValue("--myvar")).toBe("blue");
    window.document.body.appendChild(element);
    expect(window.getComputedStyle(element).getPropertyValue("--myVar")).toBe("red");
    expect(window.getComputedStyle(element).color).toBe("rgb(255, 0, 0)");

    const sheet = window.document.createElement("style");
    sheet.textContent = ".themed { --Accent: green; background-color: var(--Accent); }";
    window.document.head.appendChild(sheet);
    const themed = window.document.createElement("span");
    themed.className = "themed";
    window.document.body.appendChild(themed);
    expect(window.getComputedStyle(themed).getPropertyValue("--Accent")).toBe("green");
    expect(window.getComputedStyle(themed).backgroundColor).toBe("rgb(0, 128, 0)");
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
    style.disabled = true;
    expect(style.disabled).toBe(true);
    expect(style.getAttribute("disabled")).toBeNull();
    expect(style.sheet?.cssRules).toHaveLength(2);
    expect((style.sheet?.cssRules[0] as CSSStyleRule).selectorText).toBe("h1");
    expect((style.sheet?.cssRules[0] as CSSStyleRule).style.color).toBe("blue");
    style.textContent = "section { visibility: hidden; }";
    expect(style.sheet?.cssRules.map((rule) => rule.cssText)).toEqual([
      "section { visibility: hidden; }"
    ]);
    style.textContent = "html { background-color: blue; }";
    style.disabled = false;
    const documentElementStyle = window.getComputedStyle(window.document.documentElement);
    expect(documentElementStyle.backgroundColor).toBe("rgb(0, 0, 255)");
    const textNode = style.firstChild as Text;
    textNode.data = "html { background-color: green; }";
    expect(style.sheet?.cssRules[0].cssText).toBe("html { background-color: green; }");
    expect(documentElementStyle.backgroundColor).toBe("rgb(0, 128, 0)");
    // Unrelated mutations keep the sheet; changes to its children replace it.
    window.document.body.append("unrelated");
    expect(style.sheet?.cssRules[0].cssText).toBe("html { background-color: green; }");
    const appended = style.appendChild(window.document.createTextNode("p { color: red; }"));
    expect(style.sheet?.cssRules.map((rule) => rule.cssText)).toEqual([
      "html { background-color: green; }",
      "p { color: red; }"
    ]);
    appended.appendData(" a { color: red; }");
    expect(style.sheet?.cssRules).toHaveLength(3);
    appended.remove();
    expect(style.sheet?.cssRules).toHaveLength(1);
    style.remove();
    expect(window.document.styleSheets).toEqual([]);
    expect(style.sheet).toBeNull();
  });

  it("keeps a style element's @import rules and applies data: imports", () => {
    const window = new Window();
    const { document } = window;
    const style = document.createElement("style") as HTMLStyleElement;
    style.textContent =
      '@import "data:text/css,body{color:green}" screen; ' +
      "@import url(other.css) layer(base) supports(display: grid); p { color: red; }";
    document.head.append(style);

    const sheet = style.sheet!;
    expect(sheet.cssRules).toHaveLength(3);
    const [first, second] = sheet.cssRules as unknown as InstanceType<
      typeof window.CSSImportRule
    >[];
    expect(first).toBeInstanceOf(window.CSSImportRule);
    expect(first.href).toBe("data:text/css,body{color:green}");
    expect(first.media.mediaText).toBe("screen");
    expect(first.layerName).toBeNull();
    expect(second.layerName).toBe("base");
    expect(second.supportsText).toBe("display: grid");
    expect(second.cssText).toBe('@import url("other.css") layer(base) supports(display: grid);');
    expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 128, 0)");

    const imported = first.styleSheet!;
    expect(imported.ownerRule).toBe(first);
    expect(imported.parentStyleSheet).toBe(sheet);
    expect(imported.cssRules[0].cssText).toBe("body { color: green; }");
    first.media.mediaText = "print";
    expect(first.cssText).toBe('@import url("data:text/css,body{color:green}") print;');
    expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 0, 0)");

    sheet.deleteRule(0);
    expect(imported.parentStyleSheet).toBeNull();
  });

  it("gives a style element a sheet only for CSS and replaces it on each update", async () => {
    const window = new Window();
    const { document } = window;
    const style = document.createElement("style") as HTMLStyleElement;
    style.type = "no/mime";
    style.textContent = "body { color: green; }";
    let loads = 0;
    style.addEventListener("load", () => loads++);
    document.head.append(style);

    expect(style.sheet).toBeNull();
    expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 0, 0)");
    style.type = "TEXT/CSS";
    expect(document.styleSheets).toEqual([style.sheet]);
    expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 128, 0)");
    style.type = " text/css ";
    expect(document.styleSheets).toEqual([]);
    style.removeAttribute("type");

    const sheet = style.sheet!;
    style.append(document.createComment(""));
    expect(style.sheet).not.toBe(sheet);
    expect(sheet.ownerNode).toBeNull();
    expect(style.sheet!.rules).toBe(style.sheet!.cssRules);
    expect(style.sheet!.addRule("p", "color: red")).toBe(-1);
    expect(style.sheet!.cssRules[1].cssText).toBe("p { color: red; }");
    style.sheet!.removeRule(1);
    expect(style.sheet!.cssRules).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loads).toBe(1);
    style.textContent = "body { color: blue; }";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loads).toBe(2);
  });

  it("lists a shadow root's own sheets in shadowRoot.styleSheets", () => {
    const window = new Window();
    const host = window.document.createElement("div");
    window.document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const style = window.document.createElement("style") as HTMLStyleElement;
    style.textContent = ":host { color: red; }";
    shadow.append(style);
    shadow.adoptedStyleSheets = [new window.CSSStyleSheet()];

    expect(shadow.styleSheets).toEqual([style.sheet]);
    expect(window.document.styleSheets).toEqual([]);
  });

  it("resolves URLs against the first base element and the content-language pragma", () => {
    const window = new Window({ url: "https://example.test/dir/page.html" });
    const { document } = window;
    document.head.innerHTML =
      '<base href="data:/,x"><base href="https://cdn.example.test/">' +
      '<meta http-equiv="content-language" content="de-DE">';
    const link = document.createElement("a") as HTMLAnchorElement;
    link.href = "blah";

    // A data: base URL falls back to the document's URL.
    expect(link.href).toBe("https://example.test/dir/blah");
    document.querySelector("base")!.remove();
    expect(link.href).toBe("https://cdn.example.test/blah");
    expect((document.querySelector("base") as HTMLBaseElement).href).toBe(
      "https://cdn.example.test/"
    );

    const meta = document.createElement("meta") as HTMLMetaElement;
    meta.httpEquiv = "content-language";
    meta.content = "fr";
    document.head.append(meta);
    expect(document.querySelector(":root:lang(fr)")).toBe(document.documentElement);
    meta.remove();
    expect(document.querySelector(":root:lang(fr)")).toBe(document.documentElement);
    expect((document.createElement("link") as HTMLLinkElement).fetchPriority).toBe("auto");
  });

  it("takes the page color scheme from the first valid meta color-scheme", () => {
    const window = new Window();
    const { document } = window;
    const root = document.documentElement;
    const host = document.createElement("div");
    document.body.append(host);
    const inner = document.createElement("span");
    host.attachShadow({ mode: "open" }).append(inner);
    const style = document.createElement("style");
    style.textContent =
      ":root, span { color: CanvasText } @media (prefers-color-scheme: dark) { :root { width: 1px } }";
    document.head.append(style);
    const color = (element: Element) => window.getComputedStyle(element).color;
    const light = color(root);

    const meta = document.createElement("meta") as HTMLMetaElement;
    meta.name = "Color-Scheme";
    meta.content = ",,invalid";
    document.head.append(meta);
    expect(color(root)).toBe(light);
    meta.content = " only dark ";
    const dark = color(root);
    expect(dark).not.toBe(light);
    expect(color(inner)).toBe(dark);
    expect(window.getComputedStyle(root).getPropertyValue("color-scheme")).toBe("normal");
    // prefers-color-scheme still follows the (light) preference.
    expect(window.getComputedStyle(root).width).not.toBe("1px");

    // The first meta whose content parses applies.
    const first = document.createElement("meta");
    first.setAttribute("name", "color-scheme");
    first.setAttribute("content", "light dark");
    document.head.prepend(first);
    expect(color(root)).toBe(light);
    first.remove();
    expect(color(root)).toBe(dark);
    meta.removeAttribute("name");
    expect(color(root)).toBe(light);
    meta.name = "color-scheme";
    expect(color(root)).toBe(dark);
    document.head.remove();
    expect(color(root)).toBe(light);
  });

  it("applies stylesheet rules with fast selector prefiltering", () => {
    const window = new Window();
    const style = window.document.createElement("style");
    const parent = window.document.createElement("section");
    const button = window.document.createElement("button");
    button.className = "primary";
    parent.appendChild(button);
    window.document.body.appendChild(parent);

    style.textContent = `
      [data-missing] { color: red; }
      button::before { color: red; }
      button.primary { color: green; }
      [data-panel] .primary { background-color: blue; }
    `;
    window.document.head.appendChild(style);

    expect(window.getComputedStyle(button).color).toBe("rgb(0, 128, 0)");
    // Chromium's UA sheet gives buttons a background.
    expect(window.getComputedStyle(button).backgroundColor).toBe("rgb(239, 239, 239)");
    parent.setAttribute("data-panel", "");
    expect(window.getComputedStyle(button).backgroundColor).toBe("rgb(0, 0, 255)");
  });

  it("matches shadow stylesheet selectors anchored at host", () => {
    const window = new Window();
    const host = window.document.createElement("section");
    host.className = "active";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { display: block; color: green; }
        :host(.active) .label { background-color: blue; }
        :host(.active) > .direct { width: 25px; }
        :host(.active) > .nested { width: 100px; }
        :host(.active) > div .nested { height: 30px; }
        :host-context(.theme) .label { height: 10px; }
      </style>
      <span class="label">Label</span>
      <button class="direct">Direct</button>
      <div><button class="nested">Nested</button></div>
    `;
    const wrapper = window.document.createElement("main");
    wrapper.className = "theme";
    wrapper.appendChild(host);
    window.document.body.appendChild(wrapper);
    const label = root.querySelector(".label") as HTMLElement;
    const direct = root.querySelector(".direct") as HTMLElement;
    const nested = root.querySelector(".nested") as HTMLElement;

    expect(window.getComputedStyle(host).color).toBe("rgb(0, 128, 0)");
    expect(window.getComputedStyle(label).backgroundColor).toBe("rgb(0, 0, 255)");
    // Stylo's selectors crate does not parse :host-context() (Chromium supports it).
    expect(window.getComputedStyle(label).height).toBe("auto");
    expect(window.getComputedStyle(direct).width).toBe("25px");
    expect(window.getComputedStyle(nested).width).toBe("auto");
    expect(window.getComputedStyle(nested).height).toBe("30px");
  });

  it("does not reject selectors based on punctuation inside attributes or Unicode names", () => {
    const window = new Window(`
      <style>
        a[href$=".pdf"] { display: none; }
        a[href="#main"] { visibility: hidden; }
        .café, #été { display: none; }
      </style>
      <a id="pdf" href="a.pdf">pdf</a><a id="fragment" href="#main">fragment</a>
      <div id="accent" class="café"></div><div id="été"></div>
      <a id="other" href="a.txt">other</a>
    `);
    const style = (id: string) => window.getComputedStyle(window.document.getElementById(id)!);
    expect(style("pdf").display).toBe("none");
    expect(style("fragment").visibility).toBe("hidden");
    expect(style("accent").display).toBe("none");
    expect(style("été").display).toBe("none");
    expect(style("other").display).not.toBe("none");
  });

  it("does not dispatch form activation for same-named elements outside HTML", () => {
    const window = new Window();
    const { document } = window;
    const form = document.createElement("form");
    const label = document.createElement("label");
    const foreignInput = document.createElementNS(null, "input");
    foreignInput.id = "foreign";
    foreignInput.setAttribute("required", "");
    label.htmlFor = foreignInput.id;
    form.append(label, foreignInput, document.createElementNS("urn:other", "button"));
    document.body.append(form);
    for (const element of form.children) {
      expect(element.dispatchEvent(new window.MouseEvent("click"))).toBe(true);
    }
    expect(label.control).toBeNull();
    expect(form.elements).toHaveLength(0);
    expect(form.checkValidity()).toBe(true);
  });

  it("groups radios only by a non-empty name within one form owner and tree", () => {
    const window = new Window();
    const document = window.document;
    const radio = (name?: string) => {
      const input = document.createElement("input") as HTMLInputElement;
      input.type = "radio";
      if (name !== undefined) {
        input.name = name;
      }
      return input;
    };

    // Radios without a name, or with an empty one, are in no group.
    const unnamed = [radio(), radio(), radio("")];
    document.body.append(...unnamed);
    for (const input of unnamed) {
      input.checked = true;
    }
    expect(unnamed.map((input) => input.checked)).toEqual([true, true, true]);
    unnamed[1].dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(unnamed.map((input) => input.checked)).toEqual([true, true, true]);

    // Checking an unnamed radio does not search the document for a group.
    const querySelectorAll = document.querySelectorAll.bind(document);
    let documentQueries = 0;
    document.querySelectorAll = ((selectors: string) => {
      documentQueries++;
      return querySelectorAll(selectors);
    }) as typeof document.querySelectorAll;
    unnamed[0].checked = false;
    unnamed[0].checked = true;
    expect(documentQueries).toBe(0);

    // A named group spans one tree: a detached radio or one in a shadow root
    // does not uncheck connected radios with the same name.
    const connected = radio("pick");
    document.body.append(connected);
    connected.checked = true;
    const detachedHost = document.createElement("div");
    const detached = [radio("pick"), radio("pick")];
    detachedHost.append(...detached);
    detached[0].checked = true;
    expect(connected.checked).toBe(true);
    detached[1].checked = true;
    expect(detached[0].checked).toBe(false);
    expect(connected.checked).toBe(true);
    const lone = radio("pick");
    lone.checked = true;
    expect(connected.checked).toBe(true);

    const shadowHost = document.createElement("div");
    document.body.append(shadowHost);
    const shadowRoot = shadowHost.attachShadow({ mode: "open" });
    const shadowed = [radio("pick"), radio("pick")];
    shadowRoot.append(...shadowed);
    shadowed[0].checked = true;
    expect(connected.checked).toBe(true);
    shadowed[1].checked = true;
    expect(shadowed[0].checked).toBe(false);
    expect(connected.checked).toBe(true);

    const sibling = radio("pick");
    document.body.append(sibling);
    sibling.checked = true;
    expect(connected.checked).toBe(false);
    expect(shadowed[1].checked).toBe(true);
  });

  it("checks a required radio group within its own tree and form owner", () => {
    const window = new Window();
    const document = window.document;
    const radio = (name: string, { checked = false, required = false } = {}) => {
      const input = document.createElement("input") as HTMLInputElement;
      input.type = "radio";
      input.name = name;
      input.checked = checked;
      input.required = required;
      return input;
    };

    // A detached radio is its own group's tree, not the document's.
    const required = radio("g", { required: true });
    const checked = radio("g", { checked: true });
    document.body.append(required, checked);
    expect(required.validity?.valueMissing).toBe(false);
    checked.remove();
    expect(required.validity?.valueMissing).toBe(true);
    expect(required.matches(":invalid")).toBe(true);
    const lone = radio("g", { required: true });
    expect(lone.validity?.valueMissing).toBe(true);

    // A disconnected subtree, and a shadow root, each hold their own group.
    const container = document.createElement("div");
    container.append(lone);
    container.append(radio("g", { checked: true }));
    expect(lone.validity?.valueMissing).toBe(false);
    const host = document.createElement("div");
    document.body.append(host);
    const shadowRoot = host.attachShadow({ mode: "open" });
    const shadowed = radio("g", { required: true });
    shadowRoot.append(shadowed);
    expect(shadowed.matches(":invalid")).toBe(true);
    shadowRoot.append(radio("g", { checked: true }));
    expect(shadowed.matches(":valid")).toBe(true);
    expect(required.validity?.valueMissing).toBe(true);

    // A form splits the group; an unnamed radio is never in a required group (Chromium).
    const form = document.createElement("form");
    const inForm = radio("g", { required: true });
    form.append(inForm);
    document.body.append(form, radio("g", { checked: true }));
    expect(required.validity?.valueMissing).toBe(false);
    expect(inForm.validity?.valueMissing).toBe(true);
    const unnamed = radio("", { required: true });
    document.body.append(unnamed);
    expect(unnamed.validity?.valueMissing).toBe(false);
    expect(unnamed.matches(":valid")).toBe(true);
  });

  it("unchecks the group's other radios when a checked radio joins it by insertion", () => {
    const { document } = new Window();
    const radio = (checked: boolean, name = "g") => {
      const input = document.createElement("input") as HTMLInputElement;
      input.type = "radio";
      input.name = name;
      input.checked = checked;
      return input;
    };

    // Becoming connected joins the document's group.
    const connected = radio(true);
    document.body.append(connected);
    const moving = radio(true);
    const holder = document.createElement("div");
    holder.append(moving);
    expect(connected.checked).toBe(true);
    document.body.appendChild(holder);
    expect(connected.checked).toBe(false);
    expect(moving.checked).toBe(true);

    // A disconnected tree without a form owner keeps both checked; a form owner doesn't.
    const container = document.createElement("div");
    const [first, second] = [radio(true), radio(true)];
    container.append(first, second);
    expect([first.checked, second.checked]).toEqual([true, true]);
    const form = document.createElement("form");
    const owned = radio(true);
    form.appendChild(owned);
    form.insertBefore(radio(true), null);
    expect(owned.checked).toBe(false);
    // An unnamed radio is in no group.
    const unnamed = radio(true, "");
    form.append(unnamed, radio(true, ""));
    expect(unnamed.checked).toBe(true);

    // Of several inserted together, the last checked one in tree order stays checked.
    const fragment = document.createDocumentFragment();
    const [a, b] = [radio(true, "f"), radio(true, "f")];
    fragment.append(a, b);
    form.appendChild(fragment);
    expect([a.checked, b.checked]).toEqual([false, true]);
    const [c, d] = [radio(true, "f"), radio(true, "f")];
    form.append(c, d);
    expect([b.checked, c.checked, d.checked]).toEqual([false, false, true]);
    form.innerHTML = '<input type="radio" name="h" checked><input type="radio" name="h" checked>';
    expect([...form.children].map((input) => (input as HTMLInputElement).checked)).toEqual([
      false,
      true
    ]);
    form.insertAdjacentHTML("beforeend", '<input type="radio" name="h" checked>');
    expect([...form.children].map((input) => (input as HTMLInputElement).checked)).toEqual([
      false,
      false,
      true
    ]);
    container.innerHTML =
      '<input type="radio" name="h" checked><input type="radio" name="h" checked>';
    expect([...container.children].map((input) => (input as HTMLInputElement).checked)).toEqual([
      true,
      true
    ]);
  });

  it("unchecks the group when a checked radio joins inside an element that took its init in the append", () => {
    for (const observed of [false, true]) {
      const window = new Window("<form id='f'><input type='radio' name='g' checked id='a'></form>");
      const { document } = window;
      const observer = new window.MutationObserver(() => {});
      if (observed) {
        observer.observe(document.body, { childList: true, subtree: true });
      }
      // As React builds it: the row's children first, then its own attributes.
      const row = document.createElement("div");
      const input = document.createElement("input") as HTMLInputElement;
      input.setAttribute("type", "radio");
      input.setAttribute("name", "g");
      input.setAttribute("checked", "");
      row.appendChild(input);
      row.setAttribute("class", "row");
      document.getElementById("f")!.appendChild(row);

      expect([(document.getElementById("a") as HTMLInputElement).checked, input.checked]).toEqual([
        false,
        true
      ]);
      observer.disconnect();
    }
  });

  it("selects only radios through RadioNodeList.value", () => {
    const { document } = new Window();
    const form = document.createElement("form");
    form.innerHTML =
      '<textarea name="choice">a</textarea><input type="radio" name="choice" value="a">';
    const choices = form.elements!.namedItem("choice") as RadioNodeList<HTMLInputElement>;
    const textarea = form.querySelector("textarea")!;
    const radio = form.querySelector("input") as HTMLInputElement;
    expect(choices.value).toBe("");
    choices.value = "a";
    expect(radio.checked).toBe(true);
    expect(Object.hasOwn(textarea, "checked")).toBe(false);
    expect(choices.value).toBe("a");
  });

  it("reflects IDL attributes without the overridable attribute methods", () => {
    const window = new Window();
    const { document } = window;
    // As node-canvas stand-ins do, remove the methods from the instance.
    const canvas = document.createElement("canvas") as unknown as HTMLCanvasElement;
    Object.defineProperty(canvas, "setAttribute", { value: undefined });
    Object.defineProperty(canvas, "getAttribute", { value: undefined });
    canvas.width = 40;
    canvas.height = 20;
    expect([canvas.width, canvas.height]).toEqual([40, 20]);

    // A spy on setAttribute does not see reflected writes, as in browsers.
    const input = document.createElement("input") as unknown as HTMLInputElement;
    const calls: string[] = [];
    const setAttribute = input.setAttribute.bind(input);
    input.setAttribute = (name: string, value: string) => {
      calls.push(name);
      setAttribute(name, value);
    };
    input.id = "field";
    input.disabled = true;
    input.placeholder = "Name";
    expect(calls).toEqual([]);
    expect(input.outerHTML).toBe('<input id="field" disabled="" placeholder="Name">');
  });

  it("computes initial values for properties nothing sets", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = '<section style="color: rgb(10, 20, 30)"><div></div></section>';
    const element = document.querySelector("div") as Element;
    const style = window.getComputedStyle(element);
    // Expected values were read from Chromium's getComputedStyle.
    const cases: Array<[string, string]> = [
      ["visibility", "visible"],
      ["opacity", "1"],
      ["position", "static"],
      ["display", "block"],
      ["pointer-events", "auto"],
      ["z-index", "auto"],
      ["transform", "none"],
      ["box-sizing", "content-box"],
      ["overflow-x", "visible"],
      ["margin-top", "0px"],
      ["border-top-width", "0px"],
      ["outline-width", "3px"],
      ["min-width", "0px"],
      ["flex-grow", "0"],
      ["font-weight", "400"],
      ["background-color", "rgba(0, 0, 0, 0)"],
      ["border-top-color", "rgb(10, 20, 30)"],
      ["caret-color", "rgb(10, 20, 30)"]
    ];
    for (const [property, expected] of cases) {
      expect([property, style.getPropertyValue(property)]).toEqual([property, expected]);
    }
    expect(style.getPropertyValue("--unset")).toBe("");
    // Elements outside a document have no computed style.
    expect(window.getComputedStyle(document.createElement("div")).opacity).toBe("");
  });

  it("inherits every property the CSS specs define as inherited", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      '<div style="cursor: pointer; font-family: Arial; text-align: center; white-space: nowrap; ' +
      'pointer-events: none; list-style-type: square; user-select: none; margin-top: 4px">' +
      "<span></span></div>";
    const style = window.getComputedStyle(document.querySelector("span") as Element);
    expect(style.getPropertyValue("cursor")).toBe("pointer");
    expect(style.getPropertyValue("font-family")).toBe("Arial");
    expect(style.getPropertyValue("text-align")).toBe("center");
    expect(style.getPropertyValue("pointer-events")).toBe("none");
    expect(style.getPropertyValue("list-style-type")).toBe("square");
    // Chromium inherits user-select, against its spec.
    expect(style.getPropertyValue("user-select")).toBe("none");
    expect(style.getPropertyValue("margin-top")).not.toBe("4px");
  });

  it("serializes lengths, numbers, and colors in inline styles as Chromium does", () => {
    const window = new Window();
    const element = window.document.createElement("div");
    // Expected values were read from Chromium's element.style.
    const cases: Array<[string, string, string]> = [
      ["gap", "0", "0px"],
      ["border-top-left-radius", "0", "0px"],
      ["letter-spacing", "0", "0px"],
      ["max-width", "0", "0px"],
      ["line-height", "0", "0"],
      ["opacity", "0.50", "0.5"],
      ["font-weight", "700.0", "700"],
      ["z-index", "02", "2"],
      ["border-color", "#f00", "rgb(255, 0, 0)"],
      ["caret-color", "#00f", "rgb(0, 0, 255)"],
      ["border-block-color", "#0f0", "rgb(0, 255, 0)"]
    ];
    for (const [property, value, expected] of cases) {
      element.style.setProperty(property, value);
      expect([property, element.style.getPropertyValue(property)]).toEqual([property, expected]);
    }
  });

  it("keeps the generated CSS property tables in sync with @webref/css", () => {
    const script = fileURLToPath(
      new URL("../../../scripts/generate-css-properties.mjs", import.meta.url)
    );
    expect(() =>
      execFileSync(process.execPath, [script, "--check"], { stdio: "pipe" })
    ).not.toThrow();
  });

  it("serializes computed colors as rgb() the way Chromium does", () => {
    const window = new Window();
    const { document } = window;
    // Expected values were read from Chromium's getComputedStyle.
    const cases: Array<[string, string]> = [
      ["blue", "rgb(0, 0, 255)"],
      ["Blue", "rgb(0, 0, 255)"],
      ["rebeccapurple", "rgb(102, 51, 153)"],
      ["#f00", "rgb(255, 0, 0)"],
      ["#ABC", "rgb(170, 187, 204)"],
      ["#ff000080", "rgba(255, 0, 0, 0.5)"],
      ["#1234", "rgba(17, 34, 51, 0.267)"],
      ["rgb(1,2,3)", "rgb(1, 2, 3)"],
      ["rgb(1 2 3 / 50%)", "rgba(1, 2, 3, 0.5)"],
      ["rgba(1,2,3,0.5)", "rgba(1, 2, 3, 0.5)"],
      ["rgba(1,2,3,1)", "rgb(1, 2, 3)"],
      ["rgb(300, -5, 1.5)", "rgb(255, 0, 2)"],
      ["hsl(120, 100%, 50%)", "rgb(0, 255, 0)"],
      ["hsla(120,100%,50%,.3)", "rgba(0, 255, 0, 0.3)"],
      ["hsl(0 0% 50%)", "rgb(128, 128, 128)"],
      ["transparent", "rgba(0, 0, 0, 0)"],
      ["currentcolor", "rgb(10, 20, 30)"],
      ["currentColor", "rgb(10, 20, 30)"],
      ["var(--c)", "rgb(0, 128, 0)"]
    ];
    const style = document.createElement("style");
    style.textContent = cases
      .map(
        ([value], index) =>
          `.c${index} { --c: green; color: rgb(10, 20, 30); background-color: ${value}; ` +
          `border-top-color: ${value}; outline-color: ${value}; fill: ${value}; }`
      )
      .join("\n");
    document.head.appendChild(style);
    cases.forEach(([value, expected], index) => {
      const element = document.createElement("div");
      element.className = `c${index}`;
      document.body.appendChild(element);
      const computed = window.getComputedStyle(element);
      for (const property of ["background-color", "border-top-color", "outline-color", "fill"]) {
        expect([value, property, computed.getPropertyValue(property)]).toEqual([
          value,
          property,
          expected
        ]);
      }
    });

    // `color: currentcolor` takes the parent's color.
    const parent = document.createElement("div");
    parent.style.color = "navy";
    const child = document.createElement("span");
    child.style.color = "currentcolor";
    parent.appendChild(child);
    document.body.appendChild(parent);
    expect(window.getComputedStyle(child).color).toBe("rgb(0, 0, 128)");

    // Inline styles keep colors as written; shorthands resolve their color.
    const box = document.createElement("div");
    box.style.color = "blue";
    box.style.border = "1px solid red";
    document.body.appendChild(box);
    expect(box.style.color).toBe("blue");
    expect(window.getComputedStyle(box).color).toBe("rgb(0, 0, 255)");
    expect(window.getComputedStyle(box).border).toBe("1px solid rgb(255, 0, 0)");
  });

  it("invalidates cached computed styles after DOM and stylesheet mutations", () => {
    const window = new Window();
    const element = window.document.createElement("button");
    element.className = "primary";
    window.document.body.appendChild(element);
    const sheet = new window.CSSStyleSheet();
    window.document.adoptedStyleSheets = [sheet];

    sheet.replaceSync(".primary { color: red; }");
    const style = window.getComputedStyle(element);
    expect(style.color).toBe("rgb(255, 0, 0)");

    sheet.replaceSync(".primary { color: blue; }");
    expect(style.color).toBe("rgb(0, 0, 255)");

    element.setAttribute("hidden", "");
    expect(style.display).toBe("none");
  });

  it("keeps the legacy word-break: break-word, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const element = document.createElement("div");
    element.setAttribute("style", "word-break: break-word;");
    document.body.append(element);
    // wordBreak has no typed accessor; it comes from the generated property list.
    expect((element.style as unknown as Record<string, string>).wordBreak).toBe("break-word");
    element.style.whiteSpace = "pre-wrap";
    expect(element.getAttribute("style")).toBe("word-break: break-word; white-space: pre-wrap;");
    expect((window.getComputedStyle(element) as unknown as Record<string, string>).wordBreak).toBe(
      "break-word"
    );
    expect(window.CSS.supports("word-break", "break-word")).toBe(true);
  });

  it("resolves declared shorthands into the longhands they set, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const computed = (css: string, ...properties: string[]) => {
      const sheet = document.createElement("style");
      sheet.textContent = `#t { ${css} }`;
      document.head.append(sheet);
      const parent = document.createElement("div");
      parent.style.cssText = "margin-top: 6px; color: red";
      const target = document.createElement("div");
      target.id = "t";
      parent.append(target);
      document.body.append(parent);
      const style = window.getComputedStyle(target);
      const values = properties.map((property) => style.getPropertyValue(property));
      sheet.remove();
      parent.remove();
      return values;
    };
    const sides = ["top", "right", "bottom", "left"];

    expect(computed("margin: 3px", ...sides.map((side) => `margin-${side}`))).toEqual([
      "3px",
      "3px",
      "3px",
      "3px"
    ]);
    expect(computed("padding: 1px 2px 3px", ...sides.map((side) => `padding-${side}`))).toEqual([
      "1px",
      "2px",
      "3px",
      "2px"
    ]);
    // A longhand declared after the shorthand wins, and one before it loses.
    expect(computed("margin: 1px 2px 3px 4px; margin-left: 9px", "margin-left")).toEqual(["9px"]);
    expect(computed("margin-left: 9px; margin: 1px", "margin-left")).toEqual(["1px"]);
    expect(computed("margin: 3px !important; margin-top: 1px", "margin-top")).toEqual(["3px"]);
    expect(computed("inset: 5px auto", ...sides)).toEqual(["5px", "auto", "5px", "auto"]);
    expect(
      computed(
        "border: 2px solid red",
        "border-top-width",
        "border-left-style",
        "border-bottom-color"
      )
    ).toEqual(["2px", "solid", "rgb(255, 0, 0)"]);
    // A side without a border style has no width.
    expect(computed("border: 2px", "border-top-width", "border-top-style")).toEqual([
      "0px",
      "none"
    ]);
    expect(computed("border-radius: 4px / 8px", "border-top-left-radius")).toEqual(["4px 8px"]);
    expect(computed("gap: 7px 8px", "row-gap", "column-gap")).toEqual(["7px", "8px"]);
    expect(computed("flex: 1", "flex-grow", "flex-shrink", "flex-basis")).toEqual(["1", "1", "0%"]);
    expect(computed("flex: none", "flex-grow", "flex-shrink", "flex-basis")).toEqual([
      "0",
      "0",
      "auto"
    ]);
    expect(computed("flex: 2 30px", "flex-grow", "flex-shrink", "flex-basis")).toEqual([
      "2",
      "1",
      "30px"
    ]);
    expect(computed("flex-flow: wrap", "flex-direction", "flex-wrap")).toEqual(["row", "wrap"]);
    expect(computed("overflow: hidden auto", "overflow-x", "overflow-y")).toEqual([
      "hidden",
      "auto"
    ]);
    expect(
      computed("background-position: right top", "background-position-x", "background-position-y")
    ).toEqual(["100%", "0%"]);
    expect(computed("place-content: center", "align-content", "justify-content")).toEqual([
      "center",
      "center"
    ]);
    expect(computed("--m: 4px; margin: var(--m)", "margin-top")).toEqual(["4px"]);
    // CSS-wide keywords, on shorthands and longhands.
    expect(computed("margin: inherit", "margin-top")).toEqual(["6px"]);
    expect(computed("color: inherit; display: initial", "color", "display")).toEqual([
      "rgb(255, 0, 0)",
      "inline"
    ]);
  });

  it("keeps computed styles across attribute changes that no selector reads", () => {
    const window = new Window();
    const document = window.document;
    const sheet = document.createElement("style");
    sheet.textContent = [
      ".box { width: 10px; }",
      "[data-state='open'] { width: 30px; }",
      "[data-flag] + .box { height: 7px; }",
      ".card:has([data-selected]) .box { padding-left: 3px; }",
      ".box:not([aria-hidden]) { color: blue; }",
      "[data-theme='dark'] .box { background-color: black; }",
      ".box:disabled, input:disabled { color: gray; }"
    ].join("\n");
    document.head.appendChild(sheet);
    document.body.innerHTML =
      '<div class="card"><span id="sibling"></span><div class="box" id="box"></div>' +
      '<i id="marker"></i></div><input id="field">';
    const card = document.querySelector(".card") as HTMLElement;
    const box = document.getElementById("box") as HTMLElement;
    const sibling = document.getElementById("sibling") as HTMLElement;
    const marker = document.getElementById("marker") as HTMLElement;
    const field = document.getElementById("field") as HTMLElement;
    const style = () => window.getComputedStyle(box);
    // Used pixel sizes; an element without a style (detached) or with auto reads 0.
    const px = (element: Element, property: string) =>
      Number.parseFloat(window.getComputedStyle(element).getPropertyValue(property)) || 0;
    expect(style().width).toBe("10px");
    expect(px(box, "width")).toBe(10);

    // Unread attributes leave the cached style in place.
    box.setAttribute("aria-label", "x");
    box.setAttribute("data-other", "1");
    box.setAttribute("title", "t");
    expect(px(box, "width")).toBe(10);
    // Class changes in a detached tree cannot affect the document either.
    const detached = document.createElement("div");
    detached.className = "box";
    detached.setAttribute("style", "height: 2px");
    expect(px(box, "width")).toBe(10);
    box.setAttribute("data-state", "open");
    expect(px(box, "width")).toBe(30);

    // As in Chromium, a detached element has no computed style and no box.
    expect(px(detached, "height")).toBe(0);
    detached.setAttribute("style", "height: 4px");
    expect(px(detached, "height")).toBe(0);
    detached.style.height = "6px";
    expect(px(detached, "height")).toBe(0);
    document.body.appendChild(detached);
    expect(px(detached, "width")).toBe(10);
    expect(px(detached, "height")).toBe(6);
    detached.className = "";
    expect(px(detached, "width")).toBe(0);
    detached.remove();
    detached.style.height = "8px";
    expect(px(detached, "height")).toBe(0);

    // Shadow trees count as rendered: their attribute changes still apply.
    const host = document.createElement("div");
    document.body.appendChild(host);
    const shadowRoot = host.attachShadow({ mode: "open" });
    shadowRoot.innerHTML = '<style>.wide { width: 50px; }</style><div id="inner"></div>';
    const inner = shadowRoot.getElementById("inner") as HTMLElement;
    expect(px(inner, "width")).toBe(0);
    inner.className = "wide";
    expect(px(inner, "width")).toBe(50);

    // Attributes that selectors read, on the element, a sibling, a :has()
    // subject, or an ancestor whose effect is inherited.
    box.removeAttribute("data-state");
    expect(style().width).toBe("10px");
    sibling.setAttribute("data-flag", "");
    expect(style().height).toBe("7px");
    sibling.removeAttribute("data-flag");
    expect(style().height).not.toBe("7px");
    marker.setAttribute("data-selected", "");
    expect(style().getPropertyValue("padding-left")).toBe("3px");
    expect(style().color).toBe("rgb(0, 0, 255)");
    box.setAttribute("aria-hidden", "true");
    expect(style().color).not.toBe("rgb(0, 0, 255)");
    box.removeAttribute("aria-hidden");
    card.setAttribute("data-theme", "dark");
    expect(style().backgroundColor).toBe("rgb(0, 0, 0)");
    field.setAttribute("disabled", "");
    expect(window.getComputedStyle(field).color).toBe("rgb(128, 128, 128)");

    // A rule added later that reads an attribute changed earlier applies too.
    box.setAttribute("data-late", "1");
    expect(style().getPropertyValue("margin-top")).not.toBe("4px");
    const late = document.createElement("style");
    late.textContent = "[data-late] { margin-top: 4px; }";
    document.head.appendChild(late);
    expect(style().getPropertyValue("margin-top")).toBe("4px");
    box.setAttribute("data-late", "2");
    box.removeAttribute("data-late");
    expect(style().getPropertyValue("margin-top")).not.toBe("4px");
  });

  it("gives :not(), :is(), and :has() only their arguments' specificity", () => {
    const window = new Window();
    const document = window.document;
    const sheet = document.createElement("style");
    // Each pair has equal specificity, so the later rule wins.
    sheet.textContent = [
      ".box:not([aria-hidden]) { color: blue; }",
      "[data-theme] .box { color: white; }",
      ".box:is(.wide) { width: 1px; }",
      ".card .box { width: 2px; }",
      ".card:has(.box) { height: 1px; }",
      ".page .card { height: 2px; }"
    ].join("\n");
    document.head.appendChild(sheet);
    document.body.innerHTML =
      '<div class="page" data-theme="dark"><div class="card"><div class="box wide"></div></div></div>';
    const box = document.querySelector(".box") as HTMLElement;
    const card = document.querySelector(".card") as HTMLElement;
    expect(window.getComputedStyle(box).color).toBe("rgb(255, 255, 255)");
    expect(window.getComputedStyle(box).width).toBe("2px");
    expect(window.getComputedStyle(card).height).toBe("2px");

    // Arguments count by their most specific selector, type selectors
    // included, and :where() counts nothing.
    const more = document.createElement("style");
    more.textContent = [
      ":is(span) { color: green; }",
      ":where(span) { color: red; }",
      "em:not(.x, #y) { width: 5px; }",
      "#z em { width: 6px; }",
      ":is(.a, b) i { height: 3px; }",
      ".page i { height: 4px; }"
    ].join("\n");
    document.head.appendChild(more);
    document.body.innerHTML =
      '<div class="page"><b class="a"><i></i></b><span></span><em></em></div>';
    const span = document.querySelector("span") as HTMLElement;
    const em = document.querySelector("em") as HTMLElement;
    const italic = document.querySelector("i") as HTMLElement;
    expect(window.getComputedStyle(span).color).toBe("rgb(0, 128, 0)");
    expect(window.getComputedStyle(em).width).toBe("5px");
    expect(window.getComputedStyle(italic).height).toBe("4px");
  });

  it("does not let selector counts carry into a higher specificity", () => {
    const window = new Window();
    const document = window.document;
    const depth = 11;
    document.body.innerHTML = `${"<div>".repeat(depth)}<p class="x" id="p"></p>${"</div>".repeat(depth)}`;
    const sheet = document.createElement("style");
    // 0,1,0 beats 0,0,12 and 1,0,0 beats 0,11,0.
    sheet.textContent = [
      `.x { color: green; }`,
      `${"div ".repeat(depth)}p { color: red; }`,
      `#p { width: 1px; }`,
      `${".x".repeat(11)} { width: 2px; }`
    ].join("\n");
    document.head.appendChild(sheet);
    const paragraph = document.getElementById("p") as HTMLElement;
    const style = window.getComputedStyle(paragraph);
    expect(style.color).toBe("rgb(0, 128, 0)");
    expect(style.width).toBe("1px");
  });

  it("applies in-place rule edits to computed styles", () => {
    const window = new Window();
    const panel = window.document.createElement("section");
    const label = window.document.createElement("p");
    panel.className = "panel";
    label.className = "label";
    panel.appendChild(label);
    window.document.body.appendChild(panel);
    const style = window.document.createElement("style") as HTMLStyleElement;
    style.textContent = ".panel { color: blue; } .label { color: green; font: 12px serif; }";
    window.document.head.appendChild(style);
    const [panelRule, labelRule] = style.sheet?.cssRules as unknown as CSSStyleRule[];

    expect(window.getComputedStyle(label).color).toBe("rgb(0, 128, 0)");
    expect(window.getComputedStyle(label).fontSize).toBe("12px");

    panelRule.style.setProperty("color", "red", "important");
    labelRule.style.setProperty("font", "20px serif");
    // Each read follows a DOM write so the cached computed style is resolved again.
    label.setAttribute("data-step", "1");
    // In Chromium the parent's !important color does not beat the label's own color:
    // importance orders declarations for one element, and inheritance only fills in
    // what the element does not declare.
    expect(window.getComputedStyle(label).color).toBe("rgb(0, 128, 0)");
    expect(window.getComputedStyle(label).fontSize).toBe("20px");

    panelRule.style.setProperty("color", "red");
    label.setAttribute("data-step", "2");
    expect(window.getComputedStyle(label).color).toBe("rgb(0, 128, 0)");

    labelRule.selectorText = ".missing";
    label.setAttribute("data-step", "3");
    expect(window.getComputedStyle(label).color).toBe("rgb(255, 0, 0)");
    expect(window.getComputedStyle(label).fontSize).toBe("16px");
  });

  it("matches class selectors against any whitespace-separated class token", () => {
    const window = new Window();
    const element = window.document.createElement("div");
    element.setAttribute("class", " first\tsecond\nthird\fsecond ");
    window.document.body.appendChild(element);
    const style = window.document.createElement("style");
    style.textContent = `
      .second.third { color: green; }
      .second.fourth { background-color: red; }
      div#main.first { width: 10px; }
    `;
    window.document.head.appendChild(style);

    expect(window.getComputedStyle(element).color).toBe("rgb(0, 128, 0)");
    expect(window.getComputedStyle(element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(window.getComputedStyle(element).width).toBe("auto");
    element.id = "main";
    expect(window.getComputedStyle(element).width).toBe("10px");
    element.classList.remove("third");
    expect(window.getComputedStyle(element).color).toBe("rgb(0, 0, 0)");
  });

  it("serializes the outline shorthand as Chromium does", () => {
    // Expected values recorded from Chromium.
    const cases: Array<[(style: CSSStyleDeclaration) => void, string, string[]]> = [
      [(style) => (style.outline = "none"), "outline: none;", ["none", "initial", "initial"]],
      [(style) => (style.outline = "0"), "outline: 0px;", ["initial", "0px", "initial"]],
      [
        (style) => (style.outline = "1px solid red"),
        "outline: red solid 1px;",
        ["solid", "1px", "red"]
      ],
      [
        (style) => (style.outline = "2px dotted"),
        "outline: dotted 2px;",
        ["dotted", "2px", "initial"]
      ],
      [(style) => (style.outline = "none 0"), "outline: none 0px;", ["none", "0px", "initial"]],
      [
        (style) => style.setProperty("outline", "none", "important"),
        "outline: none !important;",
        ["none", "initial", "initial"]
      ],
      [(style) => (style.outlineColor = "red"), "outline-color: red;", ["", "", "red"]],
      [
        (style) => {
          style.outlineStyle = "solid";
          style.outlineWidth = "2px";
          style.outlineColor = "red";
        },
        "outline: red solid 2px;",
        ["solid", "2px", "red"]
      ],
      [
        (style) => {
          style.outline = "none";
          style.outlineWidth = "3px";
        },
        "outline: none 3px;",
        ["none", "3px", "initial"]
      ],
      [
        (style) => {
          style.outline = "none";
          style.removeProperty("outline-style");
        },
        "outline-color: initial; outline-width: initial;",
        ["", "initial", "initial"]
      ],
      [
        (style) => {
          style.outline = "none";
          style.removeProperty("outline");
        },
        "",
        ["", "", ""]
      ]
    ];
    const window = new Window();
    for (const [apply, cssText, [outlineStyle, outlineWidth, outlineColor]] of cases) {
      const style = window.document.createElement("div").style;
      apply(style);
      expect(style.cssText).toBe(cssText);
      expect([style.outlineStyle, style.outlineWidth, style.outlineColor]).toEqual([
        outlineStyle,
        outlineWidth,
        outlineColor
      ]);
    }
    const element = window.document.createElement("div");
    element.setAttribute("style", "color: red; outline: none; top: 0");
    expect(element.style.cssText).toBe("color: red; outline: none; top: 0px;");
    expect(element.style.length).toBe(5);
    expect(element.style.getPropertyPriority("outline-style")).toBe("");
  });

  it("keeps declaration indexes in sync with property updates", () => {
    const element = new Window().document.createElement("div");
    element.setAttribute("style", "color: red; padding: 1px;");
    const style = element.style as CSSStyleDeclaration & Record<number, string | undefined>;
    const names = () => Array.from({ length: style.length }, (_, index) => style[index]);
    const padding = ["padding-top", "padding-right", "padding-bottom", "padding-left"];

    expect(names()).toEqual(["color", ...padding]);
    style.setProperty("color", "blue");
    expect(names()).toEqual(["color", ...padding]);
    style.setProperty("opacity", "0");
    expect(names()).toEqual(["color", ...padding, "opacity"]);
    expect(style.item(5)).toBe("opacity");
    style.removeProperty("color");
    expect(names()).toEqual([...padding, "opacity"]);
    style.setProperty("opacity", "");
    expect(names()).toEqual(padding);
    style.outline = "none";
    expect(names()).toEqual([...padding, "outline-color", "outline-style", "outline-width"]);
    style.setProperty("outline-color", "red");
    expect(names()).toEqual([...padding, "outline-color", "outline-style", "outline-width"]);
    expect(style.cssText).toContain("outline: red none;");
    style.cssText = "display: block";
    expect(names()).toEqual(["display"]);
    expect(style[1]).toBeUndefined();
    expect("0" in style).toBe(true);
    expect("1" in style).toBe(false);
  });

  it("keeps supported stylesheet at-rules while ignoring invalid rules", () => {
    const window = new Window();
    const sheet = new window.CSSStyleSheet();

    expect(() =>
      sheet.replaceSync(`
        .card { color: red; }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        [data-vaul-handle-hitarea]: { width: 100%; }
        @media screen { .card { display: block; } @keyframes slide { to { opacity: 1; } } }
      `)
    ).not.toThrow();

    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual(
      // Chromium writes keyframe selectors as percentages, and a space after a
      // @keyframes rule's brace.
      [
        ".card { color: red; }",
        "@keyframes fadeIn { \n  0% { opacity: 0; }\n  100% { opacity: 1; }\n}",
        "@media screen {\n  .card { display: block; }\n  @keyframes slide { \n  100% { opacity: 1; }\n}\n}"
      ]
    );
    // Chromium inserts at the start when insertRule has no index.
    const index = sheet.insertRule("@supports (display: grid) { .grid { display: grid; } }");
    expect(index).toBe(0);
    expect(sheet.cssRules[index]).toBeInstanceOf(window.CSSSupportsRule);
  });

  it("runs CSS transitions and animations on the timeline", () => {
    // Expected values recorded from Chromium.
    vi.useFakeTimers();
    try {
      const window = new Window({ width: 800, height: 600 });
      const { document } = window;
      document.head.innerHTML =
        "<style>#a { transition: width 200ms linear, transform 200ms linear } " +
        "@keyframes grow { to { height: 100px } } .anim { animation: grow 100ms linear 2 }</style>";
      document.body.innerHTML = '<div id="a" style="width: 100px; height: 0px"></div>';
      const element = document.getElementById("a") as HTMLElement;
      const events: string[] = [];
      for (const type of [
        "transitionrun",
        "transitionstart",
        "transitionend",
        "animationstart",
        "animationiteration",
        "animationend"
      ]) {
        element.addEventListener(type, (event) => {
          const { propertyName, animationName, elapsedTime } = event as Event & {
            propertyName?: string;
            animationName?: string;
            elapsedTime: number;
          };
          events.push(`${type} ${propertyName ?? animationName} ${elapsedTime}`);
        });
      }
      const style = window.getComputedStyle(element);
      expect(style.width).toBe("100px");

      element.style.width = "200px";
      element.style.transform = "translateY(-50px)";
      element.className = "anim";
      // In the task that changed it, the style starts the transition from its old value.
      expect(style.width).toBe("100px");
      expect(style.transform).toBe("matrix(1, 0, 0, 1, 0, 0)");

      vi.advanceTimersByTime(50);
      expect(style.width).toBe("125px");
      expect(style.transform).toBe("matrix(1, 0, 0, 1, 0, -12.5)");
      expect(style.height).toBe("50px");
      // Chromium orders the events of different properties by its own rules; compare
      // each frame's events as a set.
      expect([...events].sort()).toEqual([
        "animationstart grow 0",
        "transitionrun transform 0",
        "transitionrun width 0",
        "transitionstart transform 0",
        "transitionstart width 0"
      ]);

      vi.advanceTimersByTime(250);
      expect(style.width).toBe("200px");
      expect(style.transform).toBe("matrix(1, 0, 0, 1, 0, -50)");
      expect(style.height).toBe("0px");
      expect(events.slice(5).sort()).toEqual([
        "animationend grow 0.2",
        "animationiteration grow 0.1",
        "transitionend transform 0.2",
        "transitionend width 0.2"
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists CSS transitions and animations as CSSTransition and CSSAnimation", async () => {
    // Expected values recorded from Chromium 158.
    vi.useFakeTimers();
    try {
      const window = new Window({ width: 800, height: 600 });
      const { document } = window;
      document.head.innerHTML =
        "<style>.t { opacity: 0; transition: opacity 100ms ease-in 50ms } .t.on { opacity: 1 } " +
        "@keyframes fade { to { opacity: 1 } } " +
        ".a { animation: fade 100ms ease-out 2 alternate both, fade2 1s infinite paused } " +
        ".p::before { content: 'x'; opacity: 0; transition: opacity 100ms } " +
        ".p.on::before { opacity: 1 }</style>";
      document.body.innerHTML =
        '<div id="t" class="t"></div><div id="a"></div><div id="p" class="p"></div>';
      const element = document.getElementById("t") as HTMLElement;
      const style = window.getComputedStyle(element);
      expect(style.opacity).toBe("0");
      const events: string[] = [];
      for (const type of [
        "transitionrun",
        "transitionstart",
        "transitionend",
        "transitioncancel"
      ]) {
        element.addEventListener(type, (event) =>
          events.push(`${type} ${(event as Event & { elapsedTime: number }).elapsedTime}`)
        );
      }

      // getAnimations() sees the style change without a style read; the play is
      // pending until the next frame.
      element.classList.add("on");
      const [transition] = element.getAnimations() as unknown as CSSTransition[];
      expect(transition).toBeInstanceOf(window.CSSTransition);
      expect(transition).toBeInstanceOf(window.Animation);
      expect(Object.prototype.toString.call(transition)).toBe("[object CSSTransition]");
      expect(transition.transitionProperty).toBe("opacity");
      expect([transition.playState, transition.pending, transition.startTime]).toEqual([
        "running",
        true,
        null
      ]);
      expect(transition.effect?.getTiming()).toMatchObject({
        delay: 50,
        duration: 100,
        iterations: 1,
        fill: "backwards",
        easing: "ease-in"
      });
      expect(element.getAnimations()[0]).toBe(transition);
      expect(document.getAnimations()).toEqual([transition]);

      const order: string[] = [];
      void transition.finished.then(() => order.push("finished"));
      element.addEventListener("transitionend", () => order.push("transitionend"));
      vi.advanceTimersByTime(20);
      expect(transition.pending).toBe(false);
      expect(transition.startTime).not.toBe(null);
      await vi.advanceTimersByTimeAsync(200);
      expect(style.opacity).toBe("1");
      // Chromium resolves `finished` before it fires the event, which native-dom
      // matches on real timers; under fake ones the frame fires it first.
      expect(order.sort()).toEqual(["finished", "transitionend"]);
      expect([transition.playState, transition.currentTime]).toEqual(["finished", 150]);
      // A finished transition fills backwards only, so it is no longer listed.
      expect(element.getAnimations()).toEqual([]);

      // finish() applies the end value now and fires transitionend with the next frame.
      events.length = 0;
      element.classList.remove("on");
      const [back] = element.getAnimations();
      vi.advanceTimersByTime(70);
      back.finish();
      expect(style.opacity).toBe("0");
      expect(back.playState).toBe("finished");
      vi.advanceTimersByTime(20);
      expect(events).toEqual(["transitionrun 0", "transitionstart 0", "transitionend 0.1"]);

      // cancel() also applies the end value, without starting another transition, and
      // rejects `finished`; a style change cancels as well.
      events.length = 0;
      element.classList.add("on");
      const [canceled] = element.getAnimations();
      const settled = canceled.finished.then(
        () => "resolved",
        (error: Error) => error.name
      );
      vi.advanceTimersByTime(70);
      canceled.cancel();
      expect([canceled.playState, style.opacity]).toEqual(["idle", "1"]);
      expect(element.getAnimations()).toEqual([]);
      expect(await settled).toBe("AbortError");
      vi.advanceTimersByTime(20);
      expect(events.map((event) => event.split(" ")[0])).toEqual([
        "transitionrun",
        "transitionstart",
        "transitioncancel"
      ]);

      element.classList.remove("on");
      const [restyled] = element.getAnimations();
      const restyledSettled = restyled.finished.catch((error: Error) => error.name);
      element.style.setProperty("transition", "none");
      expect(element.getAnimations()).toEqual([]);
      expect(restyled.playState).toBe("idle");
      expect(await restyledSettled).toBe("AbortError");

      // CSS animations: the effect's easing is linear (the timing function applies
      // per keyframe), and animation-play-state pauses them.
      const animated = document.getElementById("a") as HTMLElement;
      animated.className = "a";
      const animations = animated.getAnimations() as unknown as CSSAnimation[];
      expect(animations.map((animation) => animation.animationName)).toEqual(["fade"]);
      expect(animations[0]).toBeInstanceOf(window.CSSAnimation);
      expect(animations[0].effect?.getTiming()).toMatchObject({
        duration: 100,
        iterations: 2,
        direction: "alternate",
        fill: "both",
        easing: "linear"
      });
      animated.style.animation = "fade 1s infinite paused";
      const [paused] = animated.getAnimations();
      expect(paused.playState).toBe("paused");
      expect(paused.effect?.getTiming().iterations).toBe(Infinity);
      expect(() => paused.finish()).toThrow();

      // A pseudo-element's transitions are its element's only with `subtree`.
      const host = document.getElementById("p") as HTMLElement;
      expect(window.getComputedStyle(host, "::before").opacity).toBe("0");
      host.classList.add("on");
      expect(host.getAnimations()).toEqual([]);
      const [pseudo] = host.getAnimations({ subtree: true });
      expect((pseudo.effect as unknown as { pseudoElement: string }).pseudoElement).toBe(
        "::before"
      );
      // Transitions come before animations in composite order.
      expect(document.getAnimations().map((animation) => animation.constructor.name)).toEqual([
        "CSSTransition",
        "CSSAnimation"
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps CSS transitions running across fake timers a test installs and removes", async () => {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>.t { opacity: 0; transition: opacity 30ms linear } .t.on { opacity: 1 }</style>";
    document.body.innerHTML = '<div id="a" class="t"></div><div id="b" class="t"></div>';
    const [a, b] = ["a", "b"].map((id) => document.getElementById(id) as HTMLElement);
    expect([window.getComputedStyle(a).opacity, window.getComputedStyle(b).opacity]).toEqual([
      "0",
      "0"
    ]);
    // A frame scheduled on fake timers that are removed before it runs.
    vi.useFakeTimers();
    a.classList.add("on");
    const [first] = a.getAnimations();
    vi.useRealTimers();
    // Fake timers installed again restart the clock near 0: the timeline keeps going.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      b.classList.add("on");
      const [second] = b.getAnimations();
      const ends: string[] = [];
      b.addEventListener("transitionend", () => ends.push("b"));
      await Promise.all([first.finished, second.finished]);
      await vi.waitFor(() => expect(ends).toEqual(["b"]));
      expect(window.getComputedStyle(b).opacity).toBe("1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs prefixed animation listeners for trusted events without unprefixed ones", () => {
    // As in Chromium (WPT dom/events/webkit-*-event.html).
    vi.useFakeTimers();
    try {
      const window = new Window({ width: 800, height: 600 });
      const { document } = window;
      document.head.innerHTML =
        "<style>@keyframes grow { to { height: 100px } } .anim { animation: grow 100ms linear }</style>";
      document.body.innerHTML =
        '<div id="parent"><div id="child" style="height: 0px"></div></div>' +
        '<div id="b" style="height: 0px"></div>';
      const parent = document.getElementById("parent") as HTMLElement;
      const child = document.getElementById("child") as HTMLElement;
      const other = document.getElementById("b") as HTMLElement;
      const events: string[] = [];
      const handlers = (element: HTMLElement) =>
        element as unknown as Record<string, ((event: Event) => void) | null>;
      handlers(parent).onanimationstart = (event) =>
        events.push(`parent ${event.type} ${event.isTrusted}`);
      handlers(child).onwebkitanimationstart = (event) => events.push(`child ${event.type}`);
      other.addEventListener("webkitAnimationStart", (event) => events.push(`b ${event.type}`));
      other.addEventListener("animationstart", () => events.push("b animationstart"), {
        capture: true
      });
      handlers(other).onwebkitanimationstart = () => events.push("b handler");
      const childStyle = window.getComputedStyle(child);
      const otherStyle = window.getComputedStyle(other);
      expect([childStyle.height, otherStyle.height]).toEqual(["0px", "0px"]);
      child.className = "anim";
      other.className = "anim";
      vi.advanceTimersByTime(50);
      // b has an unprefixed listener, so its prefixed listener and handler don't run.
      expect(events.sort()).toEqual([
        "b animationstart",
        "child webkitAnimationStart",
        "parent animationstart true"
      ]);

      // Untrusted events run the listeners of their own type only.
      events.length = 0;
      child.dispatchEvent(new window.AnimationEvent("animationstart", { bubbles: true }));
      child.dispatchEvent(new window.AnimationEvent("webkitAnimationStart"));
      expect(events).toEqual(["parent animationstart false", "child webkitAnimationStart"]);
      expect(handlers(child).onwebkitanimationstart).not.toBe(handlers(child).onanimationstart);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reflects select.size, autocapitalize and nonce as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const select = document.createElement("select") as HTMLElement & { size: number };
    expect(select.size).toBe(0);
    select.setAttribute("size", " +7x");
    expect(select.size).toBe(7);
    select.setAttribute("size", "3000000000");
    expect(select.size).toBe(0);
    select.size = -1;
    expect(select.getAttribute("size")).toBe("0");

    const div = document.createElement("div");
    expect(div.autocapitalize).toBe("");
    div.autocapitalize = "off";
    expect([div.autocapitalize, div.getAttribute("autocapitalize")]).toEqual(["none", "off"]);
    div.setAttribute("autocapitalize", "Foo");
    expect(div.autocapitalize).toBe("sentences");
    // Form controls default to their form owner's state; other elements don't.
    const form = document.createElement("form");
    form.setAttribute("autocapitalize", "words");
    const input = document.createElement("input");
    const image = document.createElement("img");
    form.append(input, image);
    expect([input.autocapitalize, image.autocapitalize]).toEqual(["words", ""]);

    // Setting the nonce property leaves the attribute; changing the attribute sets the nonce.
    div.setAttribute("nonce", "abc");
    div.nonce = "xyz";
    expect([div.nonce, div.getAttribute("nonce")]).toEqual(["xyz", "abc"]);
    div.setAttribute("nonce", "q");
    expect(div.nonce).toBe("q");
    div.removeAttribute("nonce");
    expect(div.nonce).toBe("");
    expect("nonce" in document.createElementNS("http://www.w3.org/2000/svg", "svg")).toBe(true);

    expect((document as unknown as { onreadystatechange: unknown }).onreadystatechange).toBeNull();
    expect("onreadystatechange" in div).toBe(false);
  });

  it("keeps fake timers finite under an infinite CSS animation", () => {
    vi.useFakeTimers();
    try {
      const window = new Window();
      const { document } = window;
      document.head.innerHTML =
        "<style>@keyframes spin { to { opacity: 0 } } .spin { animation: spin 100ms linear infinite }</style>";
      document.body.innerHTML = '<div class="spin"></div>';
      const style = window.getComputedStyle(document.querySelector(".spin")!);
      expect(style.opacity).toBe("1");
      // No frame keeps rescheduling itself for an animation that never ends.
      expect(() => vi.runAllTimers()).not.toThrow();
      vi.advanceTimersByTime(125);
      // Its value still follows the timeline when read.
      expect(Number(style.opacity)).toBeCloseTo(0.75, 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("edits a stylesheet's rules before its cssRules are first read", () => {
    const window = new Window();
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(".a { color: red; } .b { color: blue; }");
    expect(sheet.insertRule(".c { color: green; }", 1)).toBe(1);
    sheet.deleteRule(0);
    expect(() => sheet.insertRule(".d {}", 4)).toThrow(window.DOMException);
    expect(sheet.cssRules.map((rule) => (rule as CSSStyleRule).selectorText)).toEqual([".c", ".b"]);
    // An attribute that only an unread sheet's selector tests still restyles.
    const style = window.document.createElement("style");
    style.textContent = "[data-lazy] { color: rgb(0, 128, 0); }";
    window.document.head.append(style);
    const element = window.document.createElement("div");
    window.document.body.append(element);
    expect(window.getComputedStyle(element).color).not.toBe("rgb(0, 128, 0)");
    element.setAttribute("data-lazy", "");
    expect(window.getComputedStyle(element).color).toBe("rgb(0, 128, 0)");
  });

  it("keeps style rules whose blocks have no valid declarations", () => {
    const window = new Window();
    const sheet = new window.CSSStyleSheet();

    // StyleX marks its rule groups with empty rules and reads them back.
    expect(sheet.insertRule('[stylesheet-group="0"]{}')).toBe(0);
    expect(sheet.insertRule(".a { junk }", 1)).toBe(1);
    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual([
      '[stylesheet-group="0"] { }',
      ".a { }"
    ]);
    expect((sheet.cssRules[0] as CSSStyleRule).selectorText).toBe('[stylesheet-group="0"]');
    expect(() => sheet.insertRule("a: {}")).toThrow(
      expect.objectContaining({ name: "SyntaxError" })
    );

    const style = window.document.createElement("style") as HTMLStyleElement;
    style.textContent = ".empty {}\n.card { color: red; }";
    window.document.head.appendChild(style);
    expect(style.sheet?.cssRules.map((rule) => rule.cssText)).toEqual([
      ".empty { }",
      ".card { color: red; }"
    ]);
  });

  it("exposes form control members only on the interfaces that have them", () => {
    const window = new Window(
      '<label for="c">C</label><input id="c" type="checkbox">' +
        "<select><option>a</option><option selected>b</option></select><div checked></div>"
    );
    const { document } = window;
    window.customElements.define("x-plain", class extends window.HTMLElement {});
    const controlOnly = [
      "checkValidity",
      "checked",
      "form",
      "indeterminate",
      "labels",
      "name",
      "select",
      "selectionStart",
      "type",
      "validity",
      "value"
    ];

    for (const tagName of ["span", "div", "x-plain", "label", "dialog"]) {
      const element = document.createElement(tagName);
      expect(controlOnly.filter((name) => name in element)).toEqual(
        tagName === "label" ? ["form"] : []
      );
    }

    const label = document.querySelector("label") as HTMLElement;
    expect(label.control).toBe(document.getElementById("c"));
    expect(label.htmlFor).toBe("c");
    expect(document.createElement("textarea").type).toBe("textarea");
    expect(document.createElement("button").willValidate).toBe(true);
    expect(document.createElement("fieldset").validity).toBeInstanceOf(window.ValidityState);
    for (const [tagName, name] of [
      ["a", "name"],
      ["details", "name"],
      ["embed", "name"],
      ["img", "name"],
      ["meta", "name"],
      ["li", "type"],
      ["ul", "type"],
      ["param", "value"],
      ["select", "autocomplete"],
      ["script", "htmlFor"],
      ["body", "text"]
    ] as const) {
      const element = document.createElement(tagName) as unknown as Record<string, string>;
      const attribute = name === "htmlFor" ? "for" : name.toLowerCase();
      element[name] = "x";
      expect((element as unknown as Element).getAttribute(attribute)).toBe("x");
      expect(element[name]).toBe("x");
    }

    expect([...document.querySelectorAll(":checked")].map((element) => element.localName)).toEqual([
      "option"
    ]);
  });

  // Layout off: all geometry is zero, as in jsdom (docs/design/defaults.md). Chromium gives
  // the first box [8, 8, 120, 40] (body margin, padding); that needs layout: true.
  it("keeps element geometry zero without layout", () => {
    const window = new Window();
    const { document } = window;
    const style = document.createElement("style");
    style.textContent =
      ".sized { position: absolute; left: 9px; top: 13px; width: 144px; height: 55px; }";
    document.head.appendChild(style);
    document.body.innerHTML = `
      <div id="static" style="width:100px;height:20px;left:5px;top:7px;padding:10px">x</div>
      <div id="absolute" style="position:absolute;width:100px;height:20px;left:5px;top:7px;padding:10px;border:2px solid">x</div>
      <div id="sheet" class="sized" style="overflow:auto">x</div>`;

    for (const id of ["static", "absolute", "sheet"]) {
      const element = document.getElementById(id)! as HTMLElement;
      expect(element.getBoundingClientRect().toJSON()).toEqual({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0
      });
      const rects = element.getClientRects();
      expect(rects).toBeInstanceOf(window.DOMRectList);
      expect(rects).toHaveLength(1);
      expect(rects.item(0)!.toJSON()).toEqual(element.getBoundingClientRect().toJSON());
      expect([
        element.offsetWidth,
        element.offsetHeight,
        element.offsetLeft,
        element.offsetTop,
        element.clientWidth,
        element.clientHeight,
        element.clientLeft,
        element.clientTop,
        element.scrollWidth,
        element.scrollHeight
      ]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    }
    // The root element's client area is still the viewport.
    expect(document.documentElement.clientWidth).toBe(window.innerWidth);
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

  it("keeps a node's own listeners and those its proxy adds later", () => {
    const window = new Window();
    const element = window.document.createElement("button");
    const proxy = new Proxy(element, {});
    const calls: string[] = [];

    element.addEventListener("click", () => calls.push("own"));
    proxy.addEventListener("click", () => calls.push("proxied"));
    element.dispatchEvent(new window.Event("click"));
    proxy.addEventListener("click", () => calls.push("proxied again"));
    element.dispatchEvent(new window.Event("click"));

    expect(calls).toEqual(["own", "proxied", "own", "proxied", "proxied again"]);
  });

  it("identifies wrappers as DOM host objects", () => {
    const window = new Window();

    expect(Object.prototype.toString.call(window.document.body)).toBe("[object HTMLBodyElement]");
    expect(Object.prototype.toString.call(window.document)).toBe("[object Document]");
    expect(Object.prototype.toString.call(window)).toBe("[object Window]");
  });

  it("exposes body-specific event handler attributes on the body prototype", () => {
    const window = new Window();
    const body = window.document.body as HTMLBodyElement;
    const bodyPrototypeNames = Object.getOwnPropertyNames(window.HTMLBodyElement.prototype);
    const calls: string[] = [];

    for (const name of [
      "onafterprint",
      "onbeforeprint",
      "onbeforeunload",
      "ongamepadconnected",
      "ongamepaddisconnected",
      "onhashchange",
      "onlanguagechange",
      "onmessage",
      "onmessageerror",
      "onoffline",
      "ononline",
      "onpagehide",
      "onpageshow",
      "onpopstate",
      "onrejectionhandled",
      "onstorage",
      "onunhandledrejection",
      "onunload"
    ]) {
      expect(bodyPrototypeNames).toContain(name);
    }

    body.onhashchange = (event) => calls.push(event.type);
    body.setAttribute("ononline", "this.dataset.onlineEvent = event.type");
    body.dispatchEvent(new window.Event("hashchange"));
    body.dispatchEvent(new window.Event("online"));

    expect(calls).toEqual(["hashchange"]);
    expect(body.dataset.onlineEvent).toBe("online");
  });

  it("exposes element-specific event handler attributes on dedicated prototypes", () => {
    const window = new Window();
    const iframe = window.document.createElement("iframe") as HTMLIFrameElement;
    const link = window.document.createElement("link") as HTMLLinkElement;
    const script = window.document.createElement("script") as HTMLScriptElement;
    const slot = window.document.createElement("slot") as HTMLSlotElement;
    const track = window.document.createElement("track") as HTMLTrackElement;
    const calls: string[] = [];

    expect(Object.getOwnPropertyNames(window.HTMLIFrameElement.prototype)).toEqual(
      expect.arrayContaining(["onerror", "onload", "referrerPolicy", "tabIndex"])
    );
    expect(Object.getOwnPropertyNames(window.HTMLLinkElement.prototype)).toEqual(
      expect.arrayContaining(["onerror", "onload"])
    );
    expect(Object.getOwnPropertyNames(window.HTMLScriptElement.prototype)).toEqual(
      expect.arrayContaining(["onerror", "onload"])
    );
    expect(Object.getOwnPropertyNames(window.HTMLSlotElement.prototype)).toContain("onslotchange");
    expect(Object.getOwnPropertyNames(window.HTMLTrackElement.prototype)).toContain("oncuechange");

    iframe.onload = (event) => calls.push(`iframe:${event.type}`);
    iframe.referrerPolicy = "no-referrer";
    iframe.tabIndex = 3;
    link.onerror = (event) => calls.push(`link:${event.type}`);
    script.onload = (event) => calls.push(`script:${event.type}`);
    slot.onslotchange = (event) => calls.push(`slot:${event.type}`);
    track.oncuechange = (event) => calls.push(`track:${event.type}`);

    iframe.dispatchEvent(new window.Event("load"));
    link.dispatchEvent(new window.Event("error"));
    script.dispatchEvent(new window.Event("load"));
    slot.dispatchEvent(new window.Event("slotchange"));
    track.dispatchEvent(new window.Event("cuechange"));

    expect(calls).toEqual([
      "iframe:load",
      "link:error",
      "script:load",
      "slot:slotchange",
      "track:cuechange"
    ]);
    expect(iframe.referrerPolicy).toBe("no-referrer");
    expect(iframe.tabIndex).toBe(3);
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
    expect(
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
    ).toBeTypeOf("function");
    expect(
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set
    ).toBeTypeOf("function");

    expect(agree.checked).toBe(true);
    agree.type = "checkbox";
    expect(agree.value).toBe("on");
    agree.value = "custom";
    expect(agree.value).toBe("custom");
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

  it("supports event handler attributes and common form control reflection", () => {
    const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
    const form = window.document.createElement("form") as HTMLFormElement;
    const input = window.document.createElement("input") as HTMLInputElement;

    form.target = "_blank";
    form.encoding = "multipart/form-data";
    form.enctype = "multipart/form-data";
    form.acceptCharset = "utf-8";
    form.autocomplete = "off";
    form.method = "post";
    form.noValidate = true;
    form.action = "/submit";

    expect(form.target).toBe("_blank");
    expect(form.encoding).toBe("multipart/form-data");
    expect(form.enctype).toBe("multipart/form-data");
    expect(form.acceptCharset).toBe("utf-8");
    expect(form.autocomplete).toBe("off");
    expect(form.method).toBe("post");
    expect(form.noValidate).toBe(true);
    expect(form.getAttribute("novalidate")).toBe("");
    expect(form.action).toBe("");

    window[HAPPY_DOM_API].setURL("https://example.test/base/");
    expect(form.action).toBe("https://example.test/submit");

    const inputHandlers = input as unknown as {
      onchange: ((event: Event) => unknown) | null;
      oninput: ((event: Event) => unknown) | null;
    };

    input.setAttribute("oninput", "window.seenInput = event.type");
    expect(inputHandlers.oninput).toBeTypeOf("function");
    input.dispatchEvent(new window.Event("input"));
    expect((window as unknown as { seenInput: string }).seenInput).toBe("input");

    inputHandlers.onchange = () => {
      (window as unknown as { changed: boolean }).changed = true;
    };
    input.dispatchEvent(new window.Event("change"));
    expect(input.getAttribute("onchange")).toBeNull();
    expect((window as unknown as { changed: boolean }).changed).toBe(true);
  });

  it("exposes form control APIs on dedicated prototypes", () => {
    const window = new Window();
    const expectedPrototypeMembers = new Map<object, string[]>([
      [
        window.HTMLButtonElement.prototype,
        [
          "checkValidity",
          "dispatchEvent",
          "form",
          "formAction",
          "formEnctype",
          "formMethod",
          "formNoValidate",
          "formTarget",
          "labels",
          "name",
          "popoverTargetAction",
          "popoverTargetElement",
          "reportValidity",
          "setCustomValidity",
          "tabIndex",
          "validationMessage",
          "validity"
        ]
      ],
      [
        window.HTMLFieldSetElement.prototype,
        [
          "checkValidity",
          "form",
          "name",
          "reportValidity",
          "setCustomValidity",
          "validationMessage",
          "willValidate"
        ]
      ],
      [
        window.HTMLFormElement.prototype,
        [
          "autocomplete",
          "checkValidity",
          "elements",
          "name",
          "onformdata",
          "onreset",
          "onsubmit",
          "reportValidity",
          "requestSubmit",
          "reset",
          "submit"
        ]
      ],
      [
        window.HTMLInputElement.prototype,
        [
          "autocomplete",
          "autofocus",
          "checkValidity",
          "defaultChecked",
          "defaultValue",
          "dispatchEvent",
          "form",
          "formAction",
          "formEnctype",
          "formMethod",
          "formNoValidate",
          "formTarget",
          "indeterminate",
          "inputMode",
          "labels",
          "max",
          "maxLength",
          "min",
          "minLength",
          "name",
          "oninput",
          "oninvalid",
          "onselectionchange",
          "placeholder",
          "popoverTargetAction",
          "popoverTargetElement",
          "readOnly",
          "reportValidity",
          "select",
          "selectionDirection",
          "selectionEnd",
          "selectionStart",
          "setCustomValidity",
          "setRangeText",
          "setSelectionRange",
          "stepDown",
          "stepUp",
          "tabIndex",
          "validationMessage",
          "validity",
          "valueAsDate",
          "valueAsNumber",
          "willValidate"
        ]
      ],
      [
        window.HTMLObjectElement.prototype,
        [
          "checkValidity",
          "form",
          "name",
          "reportValidity",
          "setCustomValidity",
          "tabIndex",
          "validationMessage",
          "validity",
          "willValidate"
        ]
      ],
      [window.HTMLOptionElement.prototype, ["form", "index", "selected", "text", "value"]],
      [
        window.HTMLOutputElement.prototype,
        [
          "checkValidity",
          "form",
          "htmlFor",
          "labels",
          "name",
          "reportValidity",
          "setCustomValidity",
          "validationMessage",
          "validity",
          "willValidate"
        ]
      ],
      [
        window.HTMLSelectElement.prototype,
        [
          "autofocus",
          "checkValidity",
          "form",
          "labels",
          "multiple",
          "name",
          "onchange",
          "oninput",
          "options",
          "reportValidity",
          "selectedIndex",
          "selectedOptions",
          "setCustomValidity",
          "tabIndex",
          "type",
          "validationMessage",
          "validity",
          "willValidate"
        ]
      ],
      [
        window.HTMLTextAreaElement.prototype,
        [
          "autocomplete",
          "autofocus",
          "checkValidity",
          "defaultValue",
          "form",
          "inputMode",
          "labels",
          "maxLength",
          "minLength",
          "name",
          "oninput",
          "onselectionchange",
          "placeholder",
          "readOnly",
          "reportValidity",
          "select",
          "selectionDirection",
          "selectionEnd",
          "selectionStart",
          "setCustomValidity",
          "setRangeText",
          "setSelectionRange",
          "tabIndex",
          "textLength",
          "validationMessage",
          "validity",
          "value"
        ]
      ]
    ]);

    for (const [prototype, names] of expectedPrototypeMembers) {
      expect(Object.getOwnPropertyNames(prototype)).toEqual(expect.arrayContaining(names));
    }
  });

  it("evaluates connected inline scripts when JavaScript evaluation is enabled", () => {
    const key = "__nativeDomInlineScriptResult";
    const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
    const disabledWindow = new Window();
    const script = window.document.createElement("script");
    const disabledScript = disabledWindow.document.createElement("script");

    try {
      script.textContent = `globalThis.${key} = (globalThis.${key} ?? 0) + 1`;
      window.document.body.appendChild(script);
      expect((globalThis as unknown as Record<string, number>)[key]).toBe(1);

      script.remove();
      window.document.body.appendChild(script);
      expect((globalThis as unknown as Record<string, number>)[key]).toBe(1);

      const fragment = window.document.createDocumentFragment();
      const fragmentScript = window.document.createElement("script");
      fragmentScript.textContent = `globalThis.${key} += 1`;
      fragment.appendChild(fragmentScript);
      window.document.body.appendChild(fragment);
      expect((globalThis as unknown as Record<string, number>)[key]).toBe(2);

      disabledScript.textContent = `globalThis.${key} = 99`;
      disabledWindow.document.body.appendChild(disabledScript);
      expect((globalThis as unknown as Record<string, number>)[key]).toBe(2);
    } finally {
      delete (globalThis as unknown as Record<string, number>)[key];
    }
  });

  it("supports document collections and anchor URL reflection", () => {
    const window = new Window({ url: "https://www.somesite.com/test.html" });
    const anchor = window.document.createElement("a") as HTMLAnchorElement;
    const form = window.document.createElement("form");
    const image = window.document.createElement("img");
    const script = window.document.createElement("script");

    anchor.href = "test";
    anchor.rel = "noopener noreferrer";
    anchor.target = "_blank";
    anchor.download = "file.txt";
    anchor.text = "Link text";
    form.append(anchor);
    window.document.body.append(form, image, script);

    expect(anchor).toBeInstanceOf(HTMLAnchorElement);
    expect(Object.prototype.toString.call(anchor)).toBe("[object HTMLAnchorElement]");
    expect(Object.getOwnPropertyNames(window.HTMLAnchorElement.prototype)).toEqual(
      expect.arrayContaining(["dispatchEvent", "tabIndex", "text"])
    );
    expect(anchor.textContent).toBe("Link text");
    expect(anchor.text).toBe("Link text");
    expect(anchor.href).toBe("https://www.somesite.com/test");
    expect(anchor.toString()).toBe("https://www.somesite.com/test");
    expect(anchor.origin).toBe("https://www.somesite.com");
    expect(window.document.domain).toBe("www.somesite.com");
    // Chromium's answers; no editing command runs, so execCommand() returns false.
    expect(
      ["copy", "BOLD", "paste", "bogus"].map((command) =>
        window.document.queryCommandSupported(command)
      )
    ).toEqual([true, true, false, false]);
    // @ts-expect-error -- the command argument is required.
    expect(() => window.document.queryCommandSupported()).toThrow(TypeError);
    expect([
      window.document.execCommand("copy"),
      window.document.execCommand("bogus"),
      window.document.queryCommandEnabled("copy"),
      window.document.queryCommandState("bold"),
      window.document.queryCommandValue("bogus")
    ]).toEqual([false, false, false, false, ""]);
    // @ts-expect-error -- the command argument is required.
    expect(() => window.document.execCommand()).toThrow(TypeError);
    // With layout off nothing is hit, and nothing throws: libraries call these in handlers.
    expect(window.document.elementFromPoint(0, 0)).toBe(null);
    expect(window.document.elementsFromPoint(0, 0)).toEqual([]);
    expect(window.document.createTextNode(1).data).toBe("1");
    expect(window.document.createComment(null).data).toBe("null");
    expect(() => window.document.createTextNode()).toThrow(TypeError);
    expect(() => window.document.createComment()).toThrow(TypeError);
    const booleanElement = window.document.createElementNS(null, true as unknown as string);
    expect((booleanElement as Element).localName).toBe("true");
    expect(window.document.createElement("a").tabIndex).toBe(0);
    expect(anchor.relList[0]).toBe("noopener");
    anchor.protocol = "http";
    anchor.username = "user";
    anchor.password = "pw";
    anchor.host = "example.test:8080";
    anchor.pathname = "/next";
    anchor.search = "?q=1";
    anchor.hash = "#top";
    expect(anchor.href).toBe("http://user:pw@example.test:8080/next?q=1#top");
    expect(anchor.download).toBe("file.txt");
    expect(window.document.links.item(0)).toBe(anchor);
    expect(window.document.forms.item(0)).toBe(form);
    expect(window.document.images.item(0)).toBe(image);
    expect(window.document.scripts.item(0)).toBe(script);
  });

  it("supports common reflected attributes on element, area, base, source, meter, and progress", async () => {
    const window = new Window({ url: "https://www.somesite.com/test.html" });
    const element = window.document.createElement("div");
    const area = window.document.createElement("area") as HTMLAreaElement;
    const base = window.document.createElement("base") as HTMLBaseElement;
    const source = window.document.createElement("source") as HTMLSourceElement;
    const track = window.document.createElement("track") as HTMLTrackElement;
    const meterElement = window.document.createElement("meter") as HTMLMeterElement;
    const progressElement = window.document.createElement("progress") as HTMLProgressElement;
    const meter = meterElement as unknown as {
      high: number;
      low: number;
      max: number;
      min: number;
      optimum: number;
      value: number;
      getAttribute(name: string): string | null;
      setAttribute(name: string, value: string): void;
    };
    const progress = progressElement as unknown as {
      max: number;
      readonly position: number;
      value: number;
      getAttribute(name: string): string | null;
      setAttribute(name: string, value: string): void;
    };
    const handlers = element as unknown as {
      onanimationend: ((event: Event) => unknown) | null;
      onauxclick: ((event: Event) => unknown) | null;
      onmessageerror: ((event: Event) => unknown) | null;
    };

    element.slot = "main";
    expect(element.getAttribute("slot")).toBe("main");
    element.setAttribute("slot", "sidebar");
    expect(element.slot).toBe("sidebar");
    element.role = "button";
    expect(element.getAttribute("role")).toBe("button");
    expect(element.role).toBe("button");
    element.role = undefined as unknown as string;
    expect(element.getAttribute("role")).toBeNull();
    element.classList = "primary selected";
    expect(element.className).toBe("primary selected");
    element.style = "color: red; display: block;";
    expect(element.style.color).toBe("red");
    expect(element.getAttribute("style")).toBe("color: red; display: block;");
    element.setAttribute("style", "border-radius: 2px; padding: 2px;");
    const indexedStyle = element.style as CSSStyleDeclaration & Record<number, string>;
    expect(indexedStyle.length).toBe(8);
    expect(indexedStyle[0]).toBe("border-top-left-radius");
    expect(indexedStyle[3]).toBe("border-bottom-left-radius");
    expect(indexedStyle[4]).toBe("padding-top");
    expect(indexedStyle.borderRadius).toBe("2px");
    expect(indexedStyle.padding).toBe("2px");
    expect(indexedStyle.cssText).toBe("border-radius: 2px; padding: 2px;");
    const styleSurface = indexedStyle as CSSStyleDeclaration & Record<string, string>;
    expect(Object.getOwnPropertyNames(window.CSSStyleDeclaration.prototype)).toEqual(
      expect.arrayContaining([
        "borderLeftWidth",
        "cssFloat",
        "float",
        "getPropertyPriority",
        "scrollMarginInlineStart"
      ])
    );
    styleSurface.borderLeftWidth = "2px";
    styleSurface.cssFloat = "left";
    expect(indexedStyle.getPropertyValue("border-left-width")).toBe("2px");
    expect(styleSurface.float).toBe("left");
    expect(indexedStyle.getPropertyValue("float")).toBe("left");
    indexedStyle.setProperty("color", "red", "important");
    expect(indexedStyle.getPropertyValue("color")).toBe("red");
    expect(indexedStyle.getPropertyPriority("color")).toBe("important");
    expect(indexedStyle.cssText).toContain("color: red !important;");
    indexedStyle.setProperty("background-color", "blue", "IMPORTANT");
    // Chromium matches the priority case-insensitively.
    expect(indexedStyle.getPropertyValue("background-color")).toBe("blue");
    styleSurface.color = "blue !important";
    expect(indexedStyle.getPropertyValue("color")).toBe("red");
    element.setAttribute("style", "border-radius: 4px; padding: 4px;");
    expect(indexedStyle.borderRadius).toBe("4px");
    indexedStyle.borderRadius = "";
    indexedStyle.backgroundColor = "green";
    expect(indexedStyle.length).toBe(5);
    expect(indexedStyle[0]).toBe("padding-top");
    expect(indexedStyle[4]).toBe("background-color");
    expect(element.getAttribute("style")).toBe("padding: 4px; background-color: green;");
    element.style = null as unknown as string;
    expect(element.style.cssText).toBe("");
    expect(element.getAttribute("style")).toBe("");
    element.scroll(10, 15);
    expect(element.scrollLeft).toBe(10);
    expect(element.scrollTop).toBe(15);
    element.scrollBy({ left: 5, top: -5 });
    expect(element.scrollLeft).toBe(15);
    expect(element.scrollTop).toBe(10);
    element.setPointerCapture(7);
    expect(element.hasPointerCapture(7)).toBe(true);
    element.releasePointerCapture(7);
    expect(element.hasPointerCapture(7)).toBe(false);
    element.setAttribute("onauxclick", "window.auxClicked = event.type");
    expect(handlers.onauxclick).toBeTypeOf("function");
    handlers.onauxclick?.(new window.Event("auxclick"));
    expect((window as unknown as { auxClicked: string }).auxClicked).toBe("auxclick");
    handlers.onanimationend = () => {
      (window as unknown as { animationEnded: boolean }).animationEnded = true;
    };
    element.dispatchEvent(new window.Event("animationend"));
    expect((window as unknown as { animationEnded: boolean }).animationEnded).toBe(true);
    handlers.onmessageerror = () => {
      (window as unknown as { messageErrored: boolean }).messageErrored = true;
    };
    element.dispatchEvent(new window.Event("messageerror"));
    expect((window as unknown as { messageErrored: boolean }).messageErrored).toBe(true);

    area.href = "test";
    area.alt = "map target";
    area.coords = "0,0,10,10";
    area.shape = "rect";
    area.rel = "noopener";
    expect(area).toBeInstanceOf(HTMLAreaElement);
    expect(Object.prototype.toString.call(area)).toBe("[object HTMLAreaElement]");
    expect(Object.getOwnPropertyNames(window.HTMLAreaElement.prototype)).toEqual(
      expect.arrayContaining([
        "dispatchEvent",
        "download",
        "hash",
        "host",
        "hostname",
        "href",
        "origin",
        "password",
        "pathname",
        "ping",
        "port",
        "protocol",
        "referrerPolicy",
        "rel",
        "relList",
        "search",
        "tabIndex",
        "target",
        "toString",
        "username"
      ])
    );
    expect(area.href).toBe("https://www.somesite.com/test");
    expect(area.toString()).toBe("https://www.somesite.com/test");
    expect(area.relList[0]).toBe("noopener");
    expect(area.alt).toBe("map target");
    expect(area.coords).toBe("0,0,10,10");
    expect(area.shape).toBe("rect");

    expect(base).toBeInstanceOf(HTMLBaseElement);
    expect(base.href).toBe("https://www.somesite.com/test.html");
    base.href = "assets/";
    base.target = "_blank";
    expect(base.href).toBe("https://www.somesite.com/assets/");
    expect(base.getAttribute("href")).toBe("assets/");
    expect(base.target).toBe("_blank");

    expect(source).toBeInstanceOf(HTMLSourceElement);
    source.src = "video.mp4";
    source.srcset = "small.jpg 1x, large.jpg 2x";
    source.sizes = "100vw";
    source.media = "(min-width: 40em)";
    source.type = "video/mp4";
    source.width = -10;
    source.height = "80" as unknown as number;
    expect(source.src).toBe("https://www.somesite.com/video.mp4");
    expect(source.srcset).toBe("small.jpg 1x, large.jpg 2x");
    expect(source.sizes).toBe("100vw");
    expect(source.media).toBe("(min-width: 40em)");
    expect(source.type).toBe("video/mp4");
    expect(source.width).toBe(0);
    expect(source.height).toBe(80);

    expect(track).toBeInstanceOf(HTMLTrackElement);
    expect(track.kind).toBe("subtitles");
    expect(track.readyState).toBe(HTMLTrackElement.NONE);
    expect(track.track).toBeInstanceOf(window.TextTrack);
    track.kind = "invalid";
    track.src = "captions.vtt";
    track.srclang = "en";
    track.label = "English";
    track.id = "caption-track";
    track.default = true;
    expect(track.kind).toBe("metadata");
    expect(track.src).toBe("https://www.somesite.com/captions.vtt");
    expect(track.getAttribute("src")).toBe("captions.vtt");
    expect(track.srclang).toBe("en");
    expect(track.label).toBe("English");
    expect(track.default).toBe(true);
    expect(track.track.kind).toBe("metadata");
    expect(track.track.label).toBe("English");
    expect(track.track.language).toBe("en");
    expect(track.track.id).toBe("caption-track");
    expect(track.track.mode).toBe("showing");
    track.track.mode = "hidden";
    expect(track.track.mode).toBe("hidden");

    const audio = window.document.createElement("audio") as HTMLAudioElement;
    const video = window.document.createElement("video") as HTMLVideoElement;
    expect(audio).toBeInstanceOf(HTMLMediaElement);
    expect(audio).toBeInstanceOf(HTMLAudioElement);
    expect(video).toBeInstanceOf(HTMLMediaElement);
    expect(video).toBeInstanceOf(HTMLVideoElement);
    expect(new window.Audio("sound.mp3").src).toBe("https://www.somesite.com/sound.mp3");
    expect((window as unknown as { Video?: unknown }).Video).toBeUndefined();
    expect(audio.buffered).toBeInstanceOf(TimeRanges);
    expect(audio.buffered.length).toBe(0);
    expect(audio.remote.state).toBe("disconnected");
    await expect(audio.setSinkId("main")).resolves.toBeUndefined();
    expect(audio.sinkId).toBe("main");
    audio.controlsList = "nodownload noplaybackrate";
    expect(audio.controlsList[0]).toBe("nodownload");
    expect(audio.controlsList[1]).toBe("noplaybackrate");
    let canPlayEvent: Event | null = null;
    audio.addEventListener("canplay", (event) => {
      canPlayEvent = event;
    });
    audio.src = "movie.mp4";
    expect((canPlayEvent as unknown as Event).bubbles).toBe(false);
    expect(audio.currentSrc).toBe("https://www.somesite.com/movie.mp4");
    const addedTrack = audio.addTextTrack("captions", "English", "en");
    audio.appendChild(track.cloneNode(false));
    expect(audio.textTracks.length).toBe(2);
    expect(audio.textTracks[0]).toBe(addedTrack);
    expect(audio.captureStream()).toBeInstanceOf(MediaStream);
    const streamTrack = new window.MediaStreamTrack(Symbol.for("illegalConstructor"));
    expect(streamTrack).toBeInstanceOf(MediaStreamTrack);
    (streamTrack as unknown as Record<symbol, string>)[Symbol.for("kind")] = "video";
    const stream = new window.MediaStream([streamTrack]);
    expect(stream.getVideoTracks()).toEqual([streamTrack]);

    expect(meterElement).toBeInstanceOf(HTMLMeterElement);
    expect(meter.low).toBe(0);
    expect(meter.high).toBe(1);
    meter.value = "0.5" as unknown as number;
    meter.max = 2;
    expect(meter.value).toBe(0.5);
    // As in Chromium, the IDL attributes aren't clamped to 0..1.
    expect(meter.max).toBe(2);
    expect(meter.getAttribute("value")).toBe("0.5");
    expect(() => {
      meter.min = "bad" as unknown as number;
    }).toThrow(TypeError);

    expect(progressElement).toBeInstanceOf(HTMLProgressElement);
    expect(progress.max).toBe(1);
    expect(progress.value).toBe(0);
    expect(progress.position).toBe(-1);
    progress.max = 10;
    progress.value = 2;
    expect(progress.max).toBe(10);
    expect(progress.value).toBe(2);
    expect(progress.position).toBe(0.2);
    expect(Object.getOwnPropertyNames(window.HTMLMeterElement.prototype)).toContain("labels");
    expect(Object.getOwnPropertyNames(window.HTMLProgressElement.prototype)).toContain("labels");
    expect(meterElement.labels?.length).toBe(0);
    expect(progressElement.labels?.length).toBe(0);
    expect(() => {
      progress.value = "bad" as unknown as number;
    }).toThrow(TypeError);
  });

  it("keeps CSSStyleDeclaration's methods on its prototype, as Chromium", () => {
    const window = new Window();
    const element = window.document.createElement("div");
    const style = element.style;
    const proto = window.CSSStyleDeclaration.prototype;
    for (const name of [
      "item",
      "getPropertyValue",
      "getPropertyPriority",
      "setProperty",
      "removeProperty"
    ] as const) {
      expect(Object.hasOwn(style, name)).toBe(false);
      expect(style[name]).toBe(proto[name]);
    }
    // A spy on the prototype sees calls made on a declaration (Preact's tests install one).
    const setProperty = vi.spyOn(proto, "setProperty");
    const removeProperty = vi.spyOn(proto, "removeProperty");
    try {
      style.setProperty("--gap", "4px");
      expect(setProperty).toHaveBeenCalledTimes(1);
      expect(setProperty.mock.contexts[0]).toBe(style);
      expect(style.getPropertyValue("--gap")).toBe("4px");
      // An empty value removes the declaration without calling removeProperty.
      style.setProperty("--gap", "");
      expect(removeProperty).not.toHaveBeenCalled();
      expect(element.getAttribute("style")).toBe("");
    } finally {
      setProperty.mockRestore();
      removeProperty.mockRestore();
    }
    // So does a spy on the declaration itself, which reads back as the spy.
    const ownSpy = vi.spyOn(style, "setProperty").mockImplementation(() => {});
    style.setProperty("color", "red");
    expect(style.setProperty).toBe(ownSpy);
    expect(ownSpy).toHaveBeenCalledWith("color", "red");
    expect(style.color).toBe("");
    ownSpy.mockRestore();
    // Called on another object, the methods throw, as Chromium's do.
    expect(() => proto.getPropertyValue.call({}, "color")).toThrow(TypeError);
    expect(proto.getPropertyValue.call(style, "color")).toBe("");
  });

  it("supports reflected attributes on secondary HTML element wrappers", () => {
    const window = new Window({ url: "https://www.somesite.com/path/" });
    const embed = window.document.createElement("embed") as HTMLEmbedElement;
    const object = window.document.createElement("object") as HTMLObjectElement;
    const meta = window.document.createElement("meta") as HTMLMetaElement;
    const data = window.document.createElement("data") as HTMLDataElement;
    const datalist = window.document.createElement("datalist") as HTMLDataListElement;
    const time = window.document.createElement("time") as HTMLTimeElement;
    const mod = window.document.createElement("ins") as HTMLModElement;
    const quote = window.document.createElement("blockquote") as HTMLQuoteElement;
    const fieldset = window.document.createElement("fieldset") as HTMLFieldSetElement;
    const legend = window.document.createElement("legend") as HTMLLegendElement;
    const optgroup = window.document.createElement("optgroup") as HTMLOptGroupElement;
    const output = window.document.createElement("output") as HTMLOutputElement;
    const map = window.document.createElement("map") as HTMLMapElement;
    const list = window.document.createElement("ol") as HTMLOListElement;
    const itemElement = window.document.createElement("li");
    const item = itemElement as unknown as {
      value: number;
      getAttribute(name: string): string | null;
    };

    embed.src = "asset.swf";
    embed.height = "120";
    embed.width = "240";
    embed.type = "application/x-test";
    expect(embed).toBeInstanceOf(HTMLEmbedElement);
    expect(embed.src).toBe("https://www.somesite.com/path/asset.swf");
    expect(embed.height).toBe("120");
    expect(embed.width).toBe("240");
    expect(embed.type).toBe("application/x-test");

    object.data = "object.bin";
    object.name = "preview";
    object.height = "300";
    object.width = "400";
    object.type = "application/octet-stream";
    expect(object).toBeInstanceOf(HTMLObjectElement);
    expect(object.contentDocument).toBeNull();
    expect(object.contentWindow).toBeNull();
    expect(object.data).toBe("https://www.somesite.com/path/object.bin");
    expect(object.validity).toBeInstanceOf(window.ValidityState);
    expect(object.validity?.valid).toBe(true);
    expect(object.willValidate).toBe(false);
    expect(object.checkValidity()).toBe(true);
    expect(object.tabIndex).toBe(0);
    object.setCustomValidity("ignored");
    // An object is barred from constraint validation, so it has no message.
    expect(object.validationMessage).toBe("");

    meta.content = "width=device-width";
    meta.httpEquiv = "refresh";
    meta.name = "viewport";
    meta.scheme = "test";
    expect(meta).toBeInstanceOf(HTMLMetaElement);
    expect(Object.prototype.toString.call(meta)).toBe("[object HTMLMetaElement]");
    expect(meta.getAttribute("http-equiv")).toBe("refresh");
    expect(meta.content).toBe("width=device-width");
    expect(meta.name).toBe("viewport");
    expect(meta.scheme).toBe("test");

    data.value = "42";
    time.dateTime = "1969-07-20";
    mod.cite = "changes";
    mod.dateTime = "2026-05-12";
    quote.cite = "quote";
    expect(data).toBeInstanceOf(HTMLDataElement);
    expect(datalist).toBeInstanceOf(HTMLDataListElement);
    expect(time).toBeInstanceOf(HTMLTimeElement);
    expect(mod).toBeInstanceOf(HTMLModElement);
    expect(quote).toBeInstanceOf(HTMLQuoteElement);
    expect(data.value).toBe("42");
    expect(time.dateTime).toBe("1969-07-20");
    expect(mod.cite).toBe("https://www.somesite.com/path/changes");
    expect(mod.dateTime).toBe("2026-05-12");
    expect(quote.cite).toBe("https://www.somesite.com/path/quote");

    const parentForm = window.document.createElement("form") as HTMLFormElement;
    const input = window.document.createElement("input");
    input.name = "choice";
    const duplicateInput = window.document.createElement("input");
    duplicateInput.name = "choice";
    fieldset.append(legend, input, output);
    fieldset.appendChild(duplicateInput);
    parentForm.appendChild(fieldset);
    window.document.body.appendChild(parentForm);
    optgroup.disabled = true;
    optgroup.label = "Group";
    output.value = "42";
    output.setCustomValidity("custom");
    expect(fieldset).toBeInstanceOf(HTMLFieldSetElement);
    expect(fieldset.elements.length).toBe(3);
    expect(fieldset.elements.item(0)).toBe(input);
    expect(fieldset.elements.item(1)).toBe(output);
    expect(fieldset.elements.item(2)).toBe(duplicateInput);
    expect(fieldset.elements.namedItem("choice")).toBe(input);
    expect(fieldset.type).toBe("fieldset");
    expect(fieldset.willValidate).toBe(false);
    expect(fieldset.validity).toBeInstanceOf(window.ValidityState);
    expect(legend).toBeInstanceOf(HTMLLegendElement);
    expect(legend.form).toBe(parentForm);
    expect(optgroup).toBeInstanceOf(HTMLOptGroupElement);
    expect(optgroup.disabled).toBe(true);
    expect(optgroup.label).toBe("Group");
    expect(output).toBeInstanceOf(HTMLOutputElement);
    expect(output.type).toBe("output");
    expect(output.value).toBe("42");
    expect(output.textContent).toBe("42");
    expect(output.validity).toBeInstanceOf(window.ValidityState);
    expect(output.validity?.customError).toBe(true);
    expect(output.willValidate).toBe(false);

    map.name = "main";
    map.innerHTML = "<div><area href='one'><area href='two'></div>";
    const areas = map.areas;
    expect(map).toBeInstanceOf(HTMLMapElement);
    expect(Object.getOwnPropertyNames(window.HTMLMapElement.prototype)).toContain("name");
    expect(map.name).toBe("main");
    expect(areas.length).toBe(2);
    areas.item(0)?.remove();
    expect(areas.length).toBe(1);

    list.reversed = true;
    list.start = "5" as unknown as number;
    list.type = "a";
    item.value = -2;
    expect(list).toBeInstanceOf(HTMLOListElement);
    expect(Object.getOwnPropertyNames(window.HTMLOListElement.prototype)).toContain("type");
    expect(itemElement).toBeInstanceOf(HTMLLIElement);
    expect(list.reversed).toBe(true);
    expect(list.start).toBe(5);
    expect(list.type).toBe("a");
    expect(item.value).toBe(-2);
    item.value = "bad" as unknown as number;
    expect(item.getAttribute("value")).toBe("0");
  });

  it("supports form control selection and sanitized values", () => {
    const window = new Window();
    const input = window.document.createElement("input") as HTMLInputElement;
    const textarea = window.document.createElement("textarea") as HTMLTextAreaElement;

    input.setAttribute("value", "VALUE");
    // Like Chromium, the selection starts at 0 until script sets the value.
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(0);
    input.selectionStart = 2;
    input.selectionEnd = 20;
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(5);
    input.value = "\nNew\rValue\n";
    expect(input.value).toBe("NewValue");
    expect(input.selectionStart).toBe(8);
    expect(input.selectionDirection).toBe("none");
    input.type = "invalid";
    expect(input.type).toBe("text");
    expect(input.getAttribute("type")).toBe("invalid");
    input.type = "image";
    input.height = 50;
    input.width = 60;
    expect(input.height).toBe(50);
    expect(input.width).toBe(60);
    expect(input.getAttribute("height")).toBe("50");
    expect(input.getAttribute("width")).toBe("60");
    const detachedCheckboxCloneSource = window.document.createElement("input") as HTMLInputElement;
    detachedCheckboxCloneSource.type = "checkbox";
    const detachedCheckboxClone = detachedCheckboxCloneSource.cloneNode() as HTMLInputElement;
    expect(detachedCheckboxClone.type).toBe("checkbox");
    expect(detachedCheckboxClone.value).toBe("on");

    input.type = "email";
    input.multiple = true;
    input.value = "  a@example.test , b@example.test  ";
    expect(input.value).toBe("a@example.test,b@example.test");
    input.type = "color";
    input.value = "bad";
    expect(input.value).toBe("#000000");
    input.type = "range";
    input.min = "20";
    input.max = "60";
    input.value = "bad";
    expect(input.value).toBe("40");
    input.type = "number";
    input.min = "";
    input.max = "";
    input.step = "";
    input.value = "NaN";
    expect(input.value).toBe("");
    input.stepUp();
    expect(input.value).toBe("1");
    input.step = "2";
    input.stepUp(3);
    expect(input.value).toBe("6");
    input.min = "1";
    input.value = "10";
    input.stepUp();
    expect(input.value).toBe("11");
    input.max = "12";
    input.stepUp(10);
    expect(input.value).toBe("11");
    input.stepDown();
    expect(input.value).toBe("9");
    input.type = "date";
    input.value = "2020-02-31";
    expect(input.value).toBe("");
    input.value = "2020-02-29";
    expect(input.value).toBe("2020-02-29");
    input.type = "datetime-local";
    input.value = "2020-01-01 00:00:00.100";
    expect(input.value).toBe("2020-01-01T00:00:00.1");
    input.type = "month";
    input.min = "2020-02";
    // A value below min stays; it is a range underflow, not sanitized away.
    input.value = "2020-01";
    expect(input.value).toBe("2020-01");
    expect(input.validity?.rangeUnderflow).toBe(true);
    input.value = "2020-13";
    expect(input.value).toBe("");
    input.type = "time";
    // A valid time string is kept as written, as in Chromium.
    input.value = "00:00:09.000";
    expect(input.value).toBe("00:00:09.000");
    input.type = "week";
    input.min = "";
    input.max = "";
    input.value = "2021-W53";
    expect(input.value).toBe("");
    input.value = "2020-W53";
    expect(input.value).toBe("2020-W53");
    input.type = "checkbox";
    input.value = "checked-value";
    expect(input.getAttribute("value")).toBe("checked-value");
    let detachedInputEvents = 0;
    input.addEventListener("input", () => {
      detachedInputEvents++;
    });
    input.checked = false;
    input.indeterminate = true;
    input.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(input.checked).toBe(true);
    expect(input.indeterminate).toBe(false);
    expect(detachedInputEvents).toBe(0);

    const firstRadio = window.document.createElement("input") as HTMLInputElement;
    const secondRadio = window.document.createElement("input") as HTMLInputElement;
    firstRadio.type = "radio";
    secondRadio.type = "radio";
    firstRadio.name = "choice";
    secondRadio.name = "choice";
    window.document.body.append(firstRadio, secondRadio);
    firstRadio.checked = true;
    secondRadio.checked = true;
    expect(firstRadio.checked).toBe(false);
    expect(secondRadio.checked).toBe(true);

    const datalist = window.document.createElement("datalist");
    datalist.id = "choices";
    window.document.body.appendChild(datalist);
    input.setAttribute("list", "choices");
    expect(input.list).toBe(datalist);

    textarea.textContent = "Hello";
    expect(textarea.selectionStart).toBe(5);
    textarea.value = "Hello world";
    expect((textarea as HTMLTextAreaElement & { textLength: number }).textLength).toBe(11);
    textarea.setSelectionRange(1, 4, "forward");
    expect(textarea.selectionStart).toBe(1);
    expect(textarea.selectionEnd).toBe(4);
    expect(textarea.selectionDirection).toBe("forward");
    textarea.select();
    expect(textarea.selectionStart).toBe(0);
    expect(textarea.selectionEnd).toBe(11);
  });

  it("keeps a range input valid: its value is clamped and step-snapped, as in Chromium", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      "<form id=f><input id=a type=range min=0 max=10 value=50>" +
      "<input id=b type=range min=0 max=10 step=3 value=4>" +
      "<input id=c type=range min=5 max=1 value=3><input id=d type=range value=-5>" +
      "<input id=e type=range min=0 max=10 value=abc><input id=g type=range></form>";
    const input = (id: string) => document.getElementById(id) as HTMLInputElement;
    expect(["a", "b", "c", "d", "e"].map((id) => input(id).value)).toEqual([
      "10",
      "3",
      "5",
      "0",
      "5"
    ]);
    input("g").value = "500";
    input("g").min = "-3";
    for (const id of ["a", "b", "c", "d", "e", "g"]) {
      const { validity } = input(id);
      expect([validity?.valid, validity?.rangeOverflow, validity?.stepMismatch]).toEqual([
        true,
        false,
        false
      ]);
    }
    const form = document.getElementById("f") as HTMLFormElement;
    expect(form.checkValidity()).toBe(true);
    expect(document.querySelectorAll(":invalid, :out-of-range")).toHaveLength(0);
    expect(document.querySelectorAll(":in-range")).toHaveLength(6);
  });

  it("keeps an input's value and selection across a type change between text types", () => {
    const window = new Window();
    const input = window.document.createElement("input") as HTMLInputElement;
    input.type = "password";
    input.value = "123456";
    input.setSelectionRange(1, 4);
    input.type = "text";
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["123456", 1, 4]);
    // A hidden input's value attribute becomes a text input's value, sanitized.
    const hidden = window.document.createElement("input") as HTMLInputElement;
    hidden.type = "hidden";
    hidden.value = " a\rb ";
    hidden.type = "text";
    expect(hidden.value).toBe(" ab ");
  });

  it("fires select once per change on a later task and starts the selection at 0, as Chromium does", async () => {
    const window = new Window('<input id="i" value="foobar">');
    const input = window.document.getElementById("i") as HTMLInputElement;
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 0]);
    const events: Array<[boolean, boolean, boolean]> = [];
    input.addEventListener("select", (event) =>
      events.push([event.isTrusted, event.bubbles, event.cancelable])
    );
    const task = () => new Promise((resolve) => setTimeout(resolve, 0));

    input.select();
    expect(events).toEqual([]);
    await task();
    expect(events).toEqual([[true, true, false]]);
    // The same selection again fires nothing; two changes fire once.
    input.select();
    await task();
    expect(events).toHaveLength(1);
    input.setSelectionRange(1, 2);
    input.selectionEnd = 3;
    await task();
    expect(events).toHaveLength(2);

    // Selecting an empty control that was never selected fires no select,
    // only the selectionchange of its first selection (Chromium 158).
    const empty = window.document.createElement("input");
    window.document.body.append(empty);
    const emptyEvents: string[] = [];
    empty.addEventListener("select", () => emptyEvents.push("select"));
    empty.addEventListener("selectionchange", () => emptyEvents.push("selectionchange"));
    empty.select();
    await task();
    empty.setSelectionRange(0, 0);
    await task();
    expect(emptyEvents).toEqual(["selectionchange"]);
  });

  it("fires selectionchange at text controls whose selection changes, as Chromium does", async () => {
    const window = new Window('<input id="i" value="hello"><textarea id="t">abc</textarea>');
    const { document } = window;
    const input = document.getElementById("i") as HTMLInputElement;
    const textarea = document.getElementById("t") as HTMLTextAreaElement;
    const log: string[] = [];
    input.addEventListener("selectionchange", (event) =>
      log.push(`input ${event.bubbles} ${event.cancelable}`)
    );
    textarea.addEventListener("selectionchange", () => log.push("textarea"));
    document.addEventListener("selectionchange", (event) =>
      log.push(`document ${(event.target as Element).id}`)
    );
    const task = () => new Promise((resolve) => setTimeout(resolve, 0));
    const step = async (change: () => void) => {
      log.length = 0;
      change();
      // On a later task, not synchronously or in a microtask.
      await Promise.resolve();
      expect(log).toEqual([]);
      await task();
      return [...log];
    };

    expect(await step(() => input.setSelectionRange(1, 2))).toEqual([
      "input true false",
      "document i"
    ]);
    expect(await step(() => input.setSelectionRange(1, 2))).toEqual([]);
    // Changes before the event fires share one event.
    expect(
      await step(() => {
        input.setSelectionRange(0, 1);
        input.selectionEnd = 3;
      })
    ).toEqual(["input true false", "document i"]);
    expect(await step(() => input.select())).toHaveLength(2);
    // A new value moves the caret to its end; the same value keeps it.
    input.setSelectionRange(1, 1);
    await task();
    expect(await step(() => (input.value = "hello"))).toEqual([]);
    expect(input.selectionStart).toBe(1);
    expect(await step(() => (input.value = "world"))).toHaveLength(2);
    // setRangeText() fires only when the selection ends up moved, not for
    // the value change in between.
    expect(await step(() => input.setRangeText("W", 0, 1))).toEqual([]);
    expect(await step(() => input.setRangeText("ab", 0, 1, "select"))).toHaveLength(2);
    input.value = "";
    await task();
    expect(await step(() => input.setRangeText("foo"))).toEqual([]);
    expect(await step(() => textarea.setSelectionRange(1, 1))).toEqual(["textarea", "document t"]);
    const detached = document.createElement("input");
    detached.value = "abc";
    let detachedEvents = 0;
    detached.addEventListener("selectionchange", () => detachedEvents++);
    detached.setSelectionRange(1, 2);
    await task();
    expect(detachedEvents).toBe(1);
    // A control in a shadow tree fires it at its document instead, sharing
    // the event with the document's own selection.
    const host = document.createElement("div");
    document.body.append(host);
    const shadowInput = document.createElement("input");
    shadowInput.value = "abc";
    host.attachShadow({ mode: "open" }).append(shadowInput);
    await task();
    let shadowInputEvents = 0;
    shadowInput.addEventListener("selectionchange", () => shadowInputEvents++);
    expect(
      await step(() => {
        shadowInput.setSelectionRange(0, 1);
        document.getSelection()!.collapse(textarea, 0);
      })
    ).toEqual(["document undefined"]);
    expect(shadowInputEvents).toBe(0);
  });

  it("supports common reflected element affordances and activation defaults", async () => {
    const window = new Window();
    const div = window.document.createElement("div");
    const input = window.document.createElement("input") as HTMLInputElement;
    const button = window.document.createElement("button") as HTMLButtonElement;
    const image = window.document.createElement("img") as HTMLImageElement;
    const link = window.document.createElement("link") as HTMLLinkElement;
    const script = window.document.createElement("script") as HTMLScriptElement;

    div.setAttribute("oncopy", "window.copied = event.type");
    (div as unknown as { oncopy: ((event: Event) => void) | null }).oncopy?.(
      new window.Event("copy")
    );
    expect((window as unknown as { copied: string }).copied).toBe("copy");
    expect(Object.prototype.toString.call(div)).toBe("[object HTMLDivElement]");
    div.inert = true;
    expect(div.getAttribute("inert")).toBe("");
    expect(div.accessKey).toBe("");
    div.accessKey = "s";
    expect(div.getAttribute("accesskey")).toBe("s");
    expect(div.contentEditable).toBe("inherit");
    div.contentEditable = "PLAINTEXT-ONLY";
    expect(div.contentEditable).toBe("plaintext-only");
    expect(div.isContentEditable).toBe(true);
    div.contentEditable = "inherit";
    expect(div.isContentEditable).toBe(false);
    expect(() => {
      div.contentEditable = "bad";
    }).toThrow(SyntaxError);
    // An empty value (<div contenteditable>) is the true state.
    div.setAttribute("contenteditable", "");
    expect([div.contentEditable, div.isContentEditable]).toEqual(["true", true]);
    div.innerHTML = "<span></span>";
    expect((div.firstChild as HTMLElement).isContentEditable).toBe(true);
    div.removeAttribute("contenteditable");
    div.dir = "rtl";
    expect(div.dir).toBe("rtl");
    expect(div.tabIndex).toBe(-1);
    expect(button.tabIndex).toBe(0);
    div.popover = "auto";
    expect(div.popover).toBe("auto");
    div.popover = null;
    expect(div.getAttribute("popover")).toBeNull();

    input.size = 42;
    expect(input.size).toBe(42);
    expect(input.getAttribute("size")).toBe("42");
    input.required = true;
    input.type = "button";
    expect(input.checkValidity()).toBe(true);
    input.popoverTargetElement = div;
    input.popoverTargetAction = "show";
    expect(input.popoverTargetElement).toBe(div);
    expect(input.popoverTargetAction).toBe("show");
    expect(() => {
      input.popoverTargetElement = "bad" as unknown as HTMLElement;
    }).toThrow(TypeError);

    button.type = "menu";
    expect(button.type).toBe("menu");
    button.type = "MeNu";
    expect(button.type).toBe("submit");
    const validationButton = window.document.createElement("button") as HTMLButtonElement;
    validationButton.setCustomValidity("invalid");
    validationButton.type = "button";
    expect(validationButton.checkValidity()).toBe(true);

    image.useMap = "test-map";
    image.isMap = true;
    image.loading = "invalid";
    expect(image.useMap).toBe("test-map");
    expect(image.isMap).toBe(true);
    expect(image.loading).toBe("auto");
    expect(image.x).toBe(0);
    expect(image.y).toBe(0);
    await expect(image.decode()).resolves.toBeUndefined();

    link.rel = "stylesheet preload";
    expect(link.relList).toBeInstanceOf(window.DOMTokenList);
    expect(link.relList.supports("stylesheet")).toBe(true);
    link.hreflang = "en";
    expect(link.getAttribute("hreflang")).toBe("en");

    script.blocking = "render";
    script.fetchPriority = "high";
    script.referrerPolicy = "invalid";
    expect(script.blocking.value).toBe("render");
    expect(script.fetchPriority).toBe("high");
    expect(script.referrerPolicy).toBe("");

    const label = window.document.createElement("label");
    const checkbox = window.document.createElement("input") as HTMLInputElement;
    const labelText = window.document.createElement("span");
    let changeCount = 0;
    checkbox.type = "checkbox";
    checkbox.addEventListener("change", () => {
      changeCount++;
    });
    label.append(checkbox, labelText);
    window.document.body.appendChild(label);
    labelText.click();
    expect(checkbox.checked).toBe(true);
    expect(changeCount).toBe(1);
    expect(label.form).toBeNull();

    // Activating a label focuses its control, as Chromium does.
    const textLabel = window.document.createElement("label");
    const textInput = window.document.createElement("input");
    textLabel.append("Name ", textInput);
    window.document.body.appendChild(textLabel);
    const focusCalls: unknown[] = [];
    textInput.focus = (...args: unknown[]) => focusCalls.push(args);
    textLabel.click();
    expect(window.document.activeElement).toBe(textInput);
    expect(focusCalls).toEqual([]);

    // Its click on the control carries the label click's modifier keys, as Chromium's does.
    const controlClicks: boolean[][] = [];
    textInput.addEventListener("click", (event) => {
      const { ctrlKey, shiftKey, altKey, metaKey } = event as unknown as MouseEvent;
      controlClicks.push([ctrlKey, shiftKey, altKey, metaKey]);
    });
    textLabel.dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, ctrlKey: true, shiftKey: true })
    );
    textLabel.dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, altKey: true, metaKey: true })
    );
    expect(controlClicks).toEqual([
      [true, true, false, false],
      [false, false, true, true]
    ]);
    textLabel.remove();

    const form = window.document.createElement("form") as HTMLFormElement;
    const submitButton = window.document.createElement("button") as HTMLButtonElement;
    const resetButton = window.document.createElement("button") as HTMLButtonElement;
    const resetInput = window.document.createElement("input") as HTMLInputElement;
    let submitter: HTMLElement | null = null;
    let resetCount = 0;
    form.addEventListener("submit", (event) => {
      submitter = (event as SubmitEvent).submitter;
    });
    form.addEventListener("reset", () => {
      resetCount++;
    });
    resetInput.defaultValue = "initial";
    resetInput.value = "changed";
    resetButton.type = "reset";
    form.append(submitButton, resetInput, resetButton);
    window.document.body.appendChild(form);
    submitButton.dispatchEvent(new window.MouseEvent("click"));
    expect(submitter).toBe(submitButton);
    resetButton.click();
    expect(resetCount).toBe(1);
    expect(resetInput.value).toBe("initial");

    const details = window.document.createElement("details") as HTMLDetailsElement;
    const summary = window.document.createElement("summary");
    let toggleCount = 0;
    details.addEventListener("toggle", () => {
      toggleCount++;
    });
    details.appendChild(summary);
    expect(details).toBeInstanceOf(HTMLDetailsElement);
    expect(details.constructor).toBe(window.HTMLDetailsElement);
    expect(Object.prototype.toString.call(details)).toBe("[object HTMLDetailsElement]");
    expect(Object.getOwnPropertyNames(window.HTMLDetailsElement.prototype)).toContain("ontoggle");
    expect(Object.getOwnPropertyNames(window.HTMLDetailsElement.prototype)).toContain("open");
    expect(Object.getOwnPropertyNames(window.HTMLDetailsElement.prototype)).toContain(
      "dispatchEvent"
    );
    details.ontoggle = () => {
      toggleCount++;
    };
    summary.click();
    expect(details.open).toBe(true);
    // The toggle event is queued as a task, as in Chromium, and changes before it fires
    // coalesce into one event.
    expect(toggleCount).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toggleCount).toBe(2);
    details.open = false;
    details.open = true;
    details.open = false;
    expect(toggleCount).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toggleCount).toBe(4);

    const dialog = window.document.createElement("dialog") as HTMLDialogElement;
    let closeCount = 0;
    dialog.addEventListener("close", () => {
      closeCount++;
    });
    expect(dialog).toBeInstanceOf(HTMLDialogElement);
    for (const name of [
      "close",
      "oncancel",
      "onclose",
      "open",
      "returnValue",
      "show",
      "showModal"
    ]) {
      expect(Object.getOwnPropertyNames(window.HTMLDialogElement.prototype)).toContain(name);
    }
    dialog.onclose = () => {
      closeCount++;
    };
    // As Chromium, close() on a closed dialog keeps its returnValue.
    dialog.close("closed-before-open");
    expect(dialog.returnValue).toBe("");
    expect(closeCount).toBe(0);
    window.document.body.append(dialog);
    dialog.showModal();
    dialog.close("ok");
    expect(dialog.open).toBe(false);
    expect(dialog.returnValue).toBe("ok");
    // The close event is a task.
    expect(closeCount).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(closeCount).toBe(2);
  });

  it("matches :modal and :open as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      "<style>dialog { width: 1px } :modal { width: 2px } details:open { width: 3px }</style>" +
      "<dialog id=a></dialog><dialog id=b></dialog><details id=c><summary>s</summary></details>";
    const a = document.getElementById("a") as HTMLDialogElement;
    const b = document.getElementById("b") as HTMLDialogElement;
    const details = document.getElementById("c") as HTMLDetailsElement;
    const width = (element: Element) => window.getComputedStyle(element).width;
    expect(a.matches(":modal")).toBe(false);
    expect(document.querySelector(":open")).toBeNull();

    const detached = document.createElement("dialog");
    expect(() => detached.showModal()).toThrow(
      expect.objectContaining({ name: "InvalidStateError" })
    );
    expect(detached.open).toBe(false);

    a.showModal();
    expect(a.matches(":modal")).toBe(true);
    expect(a.matches(":open")).toBe(true);
    expect(document.querySelectorAll(":modal")).toHaveLength(1);
    expect(width(a)).toBe("2px");
    expect(width(b)).toBe("1px");
    a.showModal();
    expect(() => a.show()).toThrow(expect.objectContaining({ name: "InvalidStateError" }));
    b.show();
    expect(b.matches(":open")).toBe(true);
    expect(b.matches(":modal")).toBe(false);
    expect(() => b.showModal()).toThrow(expect.objectContaining({ name: "InvalidStateError" }));

    a.close();
    expect(a.matches(":modal")).toBe(false);
    expect(a.matches(":open")).toBe(false);
    expect(width(a)).toBe("1px");

    // As Chromium 158, removing the open attribute keeps the modal flag; close() or
    // removing the dialog clears it.
    a.showModal();
    a.removeAttribute("open");
    expect(a.matches(":modal")).toBe(true);
    a.setAttribute("open", "");
    a.close();
    expect(a.matches(":modal")).toBe(false);
    a.showModal();
    a.remove();
    document.body.append(a);
    expect(a.matches(":modal")).toBe(false);
    expect(a.matches(":open")).toBe(true);

    expect(width(details)).toBe("auto");
    details.open = true;
    expect(details.matches(":open")).toBe(true);
    expect(width(details)).toBe("3px");
    details.open = false;
    expect(details.matches(":open")).toBe(false);
    expect(width(details)).toBe("auto");
    expect(document.createElement("select").matches(":open")).toBe(false);
  });

  it("supports select option value and selected collections", () => {
    const window = new Window();
    const select = window.document.createElement("select") as HTMLSelectElement;
    const first = window.document.createElement("option");
    const second = window.document.createElement("option");
    const inserted = window.document.createElement("option") as HTMLOptionElement;

    first.value = "first";
    first.text = "First";
    second.text = "Second";
    select.add(first);
    select.add(second);

    expect(select.length).toBe(2);
    expect(first.selected).toBe(true);
    expect(second.selected).toBe(false);
    second.selected = true;
    expect((select.options as unknown as { selectedIndex: number }).selectedIndex).toBe(1);
    expect(select.selectedIndex).toBe(1);
    expect(select.value).toBe("Second");
    expect(select.selectedOptions?.item(0)).toBe(second);

    select.value = "first";
    expect(select.selectedIndex).toBe(0);
    expect(second.selected).toBe(false);
    select.selectedIndex = -1;
    expect(select.value).toBe("");
    expect(select.selectedIndex).toBe(-1);

    inserted.value = "inserted";
    (select.options as unknown as { add(element: HTMLElement, before?: number): void }).add(
      inserted,
      1
    );
    expect(select.item(1)).toBe(inserted);
    expect(inserted.index).toBe(1);
    (select.options as unknown as { remove(index: number): void }).remove(1);
    expect([...select.options!]).toEqual([first, second]);
    expect(() => select.add(inserted, window.document.createElement("option"))).toThrow(
      window.DOMException
    );

    select.length = 4;
    expect(select.length).toBe(4);
    expect(select.item(3)).toBeInstanceOf(window.HTMLOptionElement);
    select.length = 1;
    expect([...select.options!]).toEqual([first]);
  });

  it("supports datalist options as a live named collection", () => {
    const window = new Window();
    const datalist = window.document.createElement("datalist") as HTMLDataListElement;
    const first = window.document.createElement("option");
    const second = window.document.createElement("option");
    const third = window.document.createElement("option");

    third.id = "third_id";
    third.setAttribute("name", "third_name");
    datalist.append(first, second, third);

    expect(datalist.options).toBeInstanceOf(window.HTMLCollection);
    expect(datalist.options.length).toBe(3);
    expect(datalist.options.item(0)).toBe(first);
    expect(datalist.options.namedItem("third_id")).toBe(third);
    expect(datalist.options.namedItem("third_name")).toBe(third);
    second.remove();
    expect(datalist.options.length).toBe(2);
    expect(datalist.options.item(1)).toBe(third);
  });

  it("supports focus and blur state with focus events", () => {
    const window = new Window();
    const input = window.document.createElement("input") as HTMLInputElement;
    const calls: string[] = [];

    (input as unknown as { onchange: (event: Event) => void }).onchange = (event) => {
      calls.push(`${event.type}:property`);
    };
    input.addEventListener("focus", (event) => {
      calls.push(
        `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
      );
    });
    input.addEventListener("focusin", (event) => {
      calls.push(
        `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
      );
    });
    input.addEventListener("blur", (event) => {
      calls.push(
        `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
      );
    });
    input.addEventListener("focusout", (event) => {
      calls.push(
        `${event.type}:${event.bubbles}:${event.composed}:${window.document.activeElement === input}`
      );
    });

    window.document.body.appendChild(input);

    expect(window.document.activeElement).toBe(window.document.body);
    input.focus();
    expect(window.document.activeElement).toBe(input);
    input.blur();
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    expect(window.document.activeElement).toBe(window.document.body);
    input.disabled = true;
    input.focus();
    expect(window.document.activeElement).toBe(window.document.body);
    input.disabled = false;
    window.document.body.inert = true;
    input.focus();
    expect(window.document.activeElement).toBe(window.document.body);
    window.document.body.inert = false;
    input.focus();
    input.remove();
    expect(window.document.activeElement).toBe(window.document.body);
    expect(calls).toEqual([
      "focus:false:true:true",
      "focusin:true:true:true",
      "blur:false:true:false",
      "focusout:true:true:false",
      "change:property",
      "focus:false:true:true",
      "focusin:true:true:true",
      // Chromium blurs a focused element before removing it.
      "blur:false:true:false",
      "focusout:true:true:false"
    ]);
  });

  it("focuses only focusable areas, as browsers do", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = [
      '<div id="plain">x</div>',
      '<div id="tabbable" tabindex="-1">x</div>',
      '<div id="bad-tabindex" tabindex="x">x</div>',
      '<a id="anchor">a</a>',
      '<a id="link" href="#x">a</a>',
      '<input id="hidden" type="hidden">',
      '<input id="text">',
      '<button id="button">b</button>',
      '<span id="editable" contenteditable="true"><b id="inner">e</b></span>',
      '<details><summary id="summary">s</summary><summary id="second">t</summary></details>',
      '<video id="video"></video>',
      '<video id="controls" controls></video>',
      '<svg><a id="svg-link" href="#y"><text>t</text></a><rect id="rect"></rect></svg>'
    ].join("");
    const results: Record<string, boolean> = {};
    for (const id of [
      "plain",
      "tabbable",
      "bad-tabindex",
      "anchor",
      "link",
      "hidden",
      "text",
      "button",
      "editable",
      "inner",
      "summary",
      "second",
      "video",
      "controls",
      "svg-link",
      "rect"
    ]) {
      const element = document.getElementById(id) as HTMLElement;
      (document.getElementById("button") as HTMLElement).focus();
      element.focus();
      results[id] = document.activeElement === element;
    }
    expect(results).toEqual({
      plain: false,
      tabbable: true,
      "bad-tabindex": false,
      anchor: false,
      link: true,
      hidden: false,
      text: true,
      button: true,
      editable: true,
      inner: false,
      summary: true,
      second: false,
      video: false,
      controls: true,
      "svg-link": true,
      rect: false
    });

    // A non-focusable element's focus() leaves the focused element alone.
    const text = document.getElementById("text") as HTMLElement;
    text.focus();
    const events: string[] = [];
    text.addEventListener("blur", () => events.push("blur"));
    (document.getElementById("plain") as HTMLElement).focus();
    expect(document.activeElement).toBe(text);
    expect(events).toEqual([]);
  });

  it("delegates focus from shadow hosts to their first focusable area", () => {
    const window = new Window();
    const document = window.document;
    const outside = document.createElement("button");
    const host = document.createElement("div");
    document.body.append(outside, host);
    const shadowRoot = host.attachShadow({ mode: "closed", delegatesFocus: true });
    expect(shadowRoot.delegatesFocus).toBe(true);
    shadowRoot.innerHTML =
      "<span>label</span><button disabled>off</button><div inert><input></div>" +
      '<div id="nested-host"></div><input id="second">';
    const nestedHost = shadowRoot.getElementById("nested-host")!;
    const nestedRoot = nestedHost.attachShadow({ mode: "open", delegatesFocus: true });
    nestedRoot.innerHTML = '<p>text</p><input id="deep">';
    const deep = nestedRoot.getElementById("deep")!;
    const second = shadowRoot.getElementById("second") as HTMLElement;
    const events: string[] = [];
    deep.addEventListener("focus", () => events.push("deep:focus"));
    host.addEventListener("focusin", () => events.push("host:focusin"));

    outside.focus();
    host.focus();
    expect(document.activeElement).toBe(host);
    expect(shadowRoot.activeElement).toBe(nestedHost);
    expect(nestedRoot.activeElement).toBe(deep);
    expect(events).toEqual(["deep:focus", "host:focusin"]);

    // Focus already inside the host stays where it is.
    second.focus();
    expect(shadowRoot.activeElement).toBe(second);
    host.focus();
    expect(shadowRoot.activeElement).toBe(second);

    // Without a focusable area there is nothing to focus.
    const empty = document.createElement("div");
    document.body.append(empty);
    empty.attachShadow({ mode: "open", delegatesFocus: true }).innerHTML = "<span>x</span>";
    outside.focus();
    empty.focus();
    expect(document.activeElement).toBe(outside);

    // A host without delegatesFocus is not focusable by itself.
    const plain = document.createElement("div");
    document.body.append(plain);
    plain.attachShadow({ mode: "open" }).innerHTML = "<input>";
    plain.focus();
    expect(document.activeElement).toBe(outside);

    // Clones keep the setting.
    const clonable = document.createElement("div");
    clonable.attachShadow({ mode: "open", delegatesFocus: true, clonable: true });
    const clone = clonable.cloneNode(true) as HTMLElement;
    expect(clone.shadowRoot?.delegatesFocus).toBe(true);
  });

  it("supports focus and blur on SVG elements with related targets", () => {
    const window = new Window();
    const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const div = window.document.createElement("div");
    // Neither is focusable by default; a tabindex makes both focusable areas.
    svg.setAttribute("tabindex", "0");
    div.setAttribute("tabindex", "-1");
    const calls: string[] = [];

    svg.addEventListener("focus", (event) => {
      calls.push(
        `svg:${event.type}:${event.composed}:${(event as FocusEvent).relatedTarget === null}`
      );
    });
    svg.addEventListener("blur", (event) => {
      calls.push(
        `svg:${event.type}:${event.composed}:${(event as FocusEvent).relatedTarget === div}`
      );
    });
    div.addEventListener("focus", (event) => {
      calls.push(
        `div:${event.type}:${event.composed}:${(event as FocusEvent).relatedTarget === svg}`
      );
    });

    svg.focus();
    expect(window.document.activeElement).toBe(window.document.body);
    window.document.body.append(svg, div);
    svg.focus();
    expect(window.document.activeElement).toBe(svg);
    div.focus();
    expect(window.document.activeElement).toBe(div);
    div.blur();
    expect(window.document.activeElement).toBe(window.document.body);
    expect(calls).toEqual(["svg:focus:true:true", "svg:blur:true:true", "div:focus:true:true"]);
  });

  it("supports form ownership, select options, and submit/reset events", () => {
    const window = new Window(
      '<form id="profile"><input id="name" name="name" value="Ada"><input id="agree" type="checkbox" checked><textarea id="bio">Hello</textarea><select id="role"><option value="dev">Developer</option><option selected>Manager</option></select><button type="submit">Save</button></form>'
    );
    const form = window.document.getElementById("profile") as HTMLFormElement;
    const name = window.document.getElementById("name") as HTMLElement;
    const agree = window.document.getElementById("agree") as HTMLElement;
    const bio = window.document.getElementById("bio") as HTMLElement;
    const role = window.document.getElementById("role") as HTMLElement;
    const calls: string[] = [];

    form.addEventListener("submit", (event) => {
      calls.push(`${event.type}:${event.bubbles}:${event.cancelable}`);
      // requestSubmit() without a submitter: null, as in Chromium.
      expect((event as unknown as { submitter: unknown }).submitter).toBeNull();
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
    const elements = form.elements!;
    expect(elements.namedItem("name")).toBe(name);
    const choiceOne = window.document.createElement("input") as HTMLInputElement;
    const choiceTwo = window.document.createElement("input") as HTMLInputElement;
    choiceOne.type = "radio";
    choiceTwo.type = "radio";
    choiceOne.name = "choice";
    choiceTwo.name = "choice";
    choiceOne.value = "one";
    choiceTwo.value = "two";
    choiceTwo.checked = true;
    form.append(choiceOne, choiceTwo);
    const choices = elements.namedItem("choice") as RadioNodeList<HTMLInputElement>;
    expect(Array.isArray(choices)).toBe(true);
    expect(choices).toBeInstanceOf(RadioNodeList);
    expect(choices).toBeInstanceOf(window.RadioNodeList);
    expect(Object.prototype.toString.call(choices)).toBe("[object RadioNodeList]");
    expect(choices.value).toBe("two");
    choices.value = "one";
    expect(choiceOne.checked).toBe(true);
    expect(choices.item(0)).toBe(choiceOne);
    expect("choice" in elements).toBe(true);
    expect(Object.getOwnPropertyDescriptor(elements, "choice")?.value).toBeInstanceOf(
      RadioNodeList
    );
    expect(form.length).toBe(7);
    expect(elements.length).toBe(7);
    expect((form as unknown as Record<string, HTMLInputElement[]>).choice).toHaveLength(2);
    choiceOne.name = "updatedChoice";
    expect((form as unknown as Record<string, HTMLElement>).updatedChoice).toBe(choiceOne);
    expect((form as unknown as Record<string, HTMLElement>).choice).toBe(choiceTwo);
    choiceTwo.remove();
    expect(form.length).toBe(6);
    expect(elements.length).toBe(6);
    expect((form as unknown as Record<string, unknown>).choice).toBeUndefined();
    expect((elements.namedItem("updatedChoice") as HTMLInputElement).value).toBe("one");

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

  it("installs parsed form named properties before elements is read", () => {
    const window = new Window(
      '<form><input name="field" value="value"><input type="submit" name="button1"></form>'
    );
    const form = window.document.querySelector("form") as HTMLFormElement;
    const field = window.document.querySelector('input[name="field"]') as HTMLInputElement;
    const button = window.document.querySelector('input[name="button1"]') as HTMLInputElement;

    expect((form as unknown as Record<string, HTMLElement>).field).toBe(field);
    expect((form as unknown as Record<string, HTMLElement>).button1).toBe(button);
  });

  it("installs parsed form named properties without wrapping unnamed controls", () => {
    resetRuntimeStats(true);
    let window: Window;
    let stats: ReturnType<typeof getRuntimeStats>;
    try {
      window = new Window(
        '<form><svg><input name="vector"></svg><input id="query"><button>A</button><button>B</button><button name="action">C</button></form>'
      );
      stats = getRuntimeStats();
    } finally {
      resetRuntimeStats(false);
    }
    const form = window.document.querySelector("form") as unknown as Record<string, unknown>;

    expect(stats.wrappers.byKind.BUTTON).toBeUndefined();
    expect(form.query).toBe(window.document.getElementById("query"));
    expect("vector" in form).toBe(false);
    expect(typeof form.action).toBe("string");

    // Forms share one getter per name, which keeps them out of V8 dictionary mode.
    const other = new Window('<form><input id="query"></form>');
    const otherForm = other.document.querySelector("form") as unknown as Record<string, unknown>;
    expect(Object.getOwnPropertyDescriptor(otherForm, "query")?.get).toBe(
      Object.getOwnPropertyDescriptor(form, "query")?.get
    );
    expect(otherForm.query).toBe(other.document.getElementById("query"));
  });

  it("installs form named properties when a form is first wrapped", () => {
    resetRuntimeStats(true);
    let window: Window;
    let stats: ReturnType<typeof getRuntimeStats>;
    try {
      window = new Window(
        '<form id="profile"><input name="first"></form><form><input id="second"></form>'
      );
      stats = getRuntimeStats();
    } finally {
      resetRuntimeStats(false);
    }
    const { document } = window;
    const named = (form: unknown) => form as Record<string, unknown>;

    expect(stats.wrappers.byKind.FORM).toBeUndefined();
    expect(named((window as unknown as Record<string, unknown>).profile).first).toBe(
      document.querySelector('[name="first"]')
    );
    const second = document.getElementById("second") as HTMLInputElement;
    expect(named(second.form).second).toBe(second);

    // Forms outside the window's document have named properties too.
    const parsed = new window.DOMParser().parseFromString(
      '<form><input name="field"></form>',
      "text/html"
    );
    expect(named(parsed.querySelector("form")).field).toBe(parsed.querySelector("input"));
    const container = document.createElement("div");
    container.innerHTML = '<form><input name="detached"></form>';
    expect(named(container.querySelector("form")).detached).toBe(container.querySelector("input"));
    // An SVG element named form is not an HTML form.
    container.innerHTML = '<svg><form><input name="vector"></form></svg>';
    expect("vector" in named(container.querySelector("form"))).toBe(false);

    // Inserting HTML installs window names without wrapping the inserted forms.
    resetRuntimeStats(true);
    try {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<form id="inserted"><input name="third"></form>'
      );
      stats = getRuntimeStats();
    } finally {
      resetRuntimeStats(false);
    }
    expect(stats.wrappers.byKind.FORM).toBeUndefined();
    expect(named((window as unknown as Record<string, unknown>).inserted).third).toBe(
      document.querySelector('[name="third"]')
    );
  });

  it("installs named properties for controls inserted into a wrapped form", () => {
    const window = new Window(
      '<form id="profile"><div id="group"></div></form><form><div id="other"></div></form>'
    );
    const { document } = window;
    const form = document.getElementById("profile") as HTMLFormElement;
    const named = form as unknown as Record<string, unknown>;

    const appended = document.createElement("input");
    appended.name = "appended";
    form.appendChild(appended);
    expect("appended" in form).toBe(true);
    expect(named.appended).toBe(appended);

    form.insertAdjacentHTML("beforeend", '<input name="adjacent">');
    expect("adjacent" in form).toBe(true);
    expect(named.adjacent).toBe(form.querySelector('[name="adjacent"]'));

    const group = document.getElementById("group") as HTMLElement;
    group.innerHTML = '<select name="nested"></select><span></span>';
    expect("nested" in form).toBe(true);
    expect(named.nested).toBe(form.querySelector("select"));

    (group.lastChild as HTMLElement).outerHTML = '<output name="replaced"></output>';
    expect("replaced" in form).toBe(true);
    expect(named.replaced).toBe(form.querySelector("output"));

    const fragment = document.createDocumentFragment();
    fragment.append(document.createElement("textarea"));
    (fragment.firstChild as HTMLElement).id = "fromFragment";
    form.insertBefore(fragment, appended);
    expect("fromFragment" in form).toBe(true);
    expect(named.fromFragment).toBe(form.querySelector("textarea"));

    const detached = document.createElement("form");
    const field = document.createElement("input");
    field.name = "field";
    detached.appendChild(field);
    expect("field" in detached).toBe(true);
    expect((detached as unknown as Record<string, unknown>).field).toBe(field);

    // Inserting into a form without a wrapper still leaves it unwrapped.
    const other = document.getElementById("other") as HTMLElement;
    resetRuntimeStats(true);
    let stats: ReturnType<typeof getRuntimeStats>;
    try {
      other.innerHTML = '<input name="unwrapped">';
      stats = getRuntimeStats();
    } finally {
      resetRuntimeStats(false);
    }
    expect(stats.wrappers.byKind.FORM).toBeUndefined();
  });

  it("uses native collectors for form, select, and label relationships", () => {
    resetRuntimeStats(true);
    try {
      const window = new Window(
        '<form id="profile"><label for="name">Name</label><input id="name"><select id="role"><option>Dev</option></select></form><input id="external" form="profile">'
      );
      resetRuntimeStats(true);
      const form = window.document.getElementById("profile") as HTMLElement;
      const select = window.document.getElementById("role") as HTMLElement;
      const label = window.document.querySelector("label") as HTMLElement;
      const input = window.document.getElementById("name") as HTMLElement;

      expect([...(form.elements ?? [])].map((element) => element.id)).toEqual([
        "name",
        "role",
        "external"
      ]);
      expect([...(select.options ?? [])].map((option) => option.text)).toEqual(["Dev"]);
      expect(label.control).toBe(input);
      expect([...(input.labels ?? [])]).toEqual([label]);

      const stats = getRuntimeStats();
      expect(stats.nativeCalls.formControlIds).toBe(1);
      expect(stats.nativeCalls.optionElementIds).toBe(1);
      expect(stats.nativeCalls.labelControlId).toBe(1);
      expect(stats.nativeCalls.labelIdsForControl).toBe(1);
    } finally {
      resetRuntimeStats(false);
    }
  });

  it("activates the button whose content is clicked", () => {
    const window = new Window();
    window.document.body.innerHTML =
      "<form><button id=submit><span id=label>Send</span></button><button type=reset id=reset><b>Reset</b></button><input name=q value=a></form>";
    const form = window.document.querySelector("form")!;
    const events: string[] = [];
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      events.push(`submit:${(event as unknown as { submitter: Element | null }).submitter?.id}`);
    });
    form.addEventListener("reset", () => events.push("reset"));
    window.document
      .getElementById("label")!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    window.document
      .querySelector("#reset b")!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(events).toEqual(["submit:submit", "reset"]);
  });

  it("includes only the activated submit control in a GET form submission", () => {
    const window = new Window(
      '<form action="/next"><input name="action" value="first"><button name="action" value="save">Save</button><input type="submit" name="action" value=""><input name="action" value="last"></form>',
      "https://example.test/"
    );
    const { document } = window;
    const button = document.querySelector("button") as HTMLButtonElement;
    const submitInput = document.querySelector('input[type="submit"]') as HTMLInputElement;
    button.click();
    expect(window.location.href).toBe(
      "https://example.test/next?action=first&action=save&action=last"
    );

    submitInput.click();
    expect(window.location.href).toBe("https://example.test/next?action=first&action=&action=last");
  });

  it("activates only the nearest element with activation behavior", () => {
    const window = new Window("", "https://example.test/page");
    const { document } = window;
    document.body.innerHTML =
      '<a href="#link"><form><button id=submit>Go</button></form></a><details><summary><label><button type=button id=plain></button></label></summary></details>';
    const events: string[] = [];
    document.querySelector("form")!.addEventListener("submit", (event) => {
      event.preventDefault();
      events.push("submit");
    });
    document.querySelector("details")!.addEventListener("toggle", () => events.push("toggle"));
    (document.getElementById("submit") as HTMLButtonElement).click();
    (document.getElementById("plain") as HTMLButtonElement).click();
    expect(events).toEqual(["submit"]);
    expect(window.location.hash).toBe("");
  });

  it("submits a form once, letting the last planned navigation of a frame win", async () => {
    const window = new Window(
      '<iframe name=frame></iframe><form action="/done" target=frame><input name=n value=v1><input type=submit></form>',
      "https://example.test/page"
    );
    const { document } = window;
    const form = document.querySelector("form") as HTMLFormElement;
    const input = document.querySelector("input[name=n]") as HTMLInputElement;
    const submitter = document.querySelector("input[type=submit]") as HTMLInputElement;
    const iframe = document.querySelector("iframe") as HTMLIFrameElement;
    const events: string[] = [];
    form.addEventListener("submit", (event) => {
      events.push(`submit:${(event as unknown as { submitter: Element }).submitter === submitter}`);
      // Fires no submit event, and a submission during one does nothing.
      form.submit();
      form.requestSubmit();
    });
    form.addEventListener("formdata", (event) => {
      events.push(`formdata:${(event as unknown as { formData: FormData }).formData.get("n")}`);
    });
    submitter.addEventListener("click", () => {
      input.value = "v2";
      form.submit();
      input.value = "v3";
    });
    const loaded = new Promise<string>((resolve) => {
      iframe.onload = () => resolve(iframe.contentWindow!.location.href);
    });
    submitter.click();
    expect(await loaded).toBe("https://example.test/done?n=v3");
    expect(events).toEqual(["formdata:v2", "submit:true", "formdata:v3", "formdata:v3"]);
    expect(window.location.href).toBe("https://example.test/page");
    expect(() => form.requestSubmit(input)).toThrow(TypeError);
  });

  it("allows form-control methods to be replaced on individual elements", () => {
    const window = new Window("<form><input></form>");
    const input = window.document.querySelector("input") as HTMLInputElement;
    const form = window.document.querySelector("form") as HTMLFormElement;
    const calls: string[] = [];

    input.checkValidity = () => false;
    form.requestSubmit = () => {
      calls.push("requestSubmit");
    };

    expect(input.checkValidity()).toBe(false);
    form.requestSubmit();
    expect(calls).toEqual(["requestSubmit"]);
    expect(window.document.createElement("input").checkValidity()).toBe(true);
  });

  it("submits every selected, enabled option of a select multiple", () => {
    const window = new Window();
    window.document.body.innerHTML = `
      <form>
        <select name="s" multiple>
          <option selected>a</option>
          <option value="b" selected>B</option>
          <option value="c">c</option>
          <option value="d" selected disabled>d</option>
          <optgroup disabled><option value="e" selected>e</option></optgroup>
        </select>
      </form>`;
    const form = window.document.querySelector("form") as HTMLElement;
    expect(new window.FormData(form).getAll("s")).toEqual(["a", "b"]);
    const entries: unknown[] = [];
    form.addEventListener("formdata", (event) => {
      entries.push(...(event as unknown as { formData: FormData }).formData.getAll("s"));
    });
    (form as unknown as { requestSubmit(): void }).requestSubmit();
    expect(entries).toEqual(["a", "b"]);
  });

  it("supports FormData and basic constraint validation", async () => {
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

    const file = new window.File(["file"], "profile.txt", { type: "text/plain" });
    const fileInput = window.document.createElement("input");
    fileInput.type = "file";
    fileInput.name = "avatar";
    (fileInput as unknown as { files: Array<typeof file> }).files.push(file);
    form.appendChild(fileInput);
    expect(new window.FormData(form).get("avatar")).toBe(file);
    expect(
      new window.FormData(form, form.elements?.namedItem("button") as HTMLElement).get("button")
    ).toBe("save");

    const blobData = new window.FormData();
    blobData.append("blob", new window.Blob(["data"]));
    const blobFile = blobData.get("blob") as InstanceType<typeof window.File>;
    expect(blobFile).toBeInstanceOf(window.File);
    expect(blobFile.name).toBe("blob");
    expect(blobFile.size).toBe(4);
    expect(blobFile.type).toBe("");
    expect(await blobFile.text()).toBe("data");
    expect(() => blobData.append("bad", "value", "bad.txt")).toThrow(
      'Failed to execute "append" on "FormData": parameter 2 is not of type "Blob".'
    );

    name.value = "";
    expect(name.willValidate).toBe(true);
    expect(name.validity?.valid).toBe(false);
    expect(name.validity?.valueMissing).toBe(true);
    expect(name.validationMessage).toBe("Please fill out this field.");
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
      '<input id="email" type="email" required><input id="age" type="number" min="18" max="100" required><input id="username" minlength="3" maxlength="5"><input id="code" pattern="^[A-Z]{2}$">';
    window.document.body.appendChild(typed);
    const email = window.document.getElementById("email") as HTMLInputElement;
    const age = window.document.getElementById("age") as HTMLInputElement;
    const username = window.document.getElementById("username") as HTMLInputElement;
    const code = window.document.getElementById("code") as HTMLInputElement;

    email.value = undefined as unknown as string;
    age.value = undefined as unknown as string;
    username.value = "ab";
    code.value = "x";
    expect(email.validity?.typeMismatch).toBe(true);
    expect(age.value).toBe("");
    expect(age.validity?.valueMissing).toBe(true);
    // Like Chromium, tooShort applies only to a user edit, which an input
    // event stands for, not to a value set by script.
    expect(username.validity?.tooShort).toBe(false);
    username.dispatchEvent(new window.InputEvent("input", { bubbles: true }));
    expect(username.validity?.tooShort).toBe(true);
    expect(code.validity?.patternMismatch).toBe(true);
    age.value = "101";
    expect(age.validity?.rangeOverflow).toBe(true);
    age.value = "17";
    expect(age.validity?.rangeUnderflow).toBe(true);
    email.value = "test@example.com";
    age.value = "25";
    username.value = "valid";
    code.value = "AB";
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
    const sourceWindow = new Window(
      "<article id='card' data-kind='demo'>Hello<!--note--></article>"
    );
    const source = sourceWindow.document.getElementById("card") as HTMLElement;
    const shallow = window.document.importNode(source) as HTMLElement;
    const deep = window.document.importNode(source, true) as HTMLElement;

    expect(shallow.ownerDocument).toBe(window.document);
    expect(shallow.outerHTML).toBe('<article id="card" data-kind="demo"></article>');
    expect(deep.ownerDocument).toBe(window.document);
    expect(deep.outerHTML).toBe('<article id="card" data-kind="demo">Hello<!--note--></article>');
    expect(deep.isEqualNode(source)).toBe(true);
  });
});

describe("Option legacy factory", () => {
  it("creates options with text, value and selectedness", () => {
    const window = new Window();
    const empty = new window.Option();
    expect(empty).toBeInstanceOf(window.HTMLOptionElement);
    expect(Object.getPrototypeOf(empty)).toBe(window.HTMLOptionElement.prototype);
    expect(empty.hasChildNodes()).toBe(false);
    expect(empty.hasAttribute("value")).toBe(false);

    const option = new window.Option("Label", "v", true, false);
    expect(option.textContent).toBe("Label");
    expect(option.getAttribute("value")).toBe("v");
    expect(option.getAttribute("selected")).toBe("");
    expect(option.selected).toBe(false);
    expect(new window.Option("", "").hasChildNodes()).toBe(false);
    expect(new window.Option("a", "b", false, true).selected).toBe(true);
    expect(() => (window.Option as unknown as () => unknown)()).toThrow(TypeError);
  });
});

describe("stepUp and stepDown", () => {
  const input = (attributes: Record<string, string>) => {
    const element = new Window().document.createElement("input") as HTMLInputElement;
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value);
    }
    return element;
  };

  it("steps from the step base and clamps to min and max", () => {
    const number = input({ type: "number", min: "1", max: "10", step: "3", value: "2" });
    number.stepUp();
    expect(number.value).toBe("4");
    number.stepUp(5);
    expect(number.value).toBe("10");
    // 10 is not on a step from 1; stepping down goes to the step below it.
    number.stepDown();
    expect(number.value).toBe("7");
    // Below min, stepping down would raise the value, so it stays.
    const low = input({ type: "number", min: "300", value: "200" });
    low.stepDown();
    expect(low.value).toBe("200");
  });

  it("steps dates, times and weeks in their own units", () => {
    const date = input({ type: "date", value: "2024-01-31" });
    date.stepUp();
    expect(date.value).toBe("2024-02-01");
    const time = input({ type: "time", value: "10:00" });
    time.stepDown(30);
    expect(time.value).toBe("09:30");
    const month = input({ type: "month", value: "2024-12" });
    month.stepUp();
    expect(month.value).toBe("2025-01");
    const week = input({ type: "week", value: "2024-W52" });
    week.stepUp();
    expect(week.value).toBe("2025-W01");
  });

  it("throws InvalidStateError for types and steps that cannot step", () => {
    for (const element of [input({ type: "text" }), input({ type: "number", step: "any" })]) {
      expect(() => element.stepUp()).toThrow(
        expect.objectContaining({ name: "InvalidStateError" })
      );
    }
  });
});

describe("constructed style sheets", () => {
  it("replaces rules with replace() and replaceSync(), without @import", async () => {
    const window = new Window();
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync('@import url("a.css"); .a { color: red; } .b { color: blue; }');
    const [first] = sheet.cssRules;
    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual([
      ".a { color: red; }",
      ".b { color: blue; }"
    ]);
    await expect(sheet.replace(".c { color: green; }")).resolves.toBe(sheet);
    expect(sheet.cssRules.map((rule) => rule.cssText)).toEqual([".c { color: green; }"]);
    expect(first.parentStyleSheet).toBeNull();
    expect(() => sheet.insertRule('@import url("a.css");')).toThrow(
      expect.objectContaining({ name: "SyntaxError" })
    );
    expect(new window.CSSStyleSheet({ disabled: true }).disabled).toBe(true);
  });

  it("refuses replace() and replaceSync() on a style element's sheet", async () => {
    const window = new Window("<style>.a { color: red; }</style>");
    const sheet = (window.document.querySelector("style") as HTMLStyleElement).sheet!;
    expect(() => sheet.replaceSync(".b {}")).toThrow(
      expect.objectContaining({ name: "NotAllowedError" })
    );
    await expect(sheet.replace(".b {}")).rejects.toMatchObject({ name: "NotAllowedError" });
    expect([...sheet.cssRules].map((rule) => rule.cssText)).toEqual([".a { color: red; }"]);
  });
});

describe("style sheets that apply", () => {
  const setup = () => {
    const window = new Window("<div id=box></div>");
    const box = window.document.getElementById("box")!;
    const style = window.document.createElement("style") as HTMLStyleElement;
    style.textContent = "#box { color: red; }";
    window.document.head.append(style);
    const color = () => window.getComputedStyle(box).color;
    return { window, style, color };
  };

  it("carry Gecko-only properties only in declarations, as Chromium parses them", () => {
    const window = new Window(
      `<style>[data-x="a;resize: both"] { color: red }` +
        ` @supports (resize: both) and (scroll-margin: 1px 2px) { p { color: red } }` +
        ` @supports (scroll-snap-type: banana) { p { background-color: red } }` +
        ` div { scroll-snap-type: X Mandatory; scroll-snap-type: banana; resize: vertical; resize: nope }</style>` +
        `<div data-x="a;resize: both">x</div><p>p</p><textarea></textarea>`
    );
    const { document } = window;
    const sheet = (document.querySelector("style") as HTMLStyleElement).sheet!;
    const rules = sheet.cssRules;
    const div = window.getComputedStyle(document.querySelector("div")!);
    const p = window.getComputedStyle(document.querySelector("p")!);
    // A `;` inside an attribute selector doesn't start a declaration.
    expect(div.color).toBe("rgb(255, 0, 0)");
    expect(rules[0].cssText).toBe('[data-x="a;resize: both"] { color: red; }');
    // Conditions on carried properties hold when the value is valid.
    expect(p.color).toBe("rgb(255, 0, 0)");
    expect(p.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect((rules[1] as unknown as { conditionText: string }).conditionText).toBe(
      "(resize: both) and (scroll-margin: 1px 2px)"
    );
    // Invalid values are dropped, and keywords are normalized.
    expect(rules[3].cssText).toBe("div { scroll-snap-type: x mandatory; resize: vertical; }");
    expect([div.getPropertyValue("scroll-snap-type"), div.getPropertyValue("resize")]).toEqual([
      "x mandatory",
      "vertical"
    ]);
    expect(window.CSS.supports("scroll-snap-type", "banana")).toBe(false);
    expect(window.CSS.supports("(resize: both)")).toBe(true);
    const element = document.createElement("div");
    element.style.cssText = "scroll-snap-type: y proximity; scrollbar-gutter: wat; resize: auto";
    expect(element.style.cssText).toBe("scroll-snap-type: y; resize: auto;");
    // Chromium's UA sheet gives textareas `resize: auto`, which computes to `both`.
    const textarea = window.getComputedStyle(document.querySelector("textarea")!);
    expect(textarea.getPropertyValue("resize")).toBe("both");
  });

  it("carry logical scroll-margin and scroll-padding sides as Chromium cascades them", () => {
    // Expected values measured in Chromium 158.
    const window = new Window(
      `<style>#x1 { scroll-margin-top: 7px } .a { scroll-margin-block-start: 5px; scroll-padding-inline: 1em auto }` +
        ` #x3 { scroll-margin-block-start: 3px } .b { scroll-margin-top: 4px }` +
        ` .c { scroll-margin: 1px; scroll-margin-inline-start: 6px } .v { writing-mode: vertical-rl; direction: rtl }</style>` +
        `<div id=x1 class=a></div><div id=x2 class="a c"></div><div id=x3 class=b></div><div id=x4></div><div id=v class=v></div>`
    );
    const { document } = window;
    const sides = (id: string) => {
      const style = window.getComputedStyle(document.getElementById(id)!);
      return [
        "scroll-margin-top",
        "scroll-margin-block-start",
        "scroll-margin-left",
        "scroll-padding-inline-start",
        "scroll-margin"
      ].map((name) => style.getPropertyValue(name));
    };
    // The later declaration in the cascade wins, whether physical or logical.
    expect(sides("x1")).toEqual(["7px", "7px", "0px", "16px", "7px 0px 0px"]);
    expect(sides("x2")).toEqual(["1px", "1px", "6px", "16px", "1px 1px 1px 6px"]);
    expect(sides("x3")).toEqual(["3px", "3px", "0px", "auto", "3px 0px 0px"]);
    const sheet = (document.querySelector("style") as HTMLStyleElement).sheet!;
    expect(sheet.cssRules[1].cssText).toBe(
      ".a { scroll-margin-block-start: 5px; scroll-padding-inline: 1em auto; }"
    );

    const style = (document.getElementById("x4") as HTMLElement).style;
    style.cssText =
      "scroll-margin-block-start: 5px; scroll-margin-top: 7px; scroll-margin-inline: 2px";
    expect(style.cssText).toBe(
      "scroll-margin-block-start: 5px; scroll-margin-top: 7px; scroll-margin-inline: 2px;"
    );
    expect(Array.from({ length: style.length }, (_, i) => style.item(i))).toEqual([
      "scroll-margin-block-start",
      "scroll-margin-top",
      "scroll-margin-inline-start",
      "scroll-margin-inline-end"
    ]);
    expect(style.removeProperty("scroll-margin-top")).toBe("7px");
    expect(sides("x4")[0]).toBe("5px");
    style.setProperty("scroll-margin-top", "9px");
    expect(sides("x4")[0]).toBe("9px");
    expect(style.removeProperty("scroll-margin-block-start")).toBe("5px");
    expect(style.cssText).toBe("scroll-margin-inline: 2px; scroll-margin-top: 9px;");
    expect([
      window.CSS.supports("scroll-margin-block-start", "1px"),
      window.CSS.supports("scroll-padding-inline", "1px 2px 3px"),
      window.CSS.supports("scroll-margin-inline: 1em")
    ]).toEqual([true, false, true]);

    // Logical sides map to physical ones by the writing mode.
    const vertical = (document.getElementById("v") as HTMLElement).style;
    vertical.cssText =
      "scroll-margin-block-start: 5px; scroll-padding-inline: 1px 2px; scroll-margin-top: 7px";
    const computed = window.getComputedStyle(document.getElementById("v")!);
    expect(
      ["scroll-margin", "scroll-margin-block-start", "scroll-padding", "scroll-padding-inline"].map(
        (name) => computed.getPropertyValue(name)
      )
    ).toEqual(["7px 5px 0px 0px", "5px", "2px auto 1px", "1px 2px"]);
  });

  it("compute -webkit-text-stroke-width keywords as Chromium", () => {
    const window = new Window("<div></div>");
    const div = window.document.querySelector("div")!;
    const widths = ["thin", "medium", "thick", "2px"].map((width) => {
      div.style.setProperty("-webkit-text-stroke-width", width);
      return [
        div.style.getPropertyValue("-webkit-text-stroke-width"),
        window.getComputedStyle(div).getPropertyValue("-webkit-text-stroke-width")
      ];
    });
    expect(widths).toEqual([
      ["thin", "0.333333px"],
      ["medium", "1px"],
      ["thick", "1.66667px"],
      ["2px", "2px"]
    ]);
  });

  it("serialize transform matrices as Chromium", () => {
    const window = new Window(
      `<div></div><svg width=200 height=100 viewBox="0 0 50 50"><rect width=10 height=10 style="transform: translate(50%, 10%)"/>` +
        `<g style="transform: translate(50%, 10%)"><svg><rect style="transform: translateX(10%)"/></svg></g>` +
        `<rect style="display: none; transform: translate(50%, 10%)"/></svg>` +
        `<svg width=200 height=100 viewBox="0 0 -5 50"><rect style="transform: translate(50%, 10%)"/></svg>`
    );
    const { document } = window;
    const div = document.querySelector("div")!;
    const transforms = [
      "rotate(90deg)",
      "rotate(-0.25turn)",
      "rotateY(180deg)",
      "rotate3d(1, 1, 0, 90deg)",
      "rotate(1e-7deg)",
      "translate(1234567px, 0.00001234px)"
    ].map((transform) => {
      div.style.transform = transform;
      return window.getComputedStyle(div).transform;
    });
    // Exact quarter turns, and C's %.6g (Chromium 158).
    expect(transforms).toEqual([
      "matrix(0, 1, -1, 0, 0, 0)",
      "matrix(0, -1, 1, 0, 0, 0)",
      "matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)",
      "matrix3d(0.5, 0.5, -0.707107, 0, 0.5, 0.5, 0.707107, 0, 0.707107, -0.707107, 0, 0, 0, 0, 0, 1)",
      "matrix(1, 1.74533e-09, -1.74533e-09, 1, 0, 0)",
      "matrix(1, 0, 0, 1, 1.23457e+06, 1.234e-05)"
    ]);
    // Inside SVG, percentages resolve against the nearest viewport's view box: its
    // viewBox, else its size (a nested <svg> is 100% of its own viewport).
    expect(
      [...document.querySelectorAll("svg *")].map(
        (element) => `${element.localName} ${window.getComputedStyle(element).transform}`
      )
    ).toEqual([
      "rect matrix(1, 0, 0, 1, 25, 5)",
      "g matrix(1, 0, 0, 1, 25, 5)",
      "svg none",
      "rect matrix(1, 0, 0, 1, 5, 0)",
      "rect none",
      "rect matrix(1, 0, 0, 1, 100, 10)"
    ]);
  });

  it("follow the disabled flag of a sheet and its style element", () => {
    const { window, style, color } = setup();
    expect(color()).toBe("rgb(255, 0, 0)");
    style.sheet!.disabled = true;
    expect(color()).toBe("rgb(0, 0, 0)");
    style.sheet!.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");
    style.disabled = true;
    expect(style.sheet!.disabled).toBe(true);
    expect(color()).toBe("rgb(0, 0, 0)");
    style.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");

    const adopted = new window.CSSStyleSheet();
    adopted.replaceSync("#box { color: blue; }");
    window.document.adoptedStyleSheets = [adopted];
    expect(color()).toBe("rgb(0, 0, 255)");
    adopted.disabled = true;
    expect(color()).toBe("rgb(255, 0, 0)");
    adopted.disabled = false;
    expect(color()).toBe("rgb(0, 0, 255)");

    // Without a sheet, a style element is not disabled and ignores the setter.
    const detached = window.document.createElement("style") as HTMLStyleElement;
    detached.disabled = true;
    expect(detached.disabled).toBe(false);
  });

  it("follow media lists from the media attribute and the sheet", () => {
    const { window, style, color } = setup();
    style.media = "print";
    expect(style.sheet!.media.mediaText).toBe("print");
    expect(color()).toBe("rgb(0, 0, 0)");
    style.media = "screen";
    expect(color()).toBe("rgb(255, 0, 0)");
    style.media = "(max-width: 500px)";
    expect(color()).toBe("rgb(0, 0, 0)");
    window.resizeTo(400, 300);
    expect(color()).toBe("rgb(255, 0, 0)");
    style.removeAttribute("media");
    expect(style.sheet!.media.mediaText).toBe("");
    style.sheet!.media.mediaText = "print";
    expect(color()).toBe("rgb(0, 0, 0)");
    style.sheet!.media.deleteMedium("print");
    expect(color()).toBe("rgb(255, 0, 0)");

    const constructed = new window.CSSStyleSheet({ media: "print" });
    expect(constructed.media.mediaText).toBe("print");
  });

  it("apply titled sheets of the preferred set only", () => {
    const { window, style, color } = setup();
    style.title = "preferred";
    expect(style.sheet!.title).toBe("preferred");
    const alternate = window.document.createElement("style") as HTMLStyleElement;
    alternate.title = "alternate";
    alternate.textContent = "#box { color: blue; }";
    window.document.head.append(alternate);
    expect(color()).toBe("rgb(255, 0, 0)");
    const persistent = window.document.createElement("style") as HTMLStyleElement;
    persistent.textContent = "#box { background-color: green; }";
    window.document.head.append(persistent);
    expect(window.getComputedStyle(window.document.getElementById("box")!).backgroundColor).toBe(
      "rgb(0, 128, 0)"
    );
    alternate.title = "preferred";
    expect(color()).toBe("rgb(0, 0, 255)");
    // The preferred name stays once set.
    style.remove();
    alternate.title = "other";
    expect(color()).toBe("rgb(0, 0, 0)");
  });

  it("take the preferred set from the first titled sheet added, not tree order", () => {
    const window = new Window("<div id=box></div>");
    const { head } = window.document;
    const titled = (title: string, css: string) => {
      const style = window.document.createElement("style") as HTMLStyleElement;
      style.title = title;
      style.textContent = css;
      return style;
    };
    const preferred = titled("preferred", "#box { color: green; }");
    head.prepend(preferred);
    head.prepend(titled("not preferred", "#box { color: red; }"));
    expect(preferred.sheet!.ownerNode).toBe(preferred);
    expect(window.getComputedStyle(window.document.getElementById("box")!).color).toBe(
      "rgb(0, 128, 0)"
    );
  });

  // Duplicates are legal; the debug binding used to abort on a Stylo assertion here.
  it("apply a sheet adopted more than once at its last position", () => {
    const window = new Window("<div id=box></div>");
    const { document } = window;
    const box = document.getElementById("box")!;
    const red = new window.CSSStyleSheet();
    red.replaceSync("#box { color: red; }");
    const blue = new window.CSSStyleSheet();
    blue.replaceSync("#box { color: blue; }");
    document.adoptedStyleSheets = [red, blue, red];
    expect(document.adoptedStyleSheets).toEqual([red, blue, red]);
    expect(window.getComputedStyle(box).color).toBe("rgb(255, 0, 0)");
    document.adoptedStyleSheets = [blue, red, blue];
    expect(window.getComputedStyle(box).color).toBe("rgb(0, 0, 255)");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, red];
    expect(window.getComputedStyle(box).color).toBe("rgb(255, 0, 0)");

    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<span id=box></span>";
    root.adoptedStyleSheets = [red, blue, red, red];
    expect(window.getComputedStyle(root.getElementById("box")!).color).toBe("rgb(255, 0, 0)");
  });

  // Chromium's adoptedStyleSheets is an ObservableArray: changing it in place restyles.
  it("restyle when adoptedStyleSheets changes in place", () => {
    const window = new Window("<div id=box></div>");
    const { document } = window;
    const red = new window.CSSStyleSheet();
    red.replaceSync("#box { color: red; }");
    const blue = new window.CSSStyleSheet();
    blue.replaceSync("#box { color: blue; }");
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<span id=box></span>";
    for (const [owner, box] of [
      [document, document.getElementById("box")!],
      [root, root.getElementById("box")!]
    ] as const) {
      const color = () => window.getComputedStyle(box).color;
      const list = owner.adoptedStyleSheets;
      expect(owner.adoptedStyleSheets).toBe(list);
      expect(Array.isArray(list)).toBe(true);
      expect(color()).toBe("rgb(0, 0, 0)");
      list.push(red);
      expect(color()).toBe("rgb(255, 0, 0)");
      list.push(blue);
      expect(color()).toBe("rgb(0, 0, 255)");
      list.pop();
      expect(color()).toBe("rgb(255, 0, 0)");
      list.splice(0, 1, blue);
      expect(color()).toBe("rgb(0, 0, 255)");
      list[1] = red;
      expect(color()).toBe("rgb(255, 0, 0)");
      list.length = 1;
      expect(color()).toBe("rgb(0, 0, 255)");
      list.unshift(red);
      list.reverse();
      expect(color()).toBe("rgb(255, 0, 0)");
      expect(Reflect.deleteProperty(list, "0")).toBe(false);
      expect(Reflect.deleteProperty(list, "1")).toBe(true);
      expect([...list]).toEqual([blue]);
      list.shift();
      expect(color()).toBe("rgb(0, 0, 0)");
      // Assigning keeps the same array.
      owner.adoptedStyleSheets = [red];
      expect(list).toEqual([red]);
      expect(color()).toBe("rgb(255, 0, 0)");
      owner.adoptedStyleSheets = [];
    }
  });

  it("check what adoptedStyleSheets is given as Chromium does", () => {
    const window = new Window("<style>#box { color: red; }</style><div id=box></div>");
    const { document } = window;
    const sheet = new window.CSSStyleSheet();
    const owned = (document.querySelector("style") as unknown as { sheet: typeof sheet }).sheet;
    const list = document.adoptedStyleSheets;
    expect(() => list.push({} as never)).toThrow(TypeError);
    expect(() => {
      list[0] = null as never;
    }).toThrow(TypeError);
    expect(() => list.push(owned)).toThrow(expect.objectContaining({ name: "NotAllowedError" }));
    expect(() => {
      document.adoptedStyleSheets = [sheet, owned];
    }).toThrow(expect.objectContaining({ name: "NotAllowedError" }));
    expect(() => {
      document.adoptedStyleSheets = null as never;
    }).toThrow(TypeError);
    expect(list).toHaveLength(0);
    // Indices past the end and a longer length are refused rather than leaving holes.
    expect(Reflect.set(list, "1", sheet)).toBe(false);
    expect(Reflect.set(list, "length", 2)).toBe(false);
    expect(() => {
      list.length = 1.5;
    }).toThrow(RangeError);
    expect(Object.isExtensible(list)).toBe(true);
    expect(Reflect.preventExtensions(list)).toBe(false);
    list.push(sheet);
    expect(list).toHaveLength(1);

    // An Array.prototype setter never sees the backing list.
    let seen: unknown = null;
    Object.defineProperty(Array.prototype, "1", {
      configurable: true,
      set(this: unknown) {
        seen = this;
      }
    });
    try {
      document.adoptedStyleSheets = [sheet, new window.CSSStyleSheet()];
      list.push(new window.CSSStyleSheet());
    } finally {
      delete (Array.prototype as unknown as Record<string, unknown>)["1"];
    }
    expect(seen).toBeNull();
    expect(list).toHaveLength(3);
  });
});

describe("<link rel=stylesheet>", () => {
  const css = (text: string) => `data:text/css,${encodeURIComponent(text)}`;
  const setup = () => {
    const window = new Window("<!DOCTYPE html><div id=box></div>");
    const box = window.document.getElementById("box")!;
    const link = window.document.createElement("link") as HTMLLinkElement;
    link.rel = "stylesheet";
    const color = () => window.getComputedStyle(box).color;
    const events: string[] = [];
    link.onload = () => events.push("load");
    link.onerror = () => events.push("error");
    const task = () => new Promise((resolve) => window.setTimeout(resolve, 0));
    return { window, link, color, events, task };
  };

  it("loads a data: URL sheet that joins document.styleSheets, then fires load", async () => {
    const { window, link, color, events, task } = setup();
    link.href = css("#box { color: red; }");
    expect(link.sheet).toBe(null);
    window.document.head.append(link);
    const sheet = link.sheet!;
    expect(sheet.ownerNode).toBe(link);
    expect(sheet.href).toBe(link.href);
    expect([...sheet.cssRules].map((rule) => rule.cssText)).toEqual(["#box { color: red; }"]);
    expect([...window.document.styleSheets]).toEqual([sheet]);
    expect(color()).toBe("rgb(255, 0, 0)");
    expect(events).toEqual([]);
    await task();
    expect(events).toEqual(["load"]);

    link.href = `data:text/css;base64,${Buffer.from("#box { color: blue; }").toString("base64")}`;
    expect(color()).toBe("rgb(0, 0, 255)");
    expect(link.sheet).not.toBe(sheet);
    expect(sheet.ownerNode).toBe(null);
    await task();
    expect(events).toEqual(["load", "load"]);

    link.remove();
    expect(link.sheet).toBe(null);
    expect(window.document.styleSheets).toHaveLength(0);
    expect(color()).toBe("rgb(0, 0, 0)");
  });

  it("loads from the initial markup and in shadow trees", async () => {
    const window = new Window(
      `<!DOCTYPE html><link rel=stylesheet href="${css("#box { color: green; }")}"><div id=box></div>`
    );
    const box = window.document.getElementById("box")!;
    expect(window.getComputedStyle(box).color).toBe("rgb(0, 128, 0)");
    const link = window.document.querySelector("link")!;
    const loaded = new Promise((resolve) => link.addEventListener("load", resolve));
    await loaded;

    const host = window.document.createElement("div");
    window.document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<link rel=stylesheet href="${css("span { color: blue; }")}"><span></span>`;
    expect(window.getComputedStyle(root.querySelector("span")!).color).toBe("rgb(0, 0, 255)");
  });

  it("fires error without a sheet for resources it can't read", async () => {
    const { window, link, color, events, task } = setup();
    link.href = "https://example.com/style.css";
    window.document.head.append(link);
    expect(link.sheet).toBe(null);
    await task();
    expect(events).toEqual(["error"]);
    // As in Chromium's no-quirks mode, a resource that isn't text/css is refused.
    link.href = "data:,%23box%20%7B%20color%3A%20red%3B%20%7D";
    expect(link.sheet).toBe(null);
    expect(color()).toBe("rgb(0, 0, 0)");
    await task();
    expect(events).toEqual(["error", "error"]);
  });

  it("follows rel, type, media, title and disabled", async () => {
    const { window, link, color, task } = setup();
    link.href = css("#box { color: red; }");
    link.rel = "icon";
    window.document.head.append(link);
    expect(link.sheet).toBe(null);
    link.rel = "Stylesheet";
    expect(color()).toBe("rgb(255, 0, 0)");
    link.type = "text/plain";
    expect(link.sheet).toBe(null);
    link.type = "text/css";
    link.media = "print";
    expect(link.sheet!.media.mediaText).toBe("print");
    expect(color()).toBe("rgb(0, 0, 0)");
    link.removeAttribute("media");
    expect(color()).toBe("rgb(255, 0, 0)");

    expect(link.disabled).toBe(false);
    link.disabled = true;
    expect(link.hasAttribute("disabled")).toBe(true);
    expect(link.sheet!.disabled).toBe(true);
    expect(color()).toBe("rgb(0, 0, 0)");
    link.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");

    // An alternate sheet needs a title and starts disabled.
    link.rel = "alternate stylesheet";
    expect(link.sheet).toBe(null);
    link.title = "alt";
    expect(link.sheet!.disabled).toBe(true);
    expect(link.sheet!.title).toBe("alt");
    expect(color()).toBe("rgb(0, 0, 0)");
    link.sheet!.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");
    await task();
  });

  it("doesn't load without a browsing context or when CSS file loading is disabled", async () => {
    const window = new Window({
      html: "<!DOCTYPE html>",
      settings: { disableCSSFileLoading: true, handleDisabledFileLoadingAsSuccess: true }
    });
    const link = window.document.createElement("link") as HTMLLinkElement;
    link.rel = "stylesheet";
    link.href = css("div { color: red; }");
    const events: string[] = [];
    link.onload = () => events.push("load");
    window.document.head.append(link);
    expect(link.sheet).toBe(null);
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(events).toEqual(["load"]);

    const inert = window.document.implementation.createHTMLDocument("");
    const other = inert.createElement("link") as HTMLLinkElement;
    other.rel = "stylesheet";
    other.href = css("div { color: red; }");
    inert.head.append(other);
    expect(other.sheet).toBe(null);
  });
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

describe("form controls as in Chromium", () => {
  it("validates, labels and selects as the HTML Standard does", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<form id=f><input id=d type=date min=2020-01-02 value=2020-01-01>` +
      `<fieldset disabled><input id=x required></fieldset>` +
      `<select id=s><option>a</option><option selected>b</option><option selected>c</option></select>` +
      `<option id=o> a \n b </option><output id=out>5</output></form>` +
      `<svg><a id=svga></a></svg><label for=""><input id=unlabeled></label>`;
    const date = document.getElementById("d") as HTMLInputElement;
    expect(date.validity?.rangeUnderflow).toBe(true);
    expect((document.getElementById("x") as HTMLInputElement).willValidate).toBe(false);
    const select = document.getElementById("s") as HTMLSelectElement;
    expect(select.value).toBe("b");
    expect(select.selectedOptions).toBe(select.selectedOptions);
    expect((document.getElementById("o") as HTMLOptionElement).text).toBe("a b");
    expect(document.getElementById("svga")!.tagName).toBe("a");
    const input = document.getElementById("unlabeled") as HTMLInputElement;
    expect(input.labels).toHaveLength(0);
    const output = document.getElementById("out") as HTMLOutputElement;
    output.value = "6";
    (document.getElementById("f") as HTMLFormElement).reset();
    expect(output.value).toBe("5");
    // Chromium's English validation messages, and none for a barred control.
    const required = document.createElement("input") as HTMLInputElement;
    required.required = true;
    expect(required.validationMessage).toBe("Please fill out this field.");
    required.disabled = true;
    expect(required.validationMessage).toBe("");
    const email = document.createElement("input");
    email.type = "email";
    email.value = "user";
    expect(email.validationMessage).toBe(
      "Please include an '@' in the email address. 'user' is missing an '@'."
    );
    expect(date.validationMessage).toBe("Value must be 2020-01-02 or later.");
    // A clone starts with its selection at the start, so select() changes it.
    const text = document.createElement("input");
    text.value = "abc";
    expect(text.selectionStart).toBe(3);
    expect((text.cloneNode() as HTMLInputElement).selectionStart).toBe(0);
  });

  it("exposes HTMLElement's IDL attributes as Chromium 158 does", () => {
    const { document } = new Window();
    document.body.innerHTML =
      '<div translate="no" spellcheck="false"><span></span></div><img><a href="x"></a><a></a>';
    const [div, span, img, link, anchor] = [
      ...document.body.querySelectorAll("div, span, img, a")
    ] as HTMLElement[];
    expect([div.translate, span.translate, img.translate]).toEqual([false, false, true]);
    span.translate = true;
    expect(span.getAttribute("translate")).toBe("yes");
    expect([div.draggable, img.draggable, link.draggable, anchor.draggable]).toEqual([
      false,
      true,
      true,
      false
    ]);
    expect([span.spellcheck, img.spellcheck]).toEqual([false, true]);
    div.setAttribute("dir", "RTL");
    div.setAttribute("enterkeyhint", "x");
    expect([div.dir, div.enterKeyHint, div.inputMode]).toEqual(["rtl", "", ""]);
    const email = document.createElement("input");
    email.type = "email";
    expect([div.autocorrect, email.autocorrect, div.writingSuggestions]).toEqual([
      true,
      false,
      "true"
    ]);
    anchor.outerText = "a\nb";
    expect(document.body.innerHTML.endsWith('<a href="x"></a>a<br>b')).toBe(true);
  });

  it("reflects obsolete presentational attributes and their element interfaces", () => {
    const window = new Window();
    const { document } = window;
    const table = document.createElement("table") as HTMLTableElement & Record<string, unknown>;
    table.border = "1";
    table.cellPadding = null;
    expect([table.getAttribute("border"), table.getAttribute("cellpadding")]).toEqual(["1", ""]);
    const col = document.createElement("col") as HTMLElement & { span: number; ch: string };
    col.setAttribute("span", "2147483648");
    col.setAttribute("char", ".");
    expect([col.span, col.ch]).toEqual([1000, "."]);
    const cell = document.createElement("td") as HTMLElement & { rowSpan: number; noWrap: boolean };
    cell.setAttribute("rowspan", "0");
    cell.noWrap = true;
    expect([cell.rowSpan, cell.hasAttribute("nowrap")]).toEqual([0, true]);
    expect(document.createElement("marquee")).toBeInstanceOf(window.HTMLMarqueeElement);
    expect(document.createElement("frame")).toBeInstanceOf(window.HTMLFrameElement);
    expect(
      (document.createElement("marquee") as unknown as { scrollAmount: number }).scrollAmount
    ).toBe(6);
    document.body.setAttribute("bgcolor", "red");
    expect((document as unknown as { bgColor: string }).bgColor).toBe("red");
    expect(window.HTMLMediaElement.HAVE_ENOUGH_DATA).toBe(4);
    expect(document.createElement("li").tabIndex).toBe(-1);
    // Reflected attributes are enumerable, as Web IDL attributes are.
    const keys: string[] = [];
    for (const key in document.createElement("table")) keys.push(key);
    expect(keys).toEqual(expect.arrayContaining(["align", "bgColor", "translate", "draggable"]));
  });

  it("gives SVG elements Chromium 158's interfaces and members", () => {
    const window = new Window();
    const { document } = window;
    const svg = (name: string) => document.createElementNS("http://www.w3.org/2000/svg", name);
    const g = svg("g");
    expect(g).toBeInstanceOf(window.SVGGElement);
    expect(Object.getPrototypeOf(window.SVGGElement.prototype)).toBe(
      window.SVGGraphicsElement.prototype
    );
    expect(["getBBox" in g, "x" in g, "transform" in g]).toEqual([true, false, true]);
    const rect = svg("rect");
    expect(rect).toBeInstanceOf(window.SVGGeometryElement);
    expect(["x" in rect, "getTotalLength" in rect, "cx" in rect]).toEqual([true, true, false]);
    expect(svg("clipPath")).toBeInstanceOf(window.SVGClipPathElement);
    // The parser adjusts the case of SVG names such as linearGradient.
    document.body.innerHTML = "<svg><linearGradient></linearGradient></svg>";
    expect(document.body.querySelector("svg")!.firstChild).toBeInstanceOf(
      window.SVGLinearGradientElement
    );
    expect(svg("tspan")).toBeInstanceOf(window.SVGTextPositioningElement);
    expect(svg("unknown").constructor).toBe(window.SVGElement);
    expect(
      (svg("feBlend") as unknown as { SVG_FEBLEND_MODE_SCREEN: number }).SVG_FEBLEND_MODE_SCREEN
    ).toBe(3);
    expect(Object.hasOwn(window.SVGElement, "SVG_FEBLEND_MODE_SCREEN")).toBe(false);
    expect(window.SVGUnitTypes.SVG_UNIT_TYPE_OBJECTBOUNDINGBOX).toBe(2);
    const a = svg("a") as unknown as Element & { target: { baseVal: string }; rel: string };
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener");
    expect([a.target.baseVal, a.rel]).toEqual(["_blank", "noopener"]);
    const outer = svg("svg");
    const inner = svg("svg");
    outer.append(inner);
    inner.append(rect);
    const viewports = rect as unknown as {
      nearestViewportElement: Element | null;
      farthestViewportElement: Element | null;
    };
    expect([viewports.nearestViewportElement, viewports.farthestViewportElement]).toEqual([
      inner,
      outer
    ]);
    const animate = svg("animate") as unknown as Element & { getSimpleDuration(): number };
    animate.setAttribute("dur", "500ms");
    expect(animate.getSimpleDuration()).toBe(0.5);
  });
});
