import { describe, expect, it } from "vite-plus/test";
import { Element, HTMLAnchorElement, HTMLElement, Window } from "../index.js";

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
  // Chromium's answers; nothing is selected or focused, so execCommand() returns false.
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

it("wraps parsed body content from the native core", () => {
  const window = new Window("<main id='app'><p>Hello <b>DOM</b></p></main>");

  const app = window.document.getElementById("app");

  expect(app).toBeInstanceOf(HTMLElement);
  expect(app?.nodeName).toBe("MAIN");
  expect(app?.textContent).toBe("Hello DOM");
  expect(window.document.body.innerHTML).toBe('<main id="app"><p>Hello <b>DOM</b></p></main>');
});

it("preserves wrapper identity for repeated queries", () => {
  const window = new Window("<button id='save'>Save</button>");

  expect(window.document.querySelector("#save")).toBe(window.document.getElementById("save"));
});

it("clones documents shallowly without children and deeply with all of them", () => {
  const window = new Window("<!doctype html><!--note--><html><body><p id=x>hi</p></body></html>");
  const shallow = window.document.cloneNode(false);
  expect(shallow.childNodes).toHaveLength(0);
  expect(shallow.documentElement).toBeNull();
  expect(shallow.contentType).toBe("text/html");
  // A shallow clone takes its own document element.
  shallow.appendChild(shallow.createElement("html"));
  expect(shallow.documentElement?.localName).toBe("html");

  const deep = window.document.cloneNode(true);
  expect(Array.from(deep.childNodes, (node) => node.nodeName)).toEqual([
    "html",
    "#comment",
    "HTML"
  ]);
  expect(deep.getElementById("x")?.textContent).toBe("hi");

  // createDocument() with an empty name has no document element until one
  // is appended.
  const xml = window.document.implementation.createDocument(null, "", null);
  expect(xml.childNodes).toHaveLength(0);
  xml.appendChild(xml.createElementNS(null, "root"));
  expect(xml.documentElement?.localName).toBe("root");
  expect(xml.cloneNode(true).documentElement?.localName).toBe("root");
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

describe("document.title, head and body (HTML, as Chromium)", () => {
  it("reads the first HTML title anywhere, collapsing ASCII whitespace, without markup", () => {
    const parsed = new Window({
      html: "<!DOCTYPE html><html><head><title>a <b>x</b> c</title></head><body></body></html>"
    }).document;
    expect(parsed.title).toBe("a <b>x</b> c");
    const { document } = new Window({
      html: "<!DOCTYPE html><html><head></head><body></body></html>"
    });
    const inBody = document.createElement("title");
    inBody.textContent = "in body";
    document.body.appendChild(inBody);
    expect(document.title).toBe("in body");
    document.title = " a \t b\n\n c ";
    expect(document.title).toBe("a b c");
    inBody.textContent = "x  y 　z ";
    expect(document.title).toBe("x y 　z ");
    inBody.textContent = "<b>x</b>y";
    expect(document.title).toBe("<b>x</b>y");
    inBody.innerHTML = "a &amp; b";
    expect([inBody.textContent, document.title]).toEqual(["a & b", "a & b"]);
  });

  it("returns an empty title without a head or root, and sets none without a head", () => {
    const { document } = new Window({
      html: "<!DOCTYPE html><html><head></head><body></body></html>"
    });
    document.head.remove();
    document.title = "x";
    expect([document.title, document.querySelectorAll("title").length]).toEqual(["", 0]);
    document.documentElement.remove();
    expect(document.title).toBe("");
    const svg = document.implementation.createDocument("http://www.w3.org/2000/svg", "svg");
    svg.title = "hello";
    expect([svg.title, (svg.documentElement.firstChild as Element | null)?.namespaceURI]).toEqual([
      "hello",
      "http://www.w3.org/2000/svg"
    ]);
  });

  it("sets the body, replacing the current one or appending to the html element", () => {
    const { document } = new Window({
      html: "<!DOCTYPE html><html><head></head><body></body></html>"
    });
    const body = document.createElement("body");
    document.body = body;
    expect([document.body === body, document.querySelectorAll("body").length]).toEqual([true, 1]);
    const frameset = document.createElement("frameset");
    document.body = frameset;
    expect(document.body).toBe(frameset);
    document.body.remove();
    const appended = document.createElement("body");
    document.body = appended;
    expect(appended.parentNode).toBe(document.documentElement);
    const hierarchy = expect.objectContaining({ name: "HierarchyRequestError" });
    expect(() => {
      document.body = document.createElement("div");
    }).toThrow(hierarchy);
    expect(() => {
      document.body = null as unknown as HTMLElement;
    }).toThrow(hierarchy);
    document.documentElement.remove();
    expect(() => {
      document.body = document.createElement("body");
    }).toThrow(hierarchy);
  });

  it("finds head and body only as HTML elements in an HTML html element", () => {
    const { document } = new Window({
      html: "<!DOCTYPE html><html><head></head><body></body></html>"
    });
    const head = document.head;
    const body = document.body;
    const svgNs = "http://www.w3.org/2000/svg";
    document.documentElement.insertBefore(document.createElementNS(svgNs, "head"), head);
    document.documentElement.insertBefore(document.createElementNS(svgNs, "body"), body);
    expect([document.head === head, document.body === body]).toEqual([true, true]);
    const xhtml = document.implementation.createDocument(
      "http://www.w3.org/1999/xhtml",
      "html",
      null
    );
    expect([xhtml.body, xhtml.head]).toEqual([null, null]);
    const added = xhtml.createElementNS("http://www.w3.org/1999/xhtml", "body");
    xhtml.documentElement.appendChild(added);
    expect(xhtml.body).toBe(added);
    const xml = document.implementation.createDocument(null, "root", null);
    expect([xml.body, xml.head]).toEqual([null, null]);
  });
});

it("has anchors, embeds, plugins, applets and the other Document members Chromium has", () => {
  const { document } = new Window({
    html: "<!DOCTYPE html><html><head></head><body></body></html>"
  });
  document.body.innerHTML =
    "<a href=x name=an>1</a><a name=bn>2</a><a href=z>3</a><area href=y><embed><embed name=e>";
  expect(document.anchors.length).toBe(2);
  expect(document.anchors).toBe(document.anchors);
  expect([document.embeds.length, document.plugins === document.embeds]).toEqual([2, true]);
  expect(document.applets.length).toBe(0);
  document.body.append(document.createElement("embed"));
  expect(document.plugins.length).toBe(3);
  expect(document.lastModified).toMatch(/^\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d$/);
  expect([document.fullscreenElement, document.pictureInPictureElement]).toEqual([null, null]);
  expect([document.rootElement, document.xmlEncoding, document.xmlStandalone]).toEqual([
    null,
    null,
    false
  ]);
  expect([document.wasDiscarded, document.prerendering]).toEqual([false, false]);
  const svg = document.implementation.createDocument("http://www.w3.org/2000/svg", "svg");
  expect(svg.rootElement).toBe(svg.documentElement);
});

it("gives DOMParser and created documents no browsing context, as Chromium", () => {
  const window = new Window({ html: "<!DOCTYPE html><body></body>", url: "http://localhost/" });
  const parsed = new window.DOMParser().parseFromString("<p id=parsedOnly>x", "text/html");
  expect(parsed.defaultView).toBeNull();
  expect(parsed.getElementById("parsedOnly")!.ownerDocument!.defaultView).toBeNull();
  expect([parsed.hasFocus(), parsed.readyState, parsed.visibilityState]).toEqual([
    false,
    "complete",
    "hidden"
  ]);
  expect(parsed.getSelection()).toBeNull();
  expect(parsed.URL).toBe("http://localhost/");
  // Its ids don't become the window's named properties.
  expect("parsedOnly" in window).toBe(false);
  const created = window.document.implementation.createHTMLDocument("t");
  expect([created.defaultView, created.readyState, created.URL]).toEqual([
    null,
    "complete",
    "about:blank"
  ]);
  expect(created.location).toBeNull();
  const constructed = new window.Document();
  expect([constructed.URL, constructed.readyState]).toEqual(["about:blank", "complete"]);
  const clone = window.document.cloneNode(true);
  expect([clone.defaultView, clone.URL, clone.readyState]).toEqual([
    null,
    "http://localhost/",
    "complete"
  ]);
  const xml = new window.DOMParser().parseFromString("<r><a/></r>", "application/xml");
  expect([xml.documentElement.nodeName, xml.defaultView]).toEqual(["r", null]);
});

it("uppercases only ASCII letters in tag names and validates doctype names", () => {
  const { document } = new Window({ html: "<!DOCTYPE html><body><bé></bé></body>" });
  const created = document.createElement("Aéſ");
  expect([created.tagName, created.localName]).toEqual(["Aéſ", "aéſ"]);
  const namespaced = document.createElementNS("http://www.w3.org/1999/xhtml", "xé");
  expect(namespaced.tagName).toBe("Xé");
  expect(document.body.firstElementChild!.tagName).toBe("Bé");
  const invalid = expect.objectContaining({ name: "InvalidCharacterError" });
  const { implementation } = document;
  expect(() => implementation.createDocumentType("a b", "", "")).toThrow(invalid);
  expect(() => implementation.createDocumentType("a>b", "", "")).toThrow(invalid);
  expect(implementation.createDocumentType("1a", "", "").name).toBe("1a");
  expect(implementation.createDocumentType("", "", "").name).toBe("");
  expect(() =>
    (implementation.createDocumentType as unknown as (name: string) => unknown)("html")
  ).toThrow(expect.objectContaining({ name: "TypeError" }));
});

it("makes elements outside HTML, SVG and MathML plain Elements", () => {
  const { document } = new Window({ html: "<!DOCTYPE html><body></body>" });
  for (const element of [
    document.createElementNS("urn:x", "div"),
    document.createElementNS(null, "div"),
    document.implementation.createDocument(null, "root", null).createElement("item")
  ]) {
    expect(Object.getPrototypeOf(element)).toBe(Element.prototype);
    expect(element instanceof HTMLElement).toBe(false);
    expect(Object.prototype.toString.call(element)).toBe("[object Element]");
  }
  const xml = new new Window().DOMParser().parseFromString("<r><c/></r>", "application/xml");
  expect(Object.getPrototypeOf(xml.documentElement.firstElementChild)).toBe(Element.prototype);
});
