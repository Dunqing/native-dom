import { describe, expect, it } from "vite-plus/test";
import { Element, Window, type Node } from "../index.js";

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

describe("XML parse errors", () => {
  // Expected values were read from Chromium 158.0.8127.88 (Playwright), which parses XML with
  // the xml-rs crate and stops at the first error.
  const HTML = "http://www.w3.org/1999/xhtml";
  const SVG = "http://www.w3.org/2000/svg";
  const parse = (source: string, type = "application/xml") =>
    new new Window().DOMParser().parseFromString(source, type as DOMParserSupportedType);
  const errorText = (document: ReturnType<typeof parse>) =>
    document.getElementsByTagNameNS(HTML, "parsererror")[0]?.children[1].textContent ?? null;
  // The tree as names, with text as JSON and the error block's contents left out.
  const outline = (node: { childNodes: ArrayLike<unknown> }): string =>
    Array.from(node.childNodes as ArrayLike<Element | Text>, (child) =>
      child.nodeType === 3
        ? JSON.stringify(child.nodeValue)
        : child.nodeName === "parsererror" || child.childNodes.length === 0
          ? child.nodeName
          : `${child.nodeName}(${outline(child)})`
    ).join(",");

  it("wraps an SVG root in an XHTML document with the error block in its body", () => {
    const source = `<svg xmlns="${SVG}"><g></svg>`;
    for (const type of ["image/svg+xml", "application/xml", "text/xml", "application/xhtml+xml"]) {
      const document = parse(source, type);
      expect(document.contentType).toBe(type);
      const html = document.documentElement;
      expect([html.localName, html.namespaceURI, html.prefix]).toEqual(["html", HTML, null]);
      expect([...html.children].map((child) => child.localName)).toEqual(["head", "body"]);
      expect(document.head.innerHTML).toBe(
        "<style>html, body { height: 100% } parsererror + svg { width: 100%; height: 100% }</style>"
      );
      const [block, svg] = document.body.children;
      expect([block.localName, block.namespaceURI]).toEqual(["parsererror", HTML]);
      expect(block.getAttribute("style")).toBe(
        "display: block; white-space: pre; border: 2px solid #c77; padding: 0 1em 0 1em; margin: 1em; background-color: #fdd; color: black"
      );
      expect(
        [...block.children].map((child) => [child.localName, child.namespaceURI, child.textContent])
      ).toEqual([
        ["h3", HTML, "This page contains the following errors:"],
        [
          "div",
          HTML,
          "error on line 1 at column 49: Unexpected closing tag: {http://www.w3.org/2000/svg}svg != {http://www.w3.org/2000/svg}g"
        ],
        ["h3", HTML, "Below is a rendering of the page up to the first error."]
      ]);
      expect(block.children[1].getAttribute("style")).toBe("font-family:monospace;font-size:12px");
      // The nodes parsed before the error stay.
      expect([svg.localName, svg.namespaceURI, svg.getAttribute("xmlns")]).toEqual([
        "svg",
        SVG,
        SVG
      ]);
      expect(svg.innerHTML).toBe("<g></g>");
    }
  });

  it("puts the error block first in any other root, or in a new XHTML body without one", () => {
    const xhtml = parse(`<html xmlns="${HTML}"><body><p></body></html>`, "application/xhtml+xml");
    expect([...xhtml.documentElement.children].map((child) => child.localName)).toEqual([
      "parsererror",
      "body"
    ]);
    expect(xhtml.body.innerHTML).toBe("<p></p>");

    const plain = parse("<a><b></a>", "text/xml");
    expect([...plain.documentElement.children].map((child) => child.localName)).toEqual([
      "parsererror",
      "b"
    ]);
    expect([plain.head, plain.body]).toEqual([null, null]);

    for (const [source, message] of [
      ["", "error on line 1 at column 1: Unexpected end of stream: no root element found"],
      ["not xml", "error on line 1 at column 1: Unexpected characters outside the root element: n"],
      ["<a:b/>", "error on line 1 at column 5: Element a:b prefix is unbound"]
    ]) {
      const document = parse(source, "image/svg+xml");
      expect(outline(document)).toBe("html(body(parsererror))");
      expect([document.documentElement.namespaceURI, document.body.namespaceURI]).toEqual([
        HTML,
        HTML
      ]);
      expect(errorText(document)).toBe(message);
    }
    // Nodes before the missing root stay in front of the new html element.
    expect(outline(parse("<!--c-->\n<a b='1' b='2'/>"))).toBe("#comment,html(body(parsererror))");
  });

  it("reports the first error with xml-rs's message and position", () => {
    for (const [source, message] of [
      ["<root><p:item/></root>", "error on line 1 at column 14: Element p:item prefix is unbound"],
      [
        '<root><item p:attr="value"/></root>',
        "error on line 1 at column 13: Attribute p:attr prefix is unbound"
      ],
      ["<a/>\n<b/>", "error on line 2 at column 1: Unexpected token: <"],
      ["<a>&nbsp;</a>", "error on line 1 at column 9: Unexpected entity: nbsp"],
      ["<a>x & y</a>", "error on line 1 at column 7: Unexpected token inside entity:  "],
      ["<a b=c/>", "error on line 1 at column 6: Unexpected token: c"],
      [
        "<a><b>",
        "error on line 1 at column 7: Unexpected end of stream: still inside the root element"
      ],
      // CRLF is one line break, and columns count code points.
      ["<a>t<b>\r\n😀é</c>", "error on line 2 at column 6: Unexpected closing tag: c != b"],
      // Chromium reads the UTF-8 message as Latin-1.
      ["<a><é:b/></a>", "error on line 1 at column 8: Element Ã©:b prefix is unbound"]
    ]) {
      expect(errorText(parse(source))).toBe(message);
    }
    expect(errorText(parse("<p>x</p>", "image/svg+xml"))).toBeNull();
  });

  it("keeps text reported right before the error as an empty text node", () => {
    expect(outline(parse("<a>t<b>\r\n😀é</c>"))).toBe('a(parsererror,"t",b(""))');
    // Text cut off by an error inside it, or by the end of the markup, makes no node.
    expect(outline(parse("<a>x & y</a>"))).toBe("a(parsererror)");
    expect(outline(parse("<a><b>text"))).toBe("a(parsererror,b)");
  });

  it("stops parameter entities from expanding a value past 1,000,000 characters", () => {
    // Each parameter entity repeats the one before 10 times.
    const nested = (levels: number) => {
      let dtd = '<!ENTITY % a0 "xxxxxxxxxx">';
      for (let level = 1; level < levels; level++) {
        dtd += `<!ENTITY % a${level} "${`%a${level - 1};`.repeat(10)}">`;
      }
      return `<!DOCTYPE r [${dtd}<!ENTITY e "%a${levels - 1};">]><r>&e;</r>`;
    };
    // 10^6 characters expand, as in Chromium.
    expect(parse(nested(6)).documentElement.textContent).toHaveLength(1_000_000);
    // Chromium keeps expanding past that; 10 levels would be 10^10 characters.
    expect(errorText(parse(nested(10)))).toMatch(/: Entity too big$/);
  });

  const LIMIT = "This document is larger/more complex than allowed by the parser's configuration";

  it("ends at xml-rs's limits on names and attributes", () => {
    // Names hold 2^18 UTF-8 bytes, an element 2^16 attributes.
    for (const [source, column] of [
      [`<${"a".repeat(262_146)}/>`, 262_147],
      [`<${"中".repeat(87_383)}/>`, 87_384],
      [`<a ${"b".repeat(262_146)}="1"/>`, 262_149],
      [`<a><?${"p".repeat(262_146)} x?></a>`, 262_151],
      [`<!DOCTYPE ${"d".repeat(262_145)}><a/>`, 262_155],
      [`<!DOCTYPE a [<!ENTITY ${"e".repeat(262_146)} "x">]><a/>`, 262_168],
      [`<a ${Array.from({ length: 65_537 }, (_, index) => `a${index}="1"`).join(" ")}/>`, 709_799]
    ] as const) {
      expect(errorText(parse(source))).toBe(`error on line 1 at column ${column}: ${LIMIT}`);
    }
    // One character less is allowed: xml-rs checks before adding one, the doctype name after.
    expect(parse(`<${"a".repeat(262_145)}/>`).documentElement.localName).toHaveLength(262_145);
    expect(parse(`<${"中".repeat(87_382)}/>`).documentElement.localName).toHaveLength(87_382);
    expect(parse(`<!DOCTYPE ${"d".repeat(262_144)}><a/>`).doctype?.name).toHaveLength(262_144);
  });

  it("expands entities in text up to V8's maximum string length", () => {
    // A 1.0 MB document: an entity of 1,000,000 characters referenced 9 times in another one.
    const bomb = (references: number) =>
      `<!DOCTYPE a [<!ENTITY e "${"x".repeat(1_000_000)}"><!ENTITY f "${"&e;".repeat(9)}">]>` +
      `<a>${"&f;".repeat(references)}</a>`;
    expect(parse(bomb(2)).documentElement.textContent).toHaveLength(18_000_000);
    // 630,000,000 characters: Chromium 158 keeps them in a Text node whose data reads as "";
    // a JavaScript string can't hold them.
    expect(errorText(parse(bomb(70)))).toBe(`error on line 1 at column 1000254: ${LIMIT}`);
    // The classic billion laughs stops at the expansion depth, as in Chromium.
    let laughs = '<!DOCTYPE lolz [<!ENTITY lol "lol">';
    for (let level = 1; level <= 9; level++) {
      laughs += `<!ENTITY lol${level} "${`&lol${level === 1 ? "" : level - 1};`.repeat(10)}">`;
    }
    expect(errorText(parse(`${laughs}]><lolz>&lol9;</lolz>`))).toBe(
      "error on line 1 at column 733: Entity too big"
    );
  });
});

