import { describe, expect, it } from "vite-plus/test";
import { Element, Window } from "../index.js";

it("parses XML documents with case-sensitive attributes", () => {
  const window = new Window();
  const xml = `<root><child Name="John" name="jane">Content</child></root>`;
  const document = new window.DOMParser().parseFromString(xml, "application/xml");

  expect(document.contentType).toBe("application/xml");
  expect(document.documentElement.nodeName).toBe("root");
  expect(document.querySelectorAll(":scope > child")).toHaveLength(1);
  expect(document.querySelectorAll(":root > child")).toHaveLength(1);
  expect(document.querySelectorAll("[Name]")).toHaveLength(1);
  expect(document.querySelectorAll('[Name="John"]')).toHaveLength(1);
  expect(document.querySelectorAll('[name="jane"]')).toHaveLength(1);
  expect(document.querySelectorAll('[Name="jane"]')).toHaveLength(0);
});

it("lists XML document children without the XML declaration", () => {
  const window = new Window();
  const document = new window.DOMParser().parseFromString(
    '<?xml version="1.0" encoding="UTF-8"?>\n<!-- note --><root><child/></root>',
    "application/xml"
  );

  expect([...document.childNodes].map((node) => node.nodeName)).toEqual(["#comment", "root"]);
  expect(document.firstElementChild).toBe(document.documentElement);
  expect(document.lastElementChild).toBe(document.documentElement);
  expect(document.childElementCount).toBe(1);
  expect([...document.children]).toEqual([document.documentElement]);
  expect(window.document.firstElementChild).toBe(window.document.documentElement);
  expect(window.document.childElementCount).toBe(1);
});

it("resolves XML namespaces and prefixes from in-scope declarations", () => {
  const window = new Window();
  const document = new window.DOMParser().parseFromString(
    '<root xmlns:w="urn:w" a="1"><w:p w:val="x"><plain/></w:p><dflt xmlns="urn:d"><kid/></dflt></root>',
    "application/xml"
  );
  type NamedNode = { localName: string; prefix: string | null; namespaceURI: string | null };
  const nameParts = (element: NamedNode | null | undefined) => [
    element?.localName,
    element?.prefix,
    element?.namespaceURI
  ];
  const root = document.documentElement;
  const paragraph = root.firstElementChild;

  expect(nameParts(root)).toEqual(["root", null, null]);
  expect(nameParts(paragraph)).toEqual(["p", "w", "urn:w"]);
  expect(paragraph?.nodeName).toBe("w:p");
  expect(nameParts(paragraph?.firstElementChild)).toEqual(["plain", null, null]);
  expect(nameParts(root.lastElementChild?.firstElementChild)).toEqual(["kid", null, "urn:d"]);
  const attribute = paragraph?.attributes[0];
  expect([attribute?.localName, attribute?.prefix, attribute?.namespaceURI]).toEqual([
    "val",
    "w",
    "urn:w"
  ]);
  expect(paragraph?.getAttributeNS("urn:w", "val")).toBe("x");
  expect(root.getAttributeNS(null, "a")).toBe("1");

  const created = window.document.createElementNS("urn:w", "w:document");
  expect(nameParts(created)).toEqual(["document", "w", "urn:w"]);
  expect(created.tagName).toBe("w:document");
  expect(window.document.createElementNS(null, "plain").namespaceURI).toBeNull();
});

it("copies explicit element names and namespaces when cloning an XML subtree", () => {
  const { document } = new Window();
  const root = document.createElementNS("urn:example", "p:Root");
  const plain = document.createElementNS(null, "plain");
  root.appendChild(plain);
  for (const clone of [root.cloneNode(), root.cloneNode(true)] as Element[]) {
    expect([clone.localName, clone.prefix, clone.namespaceURI]).toEqual([
      "Root",
      "p",
      "urn:example"
    ]);
  }
  const deep = root.cloneNode(true) as Element;
  expect(deep.firstElementChild?.namespaceURI).toBeNull();
  expect((plain.cloneNode() as Element).namespaceURI).toBeNull();
});

