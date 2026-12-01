import { describe, expect, it } from "vite-plus/test";
import {
  CSSMediaRule,
  CSSStyleRule,
  Comment,
  DocumentType,
  DocumentFragment,
  Element,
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
  ProcessingInstruction,
  ShadowRoot,
  Text,
  Window
} from "./index.js";
import { getRuntimeStats, resetRuntimeStats } from "./stats.js";

describe("runtime core", () => {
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
      expect(stats.nativeCalls.setAttribute ?? 0).toBe(0);
      expect(stats.nativeCalls.setTextContent ?? 0).toBe(0);
      expect(stats.nativeCalls.appendChild ?? 0).toBe(0);
      expect(stats.nativeCalls.appendChildWithElementInit ?? 0).toBe(0);
      expect(stats.nativeCalls.appendChildWithAttributeAndTextInit).toBe(1);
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

  it("materializes deferred detached element initialization on tree reads", () => {
    resetRuntimeStats(true);
    try {
      const window = new Window();
      const element = window.document.createElement("div");
      element.className = "card";
      element.textContent = "Hello";

      expect(element.getAttribute("class")).toBe("card");
      expect(element.textContent).toBe("Hello");
      expect(element.firstChild).toBeInstanceOf(Text);
      expect(element.innerHTML).toBe("Hello");

      const stats = getRuntimeStats();
      expect(stats.nativeCalls.setAttribute).toBe(1);
      expect(stats.nativeCalls.setTextContent).toBe(1);
      expect(stats.nativeCalls.appendChildWithElementInit ?? 0).toBe(0);
    } finally {
      resetRuntimeStats(false);
    }
  });

  it("supports CharacterData and Text mutation helpers", () => {
    const window = new Window();
    const comment = window.document.createComment("test");

    expect(comment.length).toBe(4);
    comment.appendData(" data");
    expect(comment.data).toBe("test data");
    comment.deleteData(4, 1);
    expect(comment.data).toBe("testdata");
    comment.insertData(4, "-");
    expect(comment.data).toBe("test-data");
    comment.replaceData(5, 4, "value");
    expect(comment.substringData(0, 4)).toBe("test");
    expect(comment.data).toBe("test-value");

    const first = window.document.createTextNode("Hello");
    const second = window.document.createTextNode("World");
    window.document.body.append(first, second);
    expect(first.wholeText).toBe("HelloWorld");
    const tail = first.splitText(2);
    expect(first.data).toBe("He");
    expect(tail.data).toBe("llo");
    expect(first.nextSibling).toBe(tail);
    expect(tail.wholeText).toBe("HelloWorld");
    expect(() => first.splitText(10)).toThrow(window.DOMException);

    const instruction = window.document.createProcessingInstruction("xml-stylesheet", "href='x'");
    expect(instruction).toBeInstanceOf(ProcessingInstruction);
    expect(instruction.nodeType).toBe(window.Node.PROCESSING_INSTRUCTION_NODE);
    expect(instruction.target).toBe("xml-stylesheet");
    expect(instruction.data).toBe("href='x'");
    expect(instruction.ownerDocument).toBe(window.document);
    expect(
      instruction.isEqualNode(
        window.document.createProcessingInstruction("xml-stylesheet", "href='x'")
      )
    ).toBe(true);
    expect(() => window.document.createProcessingInstruction("-bad", "")).toThrow(
      window.DOMException
    );
    expect(() => window.document.createProcessingInstruction("ok", "bad?>")).toThrow(
      window.DOMException
    );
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

  it("returns indexed selector collections in document order after insertBefore", () => {
    const window = new Window();
    const parent = window.document.createElement("main");
    const second = window.document.createElement("input");
    const first = window.document.createElement("input");
    second.type = "url";
    second.value = "second";
    second.className = "field target";
    first.type = "url";
    first.value = "first";
    first.className = "field target";
    window.document.body.append(parent);
    parent.append(second);
    parent.insertBefore(first, second);

    const values = (items: readonly unknown[]) =>
      items.map((item) => (item as unknown as HTMLInputElement).value);

    expect(values([...window.document.querySelectorAll('input[type="url"]')])).toEqual([
      "first",
      "second"
    ]);
    expect(values([...parent.querySelectorAll('input[type="url"]')])).toEqual(["first", "second"]);
    expect(values([...window.document.getElementsByTagName("input")])).toEqual(["first", "second"]);
    expect(values([...window.document.getElementsByClassName("target")])).toEqual([
      "first",
      "second"
    ]);
    expect(window.document.querySelector('input[type="url"]')).toBe(first);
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
    expect(window.document.querySelector("section:has(span)")?.nodeName).toBe("SECTION");
    expect(window.document.querySelector("section:has(> p)")?.nodeName).toBe("SECTION");
    expect(window.document.querySelector("aside:has(span)")).toBeNull();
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
    expect(window.document.querySelector("a[href*='EXAMPLE.TEST' i]")?.id).toBe("target");
    expect(
      [...window.document.querySelectorAll("a.item[href*=local]")].map((node) => node.id)
    ).toEqual(["other"]);
  });

  it("filters case-insensitive attribute selectors inside not()", () => {
    const window = new Window(
      `<main><a id="unsafe" href="JAVASCRIPT:alert(1)"></a><a id="safe" href="https://example.test"></a></main>`
    );

    expect(
      [...window.document.querySelectorAll('a[href]:not([href *= "javascript:" i])')].map(
        (node) => node.id
      )
    ).toEqual(["safe"]);
    expect(window.document.getElementById("unsafe")?.matches('[href *= "javascript:" i]')).toBe(
      true
    );
    expect(
      window.document.getElementById("unsafe")?.matches(':not([href *= "javascript:" i])')
    ).toBe(false);
  });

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
      expect([copy.localName, copy.prefix, copy.namespaceURI]).toEqual([
        "title",
        "p",
        "urn:example"
      ]);
      expect(copy.getAttributeNS("urn:example", "attr")).toBe("value");
      expect(copy.firstElementChild?.namespaceURI).toBeNull();
    }
    const nested = parser.parseFromString(
      '<root xmlns="urn:default" xmlns:p="urn:example"><p:title><plain/><none xmlns=""/></p:title></root>',
      "application/xml"
    );
    const roundTrip = parser.parseFromString(
      serializer.serializeToString(nested),
      "application/xml"
    );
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

  it("throws DOMExceptions with the names and codes Chromium uses", () => {
    // Expected values were read from Chromium.
    const window = new Window();
    const { document } = window;
    const thrown = (action: () => unknown) => {
      try {
        action();
        return "ok";
      } catch (error) {
        const exception = error as { name: string; code: number };
        return `${exception.name}:${exception.code}:${error instanceof window.DOMException}`;
      }
    };
    const text = document.createTextNode("x");
    const div = document.createElement("div");
    const span = document.createElement("span");
    div.append(span);
    expect([
      thrown(() => text.appendChild(document.createElement("b"))),
      thrown(() => span.appendChild(div)),
      thrown(() => div.insertBefore(document.createElement("i"), document.createElement("u"))),
      thrown(() => div.removeChild(document.createElement("u"))),
      thrown(() => div.replaceChild(document.createElement("i"), document.createElement("u"))),
      thrown(() => document.appendChild(document.createElement("x"))),
      thrown(() => document.appendChild(document.createTextNode("x"))),
      thrown(() => div.appendChild(document.implementation.createDocumentType("html", "", ""))),
      thrown(() => document.createProcessingInstruction("1x", "y")),
      thrown(() => document.createProcessingInstruction("x", "?>")),
      thrown(() => document.createElement("1")),
      thrown(() => text.splitText(5))
    ]).toEqual([
      "HierarchyRequestError:3:true",
      "HierarchyRequestError:3:true",
      "NotFoundError:8:true",
      "NotFoundError:8:true",
      "NotFoundError:8:true",
      "HierarchyRequestError:3:true",
      "HierarchyRequestError:3:true",
      "HierarchyRequestError:3:true",
      "InvalidCharacterError:5:true",
      "InvalidCharacterError:5:true",
      "InvalidCharacterError:5:true",
      "IndexSizeError:1:true"
    ]);
    expect(window.DOMException.HIERARCHY_REQUEST_ERR).toBe(3);
  });

  it("removes nodes internally without calling a patched removeChild() or remove()", () => {
    const window = new Window(
      "<div id='a'><b>x</b></div><table><caption>c</caption><tr><td>1</td></tr></table>" +
        "<select><option>1</option><option>2</option></select>"
    );
    const { document } = window;
    const calls: string[] = [];
    const nodeProto = Object.getPrototypeOf(Element.prototype) as {
      removeChild: (child: unknown) => unknown;
      insertBefore: (child: unknown, reference: unknown) => unknown;
    };
    const originalRemoveChild = nodeProto.removeChild;
    const originalInsertBefore = nodeProto.insertBefore;
    const originalRemove = Element.prototype.remove;
    // Preact's tests patch these to log the DOM operations a render makes.
    nodeProto.removeChild = function (this: unknown, child: unknown) {
      calls.push("removeChild");
      return originalRemoveChild.call(this, child);
    };
    Element.prototype.remove = function (this: Element) {
      calls.push("remove");
      originalRemove.call(this);
    };
    const observer = new window.MutationObserver(() => {});
    try {
      const div = document.getElementById("a")!;
      div.firstElementChild!.remove();
      calls.length = 0;
      div.innerHTML = "<i>1</i><i>2</i>";
      div.textContent = "y";
      div.replaceChild(document.createElement("u"), div.firstChild!);
      div.replaceChildren(document.createElement("s"));
      observer.observe(document.body, { childList: true, subtree: true });
      div.replaceChildren("z", document.createElement("s"));
      div.replaceChild(document.createElement("u"), div.firstChild!);
      div.textContent = "";
      div.append("p", "", "q");
      div.normalize();
      div.append(document.createElement("i"));
      const range = document.createRange();
      range.selectNodeContents(div);
      range.deleteContents();
      div.append(document.createElement("i"));
      div.firstElementChild!.outerHTML = "<em></em>";
      const table = document.querySelector("table") as HTMLTableElement;
      table.deleteCaption();
      table.deleteRow(0);
      const select = document.querySelector("select") as unknown as {
        remove(index?: number): void;
      };
      select.remove(0);
      select.remove();
      div.append(document.createElement("i"), document.createElement("b"));
      // moveBefore() doesn't call insertBefore() either.
      nodeProto.insertBefore = function (this: unknown, child: unknown, reference: unknown) {
        calls.push("insertBefore");
        return originalInsertBefore.call(this, child, reference);
      };
      div.moveBefore(div.lastChild!, div.firstChild);
      nodeProto.insertBefore = originalInsertBefore;
      expect(div.innerHTML).toBe("<b></b><em></em><i></i>");
      document.adoptNode(div);
      expect(calls).toEqual([]);
      expect(document.body.innerHTML).toBe("<table><tbody></tbody></table>");
      div.remove();
      document.body.removeChild(table);
      expect(calls).toEqual(["remove", "removeChild"]);
    } finally {
      observer.disconnect();
      nodeProto.removeChild = originalRemoveChild;
      nodeProto.insertBefore = originalInsertBefore;
      Element.prototype.remove = originalRemove;
    }
  });

  it("inserts nodes internally without calling a patched insertBefore() or appendChild()", () => {
    const window = new Window(
      "<div id='a'><b>x</b></div><p id='t'>text</p><table><tr><td>1</td></tr></table>" +
        "<select><option>1</option></select>"
    );
    const { document } = window;
    const calls: string[] = [];
    type Patchable = Record<string, (this: unknown, ...args: unknown[]) => unknown>;
    const nodeProto = Object.getPrototypeOf(Element.prototype) as Patchable;
    const elementProto = Element.prototype as unknown as Patchable;
    const patched = [
      [nodeProto, "insertBefore"],
      [nodeProto, "appendChild"],
      [nodeProto, "replaceChild"],
      [elementProto, "append"],
      [elementProto, "prepend"]
    ] as const;
    const originals = patched.map(([proto, name]) => proto[name]!);
    // Preact's tests patch these to log the DOM operations a render makes.
    patched.forEach(([proto, name], index) => {
      proto[name] = function (this: unknown, ...args: unknown[]) {
        calls.push(name);
        return originals[index]!.apply(this, args);
      };
    });
    window.customElements.define("x-item", class extends window.HTMLElement {});
    const observer = new window.MutationObserver(() => {});
    try {
      const div = document.getElementById("a")!;
      const run = () => {
        div.innerHTML = "<b>x</b>";
        const b = div.firstChild as Element;
        b.before("1", document.createElement("x-item"));
        b.after(document.createElement("i"));
        b.replaceWith(document.createElement("u"), "2");
        div.firstElementChild!.replaceWith(document.createElement("s"));
        div.replaceChildren("z", document.createElement("s"));
        div.textContent = "y";
        div.insertAdjacentElement("afterbegin", document.createElement("em"));
        div.insertAdjacentHTML("beforeend", "<q></q>");
        div.insertAdjacentText("beforeend", "t");
        div.firstElementChild!.outerHTML = "<em>o</em>";
        (document.getElementById("t")!.firstChild as Text).splitText(2);
        const range = document.createRange();
        range.selectNodeContents(div);
        range.cloneContents();
        range.insertNode(document.createElement("wbr"));
        range.surroundContents(document.createElement("span"));
        range.extractContents();
        div.cloneNode(true);
        document.importNode(div, true);
        const table = document.querySelector("table") as HTMLTableElement;
        table.createCaption();
        table.createTHead();
        table.insertRow(-1).insertCell(0);
        table.deleteCaption();
        table.deleteTHead();
        const select = document.querySelector("select") as unknown as {
          add(element: unknown): void;
          options: unknown[];
        };
        select.add(document.createElement("option"));
        select.options[3] = document.createElement("option");
        const moved = div.insertAdjacentElement("beforeend", document.createElement("i"))!;
        div.moveBefore(moved, div.firstChild);
      };
      run();
      observer.observe(document.body, { childList: true, subtree: true });
      run();
      expect(calls).toEqual([]);
      div.prepend("a");
      div.append("b");
      div.appendChild(document.createElement("i"));
      div.insertBefore(document.createElement("i"), div.firstChild);
      div.replaceChild(document.createElement("i"), div.firstChild!);
      expect(calls).toEqual(["prepend", "append", "appendChild", "insertBefore", "replaceChild"]);
      expect(() => div.insertAdjacentElement("afterbegin", "x" as never)).toThrow(TypeError);
      expect(() =>
        (document.querySelector("select") as unknown as { add(element: unknown): void }).add("x")
      ).toThrow(TypeError);
    } finally {
      observer.disconnect();
      patched.forEach(([proto, name], index) => {
        proto[name] = originals[index]!;
      });
    }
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
    expect([section.nodeType, section.nodeName, section.data]).toEqual([
      4,
      "#cdata-section",
      "1<2"
    ]);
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

  it("tracks customized built-in is values for serializers", () => {
    const window = new Window();
    const element = window.document.createElement("div", { is: "custom-element" });

    expect((element as unknown as Record<symbol, unknown>)[Symbol.for("isValue")]).toBe(
      "custom-element"
    );
  });

  it("matches simple selectors on detached elements", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.id = "panel";
    element.className = "item selected";
    element.setAttribute("data-kind", "primary");

    expect(element.matches(".selected")).toBe(true);
    expect(element.matches(".item.selected")).toBe(true);
    expect(element.matches("div#panel.item[data-kind=primary]")).toBe(true);
    expect(element.matches(".missing")).toBe(false);
    expect(element.matches(".tem")).toBe(false);
  });

  it("coerces selector inputs and exposes CSS.escape", () => {
    const window = new Window();
    const container = window.document.createElement("div");

    container.innerHTML = `<span><false></false><true></true></span><div class="before:after"></div>`;

    expect(container.querySelectorAll(false as unknown as string).length).toBe(1);
    expect(container.querySelector(true as unknown as string)?.tagName).toBe("TRUE");
    expect(() => container.querySelectorAll(Symbol("test") as unknown as string)).toThrow(
      TypeError
    );
    expect(window.CSS.escape("before:after")).toBe("before\\:after");
    expect(container.querySelectorAll(`.${window.CSS.escape("before:after")}`).length).toBe(1);
  });

  it("throws browser-style errors for invalid selectors", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    expect(() => element.querySelector("1")).toThrow(
      "Failed to execute 'querySelector' on 'HTMLDivElement': '1' is not a valid selector."
    );
    expect(() => element.querySelectorAll("[1")).toThrow(
      "Failed to execute 'querySelectorAll' on 'HTMLDivElement': '[1' is not a valid selector."
    );
    expect(() => element.matches(":not")).toThrow(
      "Failed to execute 'matches' on 'HTMLDivElement': ':not' is not a valid selector."
    );
    expect(() => element.querySelectorAll((() => {}) as unknown as string)).toThrow(
      "Failed to execute 'querySelectorAll' on 'HTMLDivElement': '() => {\n      }' is not a valid selector."
    );
    expect(() => element.querySelector(Symbol("test") as unknown as string)).toThrow(
      "Failed to execute 'querySelector' on 'HTMLDivElement': Cannot convert a Symbol value to a string"
    );
    expect(() => element.matches(Symbol("test") as unknown as string)).toThrow(
      "Cannot convert a Symbol value to a string"
    );
  });

  it("filters selectors that depend on runtime element state", () => {
    const window = new Window();
    const container = window.document.createElement("section");

    container.innerHTML = `
      <input type="radio" name="op" value="one" checked>
      <input type="radio" name="op" value="two">
      <h2 id="target"></h2>
      <span class="focusable" tabindex="0"></span>
    `;
    window.document.body.appendChild(container);

    const firstRadio = container.children.item(0) as HTMLInputElement;
    const secondRadio = container.children.item(1) as HTMLInputElement;
    const heading = container.children.item(2) as HTMLElement;
    const focusable = container.children.item(3) as HTMLElement;

    expect(container.querySelector('input[name="op"]:checked')).toBe(firstRadio);
    secondRadio.checked = true;
    expect(container.querySelector('input[name="op"]:checked')).toBe(secondRadio);

    // The body activeElement falls back to is not focused, as in Chromium.
    expect(window.document.activeElement).toBe(window.document.body);
    expect(window.document.querySelector(":focus")).toBeNull();
    focusable.focus();
    expect(window.document.querySelector(":focus-visible")).toBe(focusable);
    expect(focusable.matches("span:focus")).toBe(true);

    window.location.hash = "#target";
    expect(container.querySelector(":target")).toBe(heading);
    expect(container.querySelector("h2:target")).toBe(heading);
    window.location.hash = "#missing";
    expect(container.querySelector(":target")).toBeNull();

    expect(container.querySelector("span::before")).toBeNull();
    expect(container.querySelectorAll("::-webkit-inner-spin-button")).toHaveLength(0);
  });

  it("matches :target anywhere in a selector and follows fragment changes", () => {
    const window = new Window({ url: "https://example.test/page#intro" });
    const document = window.document;
    document.body.innerHTML = `
      <section id="intro"><p id="lead">Lead</p></section>
      <section id="usage"><p id="body">Body</p></section>
      <div id="intro">Duplicate id</div>
      <a name="legacy"></a>
      <h2 id="caf\u00e9">Caf\u00e9</h2>`;
    const ids = (selector: string) =>
      Array.from(document.querySelectorAll(selector), (element) => element.id || element.localName);

    // Only the first element with the fragment's id is the target.
    expect(ids(":target")).toEqual(["intro"]);
    expect(document.querySelector(":target")?.localName).toBe("section");
    expect(ids(":target > p")).toEqual(["lead"]);
    expect(ids("section:not(:target)")).toEqual(["usage"]);
    expect(ids(":is(:target, #usage)")).toEqual(["intro", "usage"]);
    expect(document.getElementById("lead")?.matches(":target p")).toBe(true);
    expect(document.getElementById("lead")?.closest("section:target")?.id).toBe("intro");

    // A fragment change alone, with no tree mutation, must not reuse cached results.
    window.location.hash = "#usage";
    expect(ids(":target > p")).toEqual(["body"]);
    expect(document.getElementById("lead")?.matches(":target p")).toBe(false);

    window.location.hash = "#legacy";
    expect(document.querySelector(":target")?.localName).toBe("a");
    window.location.hash = "#caf%C3%A9";
    expect(ids("h2:target")).toEqual(["caf\u00e9"]);

    // Tree changes move the target without a fragment change.
    window.location.hash = "#later";
    expect(document.querySelector(":target")).toBeNull();
    const later = document.createElement("p");
    later.id = "later";
    document.body.append(later);
    expect(document.querySelector(":target")).toBe(later);
    later.remove();
    expect(document.querySelector(":target")).toBeNull();

    // A document without a browsing context has no target.
    const inert = document.implementation.createHTMLDocument("");
    inert.body.innerHTML = `<p id="later"></p>`;
    expect(inert.querySelector(":target")).toBeNull();
  });

  it("wraps parser-created SVG elements with SVG classes", () => {
    const window = new Window();

    window.document.body.innerHTML = `<svg><g><path></path><unknown></unknown></g></svg>`;

    const svg = window.document.querySelector("svg");
    const path = window.document.querySelector("path");
    const unknown = window.document.querySelector("unknown");

    expect(svg?.constructor.name).toBe("SVGSVGElement");
    expect(svg?.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(path?.constructor.name).toBe("SVGPathElement");
    expect(unknown?.constructor.name).toBe("SVGElement");
  });

  it("switches MathML annotation-xml HTML integration points back to HTML", () => {
    const window = new Window();

    window.document.body.innerHTML = `
      <math>
        <annotation-xml encoding="text/html">
          <div id="html-child"><span id="html-descendant">HTML</span></div>
        </annotation-xml>
        <mi><span id="math-descendant">Math</span></mi>
      </math>
    `;

    const annotation = window.document.querySelector("annotation-xml");
    const htmlChild = window.document.getElementById("html-child");
    const htmlDescendant = window.document.getElementById("html-descendant");
    const mathDescendant = window.document.getElementById("math-descendant");

    expect(annotation).toBeInstanceOf(window.MathMLElement);
    expect(annotation?.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
    expect(htmlChild).toBeInstanceOf(window.HTMLElement);
    expect(htmlChild?.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
    expect(htmlDescendant).toBeInstanceOf(window.HTMLElement);
    expect(htmlDescendant?.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
    expect(mathDescendant).toBeInstanceOf(window.MathMLElement);
    expect(mathDescendant?.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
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
    expect(app.innerHTML).toBe('<section><h1>New</h1><p id="copy">Copy</p></section>');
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
    const coercionComment = window.document.createComment("coerce");
    coercionComment.textContent = 0 as unknown as string;
    expect(coercionComment.nodeValue).toBe("0");
    coercionComment.nodeValue = true as unknown as string;
    expect(coercionComment.textContent).toBe("true");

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

  it("keeps manually constructed document fragment parent identity stable", () => {
    const window = new Window();
    const fragment = new window.DocumentFragment();
    const first = window.document.createTextNode("");
    const second = window.document.createTextNode("");

    fragment.appendChild(first);
    fragment.appendChild(second);

    expect(first.parentNode).toBe(fragment);
    expect(second.parentNode).toBe(fragment);
    expect(() =>
      fragment.insertBefore(window.document.createTextNode("next"), second)
    ).not.toThrow();
    expect(fragment.childNodes.length).toBe(3);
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

  it("keeps template child mutations on the element, not its content", () => {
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

    // As in the DOM standard and Chromium, only the parser and innerHTML target content.
    template.appendChild(div);
    template.appendChild(span);
    template.insertBefore(em, span);
    const removed = template.replaceChild(strong, em);
    template.removeChild(div);

    expect(template.childNodes.length).toBe(2);
    expect(template.content.childNodes.length).toBe(0);
    expect(template.firstChild).toBe(strong);
    expect(template.lastChild).toBe(span);
    expect(removed.parentNode).toBeNull();
    expect(template.innerHTML).toBe("");
    // Serialization writes a template's content, not its children.
    expect(template.outerHTML).toBe("<template></template>");

    template.innerHTML = "<p>Content</p>";
    expect(template.content.childNodes.length).toBe(1);
    expect(template.childNodes.length).toBe(2);
    template.replaceChildren("Start ", window.document.createElement("button"));
    expect(template.childNodes.length).toBe(2);
    expect(template.innerHTML).toBe("<p>Content</p>");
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

describe("moveBefore", () => {
  it("moves a node within its root and keeps focus", () => {
    const window = new Window("<div id=a><button id=b></button></div><div id=c><p></p></div>");
    const { document } = window;
    const button = document.getElementById("b")!;
    const target = document.getElementById("c")!;
    button.focus();
    const events: string[] = [];
    button.addEventListener("blur", () => events.push("blur"));
    target.moveBefore(button, target.firstChild);
    expect(button.parentNode).toBe(target);
    expect(target.firstChild).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(events).toEqual([]);
    target.moveBefore(button, null);
    expect(target.lastChild).toBe(button);
  });

  it("throws for nodes from another root and for bad reference children", () => {
    const { document } = new Window("<!doctype html><div id=a></div><div id=b></div>");
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    const detached = document.createElement("span");
    expect(() => a.moveBefore(detached, null)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
    expect(() => a.moveBefore(b, b)).toThrow(expect.objectContaining({ name: "NotFoundError" }));
    expect(() => a.moveBefore(document.body, null)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
    expect(() => a.moveBefore(document.doctype!, null)).toThrow(
      expect.objectContaining({ name: "HierarchyRequestError" })
    );
  });

  it("runs connectedMoveCallback instead of disconnecting custom elements", () => {
    const window = new Window("<div id=a></div><div id=b></div>");
    const calls: string[] = [];
    class Moving extends window.HTMLElement {
      connectedCallback() {
        calls.push("connected");
      }
      disconnectedCallback() {
        calls.push("disconnected");
      }
      connectedMoveCallback() {
        calls.push("moved");
      }
    }
    class Plain extends window.HTMLElement {
      connectedCallback() {
        calls.push("plain connected");
      }
      disconnectedCallback() {
        calls.push("plain disconnected");
      }
    }
    window.customElements.define("x-moving", Moving);
    window.customElements.define("x-plain", Plain);
    const { document } = window;
    const moving = document.createElement("x-moving");
    const plain = document.createElement("x-plain");
    document.getElementById("a")!.append(moving, plain);
    calls.length = 0;
    const b = document.getElementById("b")!;
    b.moveBefore(moving, null);
    b.moveBefore(plain, null);
    expect(calls).toEqual(["moved", "plain disconnected", "plain connected"]);
  });
});

describe("duplicate shadow roots and definitions", () => {
  it("throw NotSupportedError, as in Chromium", () => {
    const window = new Window();
    const host = window.document.createElement("div");
    host.attachShadow({ mode: "open" });
    expect(() => host.attachShadow({ mode: "open" })).toThrow(
      expect.objectContaining({ name: "NotSupportedError", code: 9 })
    );
    class First extends window.HTMLElement {}
    window.customElements.define("x-first", First);
    expect(() =>
      window.customElements.define("x-first", class extends window.HTMLElement {})
    ).toThrow(expect.objectContaining({ name: "NotSupportedError" }));
    expect(() => window.customElements.define("x-second", First)).toThrow(
      expect.objectContaining({ name: "NotSupportedError" })
    );
  });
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

describe("live ranges", () => {
  function points(range: {
    startContainer: unknown;
    startOffset: number;
    endContainer: unknown;
    endOffset: number;
  }): unknown[] {
    return [range.startContainer, range.startOffset, range.endContainer, range.endOffset];
  }

  it("follow insertion, removal and character data changes", () => {
    const { document } = new Window();
    document.body.innerHTML = "<p><b>x</b>abcdef</p>";
    const paragraph = document.querySelector("p")!;
    const bold = paragraph.firstChild!;
    const text = paragraph.lastChild as Text;
    const range = document.createRange();
    range.setStart(bold.firstChild!, 1);
    range.setEnd(text, 4);

    paragraph.insertBefore(document.createElement("i"), bold);
    expect(points(range)).toEqual([bold.firstChild, 1, text, 4]);
    bold.remove();
    expect(points(range)).toEqual([paragraph, 1, text, 4]);

    text.replaceData(1, 2, "X");
    expect(points(range)).toEqual([paragraph, 1, text, 3]);
    text.data = "new";
    expect(points(range)).toEqual([paragraph, 1, text, 0]);
  });

  it("collapse on replaceChild(node, node) as on a removal and reinsertion", () => {
    const { document, MutationObserver } = new Window();
    document.body.innerHTML = "<div><span></span><b></b><i></i></div>";
    const div = document.querySelector("div")!;
    const bold = div.children.item(1)!;
    const range = document.createRange();
    range.setStart(div, 2);
    range.setEnd(div, 2);
    const observer = new MutationObserver(() => {});
    observer.observe(div, { childList: true });

    expect(div.replaceChild(bold, bold)).toBe(bold);
    expect(points(range)).toEqual([div, 1, div, 1]);
    expect(div.children.item(1)).toBe(bold);
    const records = observer.takeRecords();
    expect(records.map((r) => [r.removedNodes.length, r.addedNodes.length])).toEqual([
      [1, 0],
      [0, 1]
    ]);
  });

  it("disconnect and reconnect a custom element reinserted in place", () => {
    const window = new Window("<div id=d></div>");
    const log: string[] = [];
    window.customElements.define(
      "x-in-place",
      class extends window.HTMLElement {
        connectedCallback() {
          log.push("c");
        }
        disconnectedCallback() {
          log.push("d");
        }
      }
    );
    const { document } = window;
    const d = document.getElementById("d")!;
    const x = document.createElement("x-in-place");
    d.append(x);
    d.replaceChild(x, x);
    d.insertBefore(x, x);
    d.appendChild(x);
    expect(log.join("")).toBe("cdcdcdc");

    d.append("tail");
    const calls = (run: () => void) => {
      log.length = 0;
      run();
      return log.join("");
    };
    expect(calls(() => d.insertBefore(x, x.nextSibling))).toBe("dc");
    expect(calls(() => d.prepend(x))).toBe("dc");
    expect(calls(() => x.before(x))).toBe("dc");
    expect(calls(() => x.after(x))).toBe("dc");
    d.lastChild!.remove();
    expect(calls(() => d.append(x))).toBe("dc");
    // Same parent, other position: still a removal and an insertion.
    const y = d.appendChild(document.createElement("span"));
    expect(calls(() => d.replaceChild(x, y))).toBe("dc");
  });

  it("give addition records their siblings", () => {
    const { document, MutationObserver } = new Window();
    document.body.innerHTML = "<div><b></b><u></u></div>";
    const div = document.querySelector("div")!;
    const [b, u] = [...div.children];
    const observer = new MutationObserver(() => {});
    observer.observe(div, { childList: true });
    const i = document.createElement("i");
    div.insertBefore(i, u);
    const s = div.appendChild(document.createElement("s"));
    div.insertBefore(i, i);
    const added = observer
      .takeRecords()
      .filter((r) => r.addedNodes.length > 0)
      .map((r) => [r.addedNodes[0], r.previousSibling, r.nextSibling]);
    expect(added).toEqual([
      [i, b, u],
      [s, u, null],
      [i, b, u]
    ]);
  });

  it("move into the new node on splitText and back on normalize", () => {
    const { document } = new Window();
    document.body.innerHTML = "<p>abcdef</p>";
    const paragraph = document.querySelector("p")!;
    const text = paragraph.firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 2);
    range.setEnd(text, 5);

    const tail = text.splitText(3);
    expect(points(range)).toEqual([text, 2, tail, 2]);
    paragraph.normalize();
    expect(points(range)).toEqual([text, 2, text, 5]);
    expect(paragraph.childNodes.length).toBe(1);
  });

  it("move with their nodes into another document", () => {
    const { document } = new Window();
    const container = document.createElement("div");
    const child = container.appendChild(document.createElement("span"));
    const range = document.createRange();
    range.selectNode(child);

    const other = document.implementation.createHTMLDocument("");
    other.body.append(container);
    child.remove();
    expect(points(range)).toEqual([container, 0, container, 0]);
  });

  it("surround contents and keep StaticRange points as given", () => {
    const { document, StaticRange } = new Window();
    document.body.innerHTML = "<p>abc</p>";
    const text = document.querySelector("p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 1);
    range.setEnd(text, 2);
    range.surroundContents(document.createElement("em"));
    expect(document.body.innerHTML).toBe("<p>a<em>b</em>c</p>");

    const fixed = new StaticRange({
      startContainer: text,
      startOffset: 5,
      endContainer: text,
      endOffset: 5
    });
    text.remove();
    expect([fixed.startContainer, fixed.startOffset, fixed.collapsed]).toEqual([text, 5, true]);
  });
});

describe("DOM Standard details", () => {
  it("orders disconnected nodes consistently in compareDocumentPosition", () => {
    const { document } = new Window();
    const detached = document.createElement("div");
    const other = document.implementation.createHTMLDocument("").body;
    // DISCONNECTED (1) with PRECEDING (2) one way and FOLLOWING (4) the other.
    for (const node of [detached, other]) {
      const forward = document.body.compareDocumentPosition(node);
      const backward = node.compareDocumentPosition(document.body);
      expect(forward & 1).toBe(1);
      expect(forward & 6).toBe((backward & 6) === 2 ? 4 : 2);
    }
  });

  it("reports collection indices as own properties", () => {
    const { document } = new Window();
    document.body.innerHTML = "<p></p>";
    expect(Object.prototype.hasOwnProperty.call(document.body.childNodes, 0)).toBe(true);
    expect(document.body.childNodes.hasOwnProperty(0)).toBe(true);
    expect(document.getElementsByTagName("p").hasOwnProperty(1)).toBe(false);
  });

  it("inserts next to the first sibling that is not among the nodes", () => {
    const { document } = new Window();
    document.body.innerHTML = "<!--c--><x></x><y></y>";
    const [comment, x, y] = document.body.childNodes;
    comment.after(y, x);
    expect(document.body.innerHTML).toBe("<!--c--><y></y><x></x>");
    x.replaceWith(x, "t");
    expect(document.body.innerHTML).toBe("<!--c--><y></y><x></x>t");
  });

  it("returns live HTMLCollections that are not NodeLists", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "<p></p>";
    const paragraphs = document.getElementsByTagName("p");
    expect(paragraphs).toBeInstanceOf(window.HTMLCollection);
    expect(paragraphs).not.toBeInstanceOf(window.NodeList);
    expect(document.body.childNodes).not.toBeInstanceOf(window.HTMLCollection);
    expect(Object.prototype.toString.call(paragraphs)).toBe("[object HTMLCollection]");
    document.body.append(document.createElement("p"));
    expect(paragraphs.length).toBe(2);
    const svg = document.body.appendChild(
      document.createElementNS("http://www.w3.org/2000/svg", "foreignObject")
    );
    expect([...document.getElementsByTagName("foreignObject")]).toEqual([svg]);
    expect(document.getElementsByTagName("foreignobject").length).toBe(0);
    expect(document.getElementsByTagNameNS("http://www.w3.org/2000/svg", "*").length).toBe(1);
  });

  it("looks up namespaces and converts append() arguments to strings", () => {
    const { document } = new Window();
    const element = document.createElementNS("urn:a", "a:x");
    element.setAttributeNS("http://www.w3.org/2000/xmlns/", "xmlns:b", "urn:b");
    expect(element.lookupNamespaceURI("a")).toBe("urn:a");
    expect(element.lookupPrefix("urn:b")).toBe("b");
    expect(element.isDefaultNamespace(null)).toBe(true);
    element.append(null as unknown as string, 1 as unknown as string);
    expect(element.textContent).toBe("null1");
    expect(document.textContent).toBeNull();
  });

  it("reports compatMode from the doctype and converts CharacterData arguments", () => {
    const { document, DOMParser, Comment } = new Window();
    const parser = new DOMParser();
    expect(parser.parseFromString("<p>", "text/html").compatMode).toBe("BackCompat");
    expect(parser.parseFromString("<!doctype html>", "text/html").compatMode).toBe("CSS1Compat");
    expect(document.implementation.createHTMLDocument("").compatMode).toBe("CSS1Compat");

    const text = document.createTextNode("abc");
    text.data = null as unknown as string;
    expect(text.data).toBe("");
    expect(new Comment(null as unknown as string).data).toBe("null");
    text.data = "abc";
    text.deleteData(1, -1);
    expect(text.data).toBe("a");
    expect(document.createProcessingInstruction("t", "d").textContent).toBe("d");
  });
});
