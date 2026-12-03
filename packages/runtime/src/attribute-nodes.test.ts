import { expect, it } from "vite-plus/test";
import { Attr, Element, NamedNodeMap, Window } from "./index.js";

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
  expect(element.attributes.getNamedItemNS("urn:test", "key")?.ownerDocument).toBe(window.document);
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
  expect(Array.from(svgWithUnknownNamespace.attributes).map((attribute) => attribute.name)).toEqual(
    ["xmlns", "xmlns:unknown"]
  );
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

it("lets :lang() read xml:lang only in the XML namespace, as Chromium does", () => {
  const XML = "http://www.w3.org/XML/1998/namespace";
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = '<div lang="en"><p xml:lang="ru"></p></div>';
  const p = document.querySelector("p")!;
  // A parsed xml:lang on an HTML element has no namespace and no effect.
  expect([p.matches(":lang(ru)"), p.matches(":lang(en)")]).toEqual([false, true]);
  p.removeAttribute("xml:lang");
  p.setAttributeNS(XML, "xml:lang", "ru");
  p.setAttribute("lang", "it");
  // In the XML namespace it wins over lang, on the element and its clones.
  expect([p.matches(":lang(ru)"), p.matches(":lang(it)")]).toEqual([true, false]);
  expect((p.cloneNode() as Element).matches(":lang(ru)")).toBe(true);
  p.removeAttributeNS(XML, "lang");
  expect([p.matches(":lang(ru)"), p.matches(":lang(it)")]).toEqual([false, true]);
  window.close();
});