it("parses well-formed XML as Chromium's xml-rs parser does", () => {
  // Expected values were read from Chromium 158.0.8127.88.
  const window = new Window();
  const parser = new window.DOMParser();
  const document = parser.parseFromString(
    '<?xml version="1.0"?>\n<!DOCTYPE r PUBLIC "-//p" "s.dtd" [<!ENTITY m "<b>t</b>">]>' +
      '<r c="2" xmlns:z="urn:z" a="x\ty&#10;z" xmlns="urn:d"><?pi   data  ?>&m;\r\n&#65;&amp;</r>',
    "application/xml"
  );
  expect([document.doctype?.name, document.doctype?.publicId, document.doctype?.systemId]).toEqual([
    "r",
    "-//p",
    "s.dtd"
  ]);
  const root = document.documentElement;
  // Namespace declarations come first, by prefix; whitespace in values becomes a space.
  expect([...root.attributes].map((attribute) => [attribute.name, attribute.value])).toEqual([
    ["xmlns", "urn:d"],
    ["xmlns:z", "urn:z"],
    ["c", "2"],
    ["a", "x y\nz"]
  ]);
  // An entity's markup is parsed in place; a PI's data starts after the whitespace.
  expect([...root.childNodes].map((node) => [node.nodeName, node.nodeValue])).toEqual([
    ["pi", "data  "],
    ["b", null],
    ["#text", "\nA&"]
  ]);
  expect([root.querySelector("b")?.namespaceURI, root.querySelector("b")?.textContent]).toEqual([
    "urn:d",
    "t"
  ]);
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

describe("a repeated XML parse", () => {
  const markup =
    '<?xml-stylesheet href="a.css"?><!DOCTYPE svg><!-- icon --><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 20 20"><use xlink:href="#a"/><x:p xmlns:x="urn:x" x:k="v">t<![CDATA[c]]></x:p><template xmlns="http://www.w3.org/1999/xhtml"><b>in</b></template></svg>';

  function describeTree(node: Node): unknown {
    const element = node as Element;
    return {
      type: node.nodeType,
      name: node.nodeName,
      ns: element.namespaceURI ?? null,
      prefix: element.prefix ?? null,
      value: node.nodeValue,
      attributes:
        node.nodeType === 1
          ? [...element.attributes].map((a) => [a.namespaceURI, a.prefix, a.localName, a.value])
          : null,
      content:
        node.nodeName === "template"
          ? describeTree((node as unknown as { content: Node }).content)
          : null,
      children: [...node.childNodes].map(describeTree)
    };
  }

  it("gives the tree a fresh parse gives, in a new document each time", () => {
    const window = new Window();
    const parse = () => new window.DOMParser().parseFromString(markup, "image/svg+xml");
    const first = parse();
    const expected = describeTree(first);
    const serialized = new window.XMLSerializer().serializeToString(first);
    first.documentElement.setAttribute("changed", "");
    first.documentElement.firstChild!.remove();
    for (let i = 0; i < 3; i++) {
      const document = parse();
      expect(document).not.toBe(first);
      expect(document.contentType).toBe("image/svg+xml");
      expect(document.documentElement.localName).toBe("svg");
      expect(document.doctype?.name).toBe("svg");
      expect(describeTree(document)).toEqual(expected);
      expect(new window.XMLSerializer().serializeToString(document)).toBe(serialized);
      expect(document.documentElement.firstElementChild!.getAttributeNS(XLINK, "href")).toBe("#a");
      expect(document.querySelector("use")!.ownerDocument).toBe(document);
      document.documentElement.remove();
    }
  });

  it("parses markup with an error again each time", () => {
    const window = new Window();
    const parse = () => new window.DOMParser().parseFromString("<a><b></a>", "application/xml");
    const first = parse();
    const second = parse();
    const third = parse();
    expect(second.querySelector("parsererror")).not.toBeNull();
    expect(new window.XMLSerializer().serializeToString(third)).toBe(
      new window.XMLSerializer().serializeToString(first)
    );
  });
});

const XLINK = "http://www.w3.org/1999/xlink";