it("preserves qualified XML names on import, adoption, and serialization", () => {
  const window = new Window();
  const { document } = window;
  const parser = new window.DOMParser();
  const xml = parser.parseFromString(
    '<root xmlns:p="urn:example"><p:title p:attr="value"><plain/></p:title></root>',
    "application/xml"
  );
  const serializer = new window.XMLSerializer();
  const title = xml.documentElement.firstElementChild!;
  for (const copy of [
    document.importNode(title, true),
    document.body.appendChild(title),
    parser.parseFromString(serializer.serializeToString(title), "application/xml").documentElement
  ] as Element[]) {
    expect([copy.localName, copy.prefix, copy.namespaceURI]).toEqual(["title", "p", "urn:example"]);
    expect(copy.getAttributeNS("urn:example", "attr")).toBe("value");
    expect(copy.firstElementChild?.namespaceURI).toBeNull();
  }
  const nested = parser.parseFromString(
    '<root xmlns="urn:default" xmlns:p="urn:example"><p:title><plain/><none xmlns=""/></p:title></root>',
    "application/xml"
  );
  const roundTrip = parser.parseFromString(serializer.serializeToString(nested), "application/xml");
  const children = roundTrip.documentElement.firstElementChild?.children;
  expect(children?.item(0)?.namespaceURI).toBe("urn:default");
  expect(children?.item(1)?.namespaceURI).toBeNull();
});

it("reports unbound XML prefixes without keeping a partially parsed tree", () => {
  const window = new Window();
  const parser = new window.DOMParser();
  for (const source of ["<root><p:item/></root>", '<root><item p:attr="value"/></root>']) {
    const document = parser.parseFromString(source, "application/xml");
    expect(document.documentElement.localName).toBe("parsererror");
    expect(document.children.length).toBe(1);
    expect(document.querySelector("root")).toBeNull();
  }
});

it("creates CDATA sections in XML documents as Chromium does", () => {
  // Expected values were read from Chromium.
  const window = new Window();
  const { document } = window;
  const xml = new window.Document();
  expect([xml.contentType, xml.documentElement, xml.defaultView, xml.childNodes.length]).toEqual([
    "application/xml",
    null,
    null,
    0
  ]);
  expect(() => document.createCDATASection("x")).toThrow(
    expect.objectContaining({ name: "NotSupportedError" })
  );
  expect(() => xml.createCDATASection("a]]>b")).toThrow(
    expect.objectContaining({ name: "InvalidCharacterError" })
  );
  const section = xml.createCDATASection("1<2");
  expect([section.nodeType, section.nodeName, section.data]).toEqual([4, "#cdata-section", "1<2"]);
  expect(section).toBeInstanceOf(window.Text);
  expect(Object.prototype.toString.call(section)).toBe("[object CDATASection]");

  // Adopted into an HTML document, it stays a CDATA section and counts as text.
  const paragraph = document.createElement("p");
  paragraph.append(section, "x");
  document.body.append(paragraph);
  expect(paragraph.firstChild).toBe(section);
  expect(paragraph.textContent).toBe("1<2x");
  expect(paragraph.innerHTML).toBe("1&lt;2x");
  expect(new window.XMLSerializer().serializeToString(paragraph)).toBe(
    '<p xmlns="http://www.w3.org/1999/xhtml"><![CDATA[1<2]]>x</p>'
  );
  expect(paragraph.cloneNode(true).firstChild?.nodeType).toBe(4);
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  expect(range.toString()).toBe("1<2x");

  const parsed = new window.DOMParser().parseFromString(
    "<r><![CDATA[a<b]]></r>",
    "application/xml"
  );
  expect(parsed.documentElement.firstChild?.nodeType).toBe(4);
  expect(new window.XMLSerializer().serializeToString(parsed)).toBe("<r><![CDATA[a<b]]></r>");
});

describe("processing instructions", () => {
  it("accept targets that match XML's Name production", () => {
    const { document } = new Window();
    for (const target of ["A·A", "À", "A‿", "x:y", "foo-bar"]) {
      expect(document.createProcessingInstruction(target, "x").target).toBe(target);
    }
    for (const target of ["", "-A", "0A", "A B", "·A", "×A", "￿"]) {
      expect(() => document.createProcessingInstruction(target, "x")).toThrow();
    }
  });
});
