import { expect, it } from "vite-plus/test";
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
