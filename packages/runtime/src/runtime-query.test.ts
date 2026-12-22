import { compileSelector, parseHtmlDocumentNative, releaseSelector } from "@native-dom/native-core";
import { describe, expect, it } from "vite-plus/test";
import {
  Window,
  type Element,
  type HTMLButtonElement,
  type HTMLFormElement,
  type HTMLElement,
  type HTMLInputElement,
  type HTMLSelectElement,
  type HTMLVideoElement
} from "./index.js";

describe("wrapper metadata binding", () => {
  it("agrees with scalar reads for all node kinds", () => {
    const native = parseHtmlDocumentNative("<!doctype html><main>text</main>");
    const root = native.documentNode();
    const element = native.querySelector(root, "main")!;
    const comment = native.createComment("x");
    const fragment = native.createDocumentFragment();
    const out = new Float64Array(3).fill(-42);
    const check = (id: number) => {
      expect(native.readNodeMetadata(id, out)).toBe(native.nodeName(id));
      expect([...out]).toEqual([native.nodeType(id), native.elementNamespaceCode(id), -42]);
    };
    for (const id of [
      root,
      native.documentType()!,
      element,
      native.firstChild(element)!,
      comment,
      fragment
    ]) {
      check(id);
    }
    native.appendChild(fragment, comment);
    check(comment);
    native.removeChild(fragment, comment);
    check(comment);
    expect(() => native.readNodeMetadata(root, new Float64Array(1))).toThrow();
  });
});

describe("compiled selector binding", () => {
  const html = "<ul><li class=a>1</li><li>2</li><li class=a>3</li></ul><p>x</p>";

  it("writes ordered results into a caller range and reports overflow", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    const handle = compileSelector("li");
    const expected = native.querySelectorAll(root, "li");
    expect(expected).toHaveLength(3);
    const out = new Float64Array(8).fill(-1);

    expect(native.querySelectorAllInto(root, handle, out, 2, 3)).toBe(3);
    expect([...out]).toEqual([-1, -1, ...expected, -1, -1, -1]);

    // Too little room: the full count comes back and nothing outside the range is written.
    out.fill(-1);
    expect(native.querySelectorAllInto(root, handle, out, 1, 2)).toBe(3);
    expect([out[0], ...out.subarray(3)]).toEqual([-1, -1, -1, -1, -1, -1]);
    expect(native.querySelectorAllInto(root, handle, out, 8, 0)).toBe(3);

    expect(native.querySelectorCompiled(root, handle)).toBe(expected[0]);
    expect(native.matchesSelectorCompiled(expected[1], handle)).toBe(true);
    expect(native.matchesSelectorCompiled(root, handle)).toBe(false);
    expect(native.closestCompiled(expected[1], handle)).toBe(expected[1]);
    releaseSelector(handle);
  });

  it("shares compiled selectors across documents", () => {
    const handle = compileSelector("li.a");
    const out = new Float64Array(4);
    for (const native of [
      parseHtmlDocumentNative(html),
      parseHtmlDocumentNative(`<b>${html}</b>`)
    ]) {
      const root = native.documentNode();
      const count = native.querySelectorAllInto(root, handle, out, 0, out.length);
      expect([...out.subarray(0, count)]).toEqual(native.querySelectorAll(root, "li.a"));
    }
    releaseSelector(handle);
  });

  it("rejects shared, detached, out-of-range, and non-Float64Array buffers", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    const handle = compileSelector("li");
    const query = (out: unknown, offset = 0, capacity = 2) =>
      native.querySelectorAllInto(root, handle, out as Float64Array, offset, capacity);

    expect(() => query(new Float64Array(new SharedArrayBuffer(32)))).toThrow(
      "result arrays must use a non-shared ArrayBuffer"
    );
    const buffer = new ArrayBuffer(32);
    const detached = new Float64Array(buffer);
    structuredClone(buffer, { transfer: [buffer] });
    expect(() => query(detached)).toThrow("result array buffer is detached");
    expect(() => query(new Float64Array(4), 3, 2)).toThrow(
      "result range is outside the Float64Array"
    );
    expect(() => query(new Float64Array(4), 0xffff_ffff, 2)).toThrow(
      "result range is outside the Float64Array"
    );
    expect(() => query(new Uint32Array(4))).toThrow("expected a Float64Array");
    expect(() => query([0, 0, 0])).toThrow("expected a Float64Array");
    expect(() => query(new Float64Array(4).buffer)).toThrow("expected a Float64Array");
    // A resizable buffer is read at its length on entry; it cannot change during the call.
    const ResizableArrayBuffer = ArrayBuffer as unknown as new (
      byteLength: number,
      options: { maxByteLength: number }
    ) => ArrayBuffer;
    const resizable = new Float64Array(new ResizableArrayBuffer(32, { maxByteLength: 64 }));
    expect(query(resizable, 0, 4)).toBe(3);
    expect([...resizable.subarray(0, 3)]).toEqual(native.querySelectorAll(root, "li"));
    releaseSelector(handle);
  });

  it("rejects released and unknown selector handles", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    const out = new Float64Array(4);
    const handle = compileSelector("li");
    expect(releaseSelector(handle)).toBe(true);
    expect(releaseSelector(handle)).toBe(false);
    expect(() => native.querySelectorCompiled(root, handle)).toThrow("unknown selector handle");
    expect(() => native.querySelectorAllInto(root, handle, out, 0, 4)).toThrow(
      "unknown selector handle"
    );
    expect(() => native.matchesSelectorCompiled(root, 0)).toThrow("unknown selector handle");
    expect(() => native.closestCompiled(root, -1)).toThrow("unknown selector handle");

    // A new selector may reuse the slot, but never the released handle.
    const reused = compileSelector("p");
    expect(reused).not.toBe(handle);
    expect(() => native.querySelectorCompiled(root, handle)).toThrow("unknown selector handle");
    expect(native.querySelectorCompiled(root, reused)).toBe(native.querySelector(root, "p"));
    releaseSelector(reused);
  });

  it("reports invalid selectors like the string API", () => {
    const native = parseHtmlDocumentNative(html);
    const root = native.documentNode();
    for (const selector of ["", "[1", "1", "a,,b", "::foo", "a >"]) {
      let expected: unknown;
      try {
        native.querySelectorAll(root, selector);
      } catch (error) {
        expected = error;
      }
      expect(expected).toBeInstanceOf(Error);
      expect(() => compileSelector(selector)).toThrow((expected as Error).message);
    }
  });
});

describe("single-node selector caches", () => {
  it("searches the tree and attributes left by closest() argument conversion", () => {
    const { document } = new Window();
    const other = document.implementation.createHTMLDocument("new");
    other.body.className = "new";
    const target = document.body.appendChild(document.createElement("div"));
    let calls = 0;
    expect(
      target.closest({
        toString() {
          calls++;
          other.body.appendChild(target);
          return ".new";
        }
      } as unknown as string)
    ).toBe(other.body);
    expect(calls).toBe(1);
    const detached = document.createElement("div");
    expect(
      detached.closest({
        toString() {
          detached.id = "new";
          return "#new";
        }
      } as unknown as string)
    ).toBe(detached);
    const failure = new Error("conversion failed");
    expect(() =>
      detached.closest({
        toString() {
          throw failure;
        }
      } as unknown as string)
    ).toThrow(failure);
  });

  it("answer each node separately and refresh after a mutation", () => {
    const { document } = new Window(
      "<section class=a><p id=x><span id=s1></span></p></section><p id=y><span id=s2></span></p>"
    );
    const s1 = document.getElementById("s1")!;
    const s2 = document.getElementById("s2")!;
    for (let round = 0; round < 2; round++) {
      expect(s1.closest(".a")?.localName).toBe("section");
      expect(s2.closest(".a")).toBeNull();
      expect(s1.matches(".a *")).toBe(true);
      expect(s2.matches(".a *")).toBe(false);
      expect(document.querySelector(".a span")?.id).toBe("s1");
    }
    document.getElementById("y")!.className = "a";
    document.querySelector("section")!.className = "b";
    expect(s1.closest(".a")).toBeNull();
    expect(s2.closest(".a")?.id).toBe("y");
    expect(s2.matches(".a *")).toBe(true);
    expect(s1.matches(".a *")).toBe(false);
    expect(document.querySelector(".a span")?.id).toBe("s2");
  });

  it("keep matches() results apart when slots collide and selector handles are reused", () => {
    const { document } = new Window("");
    const nodes: Element[] = [];
    for (let index = 0; index < 64; index++) {
      const node = document.createElement("i");
      node.className = `c${index}`;
      document.body.append(node);
      nodes.push(node);
    }
    // More selectors than the compiled-selector cache keeps, so handles are released and
    // reused, and more results than the matches() table has slots.
    for (let round = 0; round < 2; round++) {
      for (let selector = 0; selector < 1100; selector++) {
        const target = selector % 64;
        for (const index of [target, (target + 1) % 64]) {
          expect(nodes[index].matches(`.c${target}, .unused${selector}`)).toBe(index === target);
        }
      }
    }
  });

  it("keep matches() results apart between documents", () => {
    const window = new Window('<div class="a"></div>');
    const parser = new window.DOMParser();
    const first = parser.parseFromString('<div class="b"></div>', "text/html");
    const second = parser.parseFromString('<div class="a"></div>', "text/html");
    const own = window.document.querySelector("div")!;
    const firstDiv = first.querySelector("div")!;
    const secondDiv = second.querySelector("div")!;
    // The documents share one table, and their divs can have the same node id.
    expect(own.matches(".a")).toBe(true);
    expect(firstDiv.matches(".a")).toBe(false);
    expect(secondDiv.matches(".a")).toBe(true);
    expect(own.matches(".a")).toBe(true);
    firstDiv.className = "a";
    expect(firstDiv.matches(".a")).toBe(true);
    secondDiv.className = "b";
    expect(secondDiv.matches(".a")).toBe(false);
    expect(firstDiv.matches(".a")).toBe(true);
    expect(own.matches(".a")).toBe(true);
  });
});

describe("element name case", () => {
  it("lowercases only ASCII letters", () => {
    const { document } = new Window();
    // U+212A KELVIN SIGN, which full Unicode lowercasing maps to "k".
    expect(document.createElement("DIVK").localName).toBe("divK");
    expect(document.createElementNS(null, "X").localName).toBe("X");
  });

  // Expected counts are Chromium 159's.
  it("matches type selectors case-sensitively outside HTML elements in HTML documents", () => {
    const { document, DOMParser } = new Window();
    const xml = new DOMParser().parseFromString(
      '<root><Item/><item/><svg xmlns="http://www.w3.org/2000/svg"><linearGradient/></svg>' +
        '<DIV xmlns="http://www.w3.org/1999/xhtml"/><span xmlns="http://www.w3.org/1999/xhtml"/></root>',
      "application/xml"
    );
    const count = (
      root: { querySelectorAll(selector: string): { length: number } },
      selector: string
    ) => root.querySelectorAll(selector).length;
    const xmlCounts = ["item", "ITEM", "Item", "root > Item", "Item, x", "lineargradient"];
    expect(xmlCounts.map((selector) => count(xml, selector))).toEqual([1, 0, 1, 1, 1, 0]);
    // <Item> and <item> are different types.
    const ofType = ["item:nth-of-type(1)", "Item:last-of-type", "item:only-of-type"];
    expect(ofType.map((selector) => count(xml, selector))).toEqual([1, 1, 1]);
    expect(["linearGradient", "div", "DIV", "span", "SPAN"].map((s) => count(xml, s))).toEqual([
      1, 0, 1, 1, 0
    ]);
    const item = xml.querySelector("Item")!;
    expect(["Item", "item", "ITEM", "*|Item", ":is(item)"].map((s) => item.matches(s))).toEqual([
      true,
      false,
      false,
      true,
      false
    ]);
    expect(item.closest("item")).toBeNull();
    expect(item.closest("Item")).toBe(item);

    // In an HTML document an element outside the HTML namespace matches ignoring case,
    // and an HTML element matches the lowercased selector against its name as created.
    document.body.innerHTML = "<svg><linearGradient></linearGradient></svg>";
    const html = document.createElementNS("http://www.w3.org/1999/xhtml", "ABC");
    document.body.append(html, document.createElementNS("http://www.w3.org/2000/svg", "FooBar"));
    const htmlCounts = ["lineargradient", "LINEARGRADIENT", "linearGradient", "foobar", "FOOBAR"];
    expect(htmlCounts.map((selector) => count(document, selector))).toEqual([1, 1, 1, 1, 1]);
    expect(["abc", "ABC", "body > abc"].map((selector) => count(document, selector))).toEqual([
      0, 0, 0
    ]);
    expect(html.matches("ABC")).toBe(false);
  });

  // Expected styles are Chromium 159's.
  it("styles by type selectors with the same case rules", () => {
    const window = new Window();
    const { document } = window;
    const style = document.createElement("style");
    // Each rule sets a different property that doesn't inherit, named by its letter.
    const properties = {
      a: "margin-top",
      b: "margin-right",
      c: "margin-bottom",
      d: "margin-left",
      e: "padding-top",
      f: "padding-right",
      g: "padding-bottom"
    };
    style.textContent =
      "linearGradient { margin-top: 1px } lineargradient { margin-right: 1px }" +
      " ABC { margin-bottom: 1px } abc { margin-left: 1px } linearGradient > stop { padding-top: 1px }" +
      " abc > i { padding-right: 1px } x:nth-of-type(2) { padding-bottom: 1px }";
    document.head.append(style);
    document.body.innerHTML = "<svg><linearGradient><stop></stop></linearGradient></svg>";
    const html = (name: string) => document.createElementNS("http://www.w3.org/1999/xhtml", name);
    const svg = (name: string) => document.createElementNS("http://www.w3.org/2000/svg", name);
    const upper = html("ABC");
    const lower = html("abc");
    upper.append(document.createElement("i"));
    lower.append(document.createElement("i"));
    const box = html("div");
    box.append(html("X"), html("x"), html("x"));
    document.body.append(upper, lower, svg("LinearGradient"), box);
    const show = (element: Element) =>
      Object.entries(properties)
        .filter(
          ([, property]) => window.getComputedStyle(element).getPropertyValue(property) === "1px"
        )
        .map(([key]) => key)
        .join("");
    const [gradient, stop] = document.querySelectorAll("linearGradient, stop");
    expect([gradient, stop, upper, lower].map(show)).toEqual(["ab", "e", "", "cd"]);
    expect([upper.firstChild, lower.firstChild].map((i) => show(i as Element))).toEqual(["", "f"]);
    // Created as LinearGradient, outside the HTML namespace: matches ignoring case.
    expect(show(document.body.children[3]!)).toBe("ab");
    // <X> and <x> are different types, so the second <x> is the third child.
    expect([...box.children].map(show)).toEqual(["", "", "g"]);
  });
});

describe("querySelectorAll result storage", () => {
  const rows = (count: number, className = "row") =>
    Array.from(
      { length: count },
      (_, index) => `<li class="${className}" id="r${index}">${index}</li>`
    ).join("");
  const ids = (list: Iterable<Element>) => Array.from(list, (element) => element.id);

  it("returns a fresh static list that keeps its members and order", () => {
    const window = new Window(`<ul>${rows(30)}</ul>`);
    const { document } = window;
    const first = document.querySelectorAll("li");
    const again = document.querySelectorAll("li");
    expect(again).not.toBe(first);
    expect(again.item(3)).toBe(first.item(3));
    const members = [...first];
    const expected = ids(first);

    // Mutations and other queries, enough to fill several result pages.
    document.querySelector("ul")!.removeChild(members[0]);
    members[1].className = "other";
    document.querySelector("ul")!.insertAdjacentHTML("afterbegin", rows(5, "new"));
    for (let index = 0; index < 400; index++) {
      expect(document.querySelectorAll(index % 2 ? "li" : ".row")).toHaveLength(
        index % 2 ? 34 : 28
      );
    }
    for (let index = 0; index < 40; index++) {
      document.body.querySelectorAll("*");
    }

    expect(first).toHaveLength(30);
    expect(ids(first)).toEqual(expected);
    expect([...first]).toEqual(members);
    expect((first as unknown as Element[])[0]).toBe(members[0]);
    expect(first.item(0)!.isConnected).toBe(false);
    expect(ids(document.querySelectorAll("li")).slice(0, 6)).toEqual([
      "r0",
      "r1",
      "r2",
      "r3",
      "r4",
      "r1"
    ]);
  });

  it("holds results larger than a page in order", () => {
    const window = new Window(`<ul>${rows(3000)}</ul><ol>${rows(1500, "big")}</ol>`);
    const { document } = window;
    const small = document.querySelectorAll("ol li:nth-child(-n+3)");
    const all = document.querySelectorAll("ul li");
    const big = document.querySelectorAll(".big");
    expect(all).toHaveLength(3000);
    expect(big).toHaveLength(1500);
    expect(all.item(0)!.id).toBe("r0");
    expect(all.item(2999)!.id).toBe("r2999");
    expect(all.item(3000)).toBeNull();
    expect(big.item(1499)!.id).toBe("r1499");
    expect(big.item(1499)!.parentElement!.localName).toBe("ol");
    expect(ids(small)).toEqual(["r0", "r1", "r2"]);
    expect(small.item(2)!.parentElement!.localName).toBe("ol");
  });

  it("keeps a singleton snapshot when later queries reuse its storage", () => {
    const { document } = new Window(`<ul>${rows(600)}</ul>`);
    const first = document.querySelectorAll("#r0");
    const node = document.getElementById("r0")!;
    expect(first.item(0)).toBe(node);
    expect(first.item(1)).toBeNull();

    node.removeAttribute("id");
    expect(document.querySelectorAll("#r0")).toHaveLength(0);
    expect(document.querySelectorAll("li")).toHaveLength(600);
    const secondNode = document.getElementById("r1")!;
    expect(document.querySelectorAll("#r1").item(0)).toBe(secondNode);
    expect([...first]).toEqual([node]);
  });

  it("re-sizes a repeated query whose result grows or shrinks", () => {
    const window = new Window(`<ul>${rows(600)}</ul>`);
    const { document } = window;
    const items = [...document.querySelectorAll("li")];
    const lists = [document.querySelectorAll(".row")];
    // Shrink to an inline id and grow back past the size of a page of its own.
    for (const keep of [5, 600, 1, 0, 300, 2]) {
      items.forEach((item, index) => {
        item.className = index < keep ? "row" : "";
      });
      lists.push(document.querySelectorAll(".row"));
      document.querySelectorAll("ul > li:nth-child(-n+40)");
    }
    expect(lists.map((list) => list.length)).toEqual([600, 5, 600, 1, 0, 300, 2]);
    for (const list of lists) {
      expect(ids(list)).toEqual(Array.from({ length: list.length }, (_, index) => `r${index}`));
    }
  });

  it("keeps a list intact when its callbacks query again", () => {
    const window = new Window(`<ul>${rows(40)}</ul>`);
    const { document } = window;
    const list = document.querySelectorAll("li");
    const seen: string[] = [];
    list.forEach((item, position) => {
      seen.push(item.id);
      item.className = "touched";
      // Nested queries that return other ids, between reads of the list.
      for (let index = 0; index < 60; index++) {
        document.querySelectorAll(index % 2 ? "li.touched" : `li:nth-child(n+${position + 2})`);
        document.querySelector("li:last-child");
        item.closest("ul");
        item.matches(".row");
      }
    });
    expect(seen).toEqual(Array.from({ length: 40 }, (_, index) => `r${index}`));
    expect(document.querySelectorAll(".row")).toHaveLength(0);
    expect(ids(list)).toEqual(seen);
  });

  it("keeps a list intact when a custom element constructor queries", () => {
    const window = new Window(`<x-probe id="a"></x-probe><x-probe id="b"></x-probe>${rows(10)}`);
    const { document } = window;
    const probes = document.querySelectorAll("x-probe");
    const nested: number[] = [];
    window.customElements.define(
      "x-probe",
      class extends window.HTMLElement {
        constructor() {
          super();
          for (let index = 0; index < 300; index++) {
            nested.push(document.querySelectorAll(`li:nth-child(n+${(index % 9) + 2})`).length);
          }
        }
      }
    );
    const created = document.createElement("x-probe");
    created.id = "c";
    document.body.append(created);
    expect(ids(probes)).toEqual(["a", "b"]);
    expect(ids(document.querySelectorAll("x-probe"))).toEqual(["a", "b", "c"]);
    expect(nested.length).toBeGreaterThanOrEqual(900);
    expect(Math.max(...nested)).toBe(10);
  });

  it("wraps each list's ids with its own document", () => {
    const left = new Window(`<p id="left">L</p>${rows(3)}`).document;
    const right = new Window(`<section>${rows(5)}</section><p id="right">R</p>`).document;
    const leftItems = left.querySelectorAll("li, p");
    const rightItems = right.querySelectorAll("li, p");
    for (let index = 0; index < 100; index++) {
      left.querySelectorAll("li");
      right.querySelectorAll("p");
    }
    expect(ids(leftItems)).toEqual(["left", "r0", "r1", "r2"]);
    expect(ids(rightItems)).toEqual(["r0", "r1", "r2", "r3", "r4", "right"]);
    expect(leftItems.item(0)!.ownerDocument).toBe(left);
    expect(rightItems.item(5)!.ownerDocument).toBe(right);
  });

  it("keeps adopted members in a list from the source document", () => {
    const source = new Window(`<ul>${rows(3)}</ul>`).document;
    const target = new Window("<main></main>").document;
    const list = source.querySelectorAll("li");
    const moved = list.item(1)!;
    target.querySelector("main")!.append(moved);
    expect(list.item(1)).toBe(moved);
    expect(moved.ownerDocument).toBe(target);
    expect(ids(source.querySelectorAll("li"))).toEqual(["r0", "r2"]);
    expect(target.querySelectorAll("li").item(0)).toBe(moved);
  });

  it("filters runtime-only selectors and reports invalid selectors", () => {
    const window = new Window(
      `<input type="checkbox" id="a" checked><input type="checkbox" id="b"><div Title="X" id="c"></div>`
    );
    const { document } = window;
    (document.getElementById("b") as HTMLElement & { checked: boolean }).checked = true;
    (document.getElementById("a") as HTMLElement & { checked: boolean }).checked = false;
    expect(ids(document.querySelectorAll("input:checked"))).toEqual(["b"]);
    expect(document.querySelector("input:checked")!.id).toBe("b");
    expect(ids(document.querySelectorAll('#a, [title="x" i]'))).toEqual(["a", "c"]);
    expect(() => document.querySelectorAll("[1")).toThrow("'[1' is not a valid selector");
    expect(() => document.body.querySelector("1")).toThrow("'1' is not a valid selector");
    expect(() => document.body.matches("..x")).toThrow("'..x' is not a valid selector");
    expect(() => document.body.closest("[1")).toThrow("'[1' is not a valid selector");
    for (const query of [
      () => document.querySelector("[1"),
      () => document.body.querySelectorAll("1"),
      () => document.body.matches("..x"),
      () => document.body.closest("[1")
    ]) {
      expect(query).toThrow(expect.objectContaining({ name: "SyntaxError" }));
    }
  });

  it("matches structural pseudos, links and attribute flags in their selector branches", () => {
    const { document } = new Window(`
      <main><div data-kind="ÉX"><span id="nested"></span></div>
      <span id="space"> </span><span id="comment"><!-- empty --></span>
      <a id="link" href="#">link</a><a id="anchor">anchor</a>
      <ul><li class="pick" id="one"></li><li></li><li class="pick" id="two"></li></ul></main>
    `);
    const selector =
      ':is([data-kind$="x"/**/i] > span, span:empty, a:any-link, li:nth-child(2 of .pick))';
    expect(ids(document.querySelectorAll(selector))).toEqual(["nested", "comment", "link", "two"]);
    expect(ids(document.querySelectorAll('[data-kind="éx" i] > span'))).toEqual([]);
    expect(ids(document.querySelectorAll('span:not([id="NESTED" i]):empty'))).toEqual(["comment"]);
    const nested = document.querySelector("[data-kind$=x i] > span")!;
    expect(nested.id).toBe("nested");
    expect(nested.matches("[data-kind$=x i] > span")).toBe(true);
    expect(nested.closest("[data-kind$=x i]")).toBe(nested.parentNode);
    // CSS Syntax closes an unterminated block at the end of input, as in Chromium.
    expect(() => document.querySelectorAll("button:not([type]")).not.toThrow();
  });

  it("evaluates checkedness inside selector branches and invalidates all query caches", () => {
    const window = new Window(`
      <form id="form"><label id="label"><input id="a" type="checkbox" checked></label>
      <input id="b" type="checkbox"><input id="text" checked><span id="keep"></span></form>
    `);
    const { document } = window;
    const a = document.querySelector("#a") as HTMLInputElement;
    const b = document.querySelector("#b") as HTMLInputElement;
    const form = document.querySelector("form") as HTMLFormElement;
    const selector = ":is(label:has(> input:checked), #keep)";
    const snapshot = document.querySelectorAll(selector);
    expect(ids(snapshot)).toEqual(["label", "keep"]);
    expect(ids(document.querySelectorAll("input[type=checkbox]:not(:checked)"))).toEqual(["b"]);
    expect(form.matches(":has(> label input:checked)")).toBe(true);
    expect(a.closest("label:has(> :checked)")?.id).toBe("label");
    a.checked = false;
    b.checked = true;
    expect(ids(document.querySelectorAll(selector))).toEqual(["keep"]);
    expect(ids(snapshot)).toEqual(["label", "keep"]);
    expect(document.querySelector(":checked")).toBe(b);
    expect(form.matches(":has(> label input:checked)")).toBe(false);
    expect(a.closest("label:has(> :checked)")).toBeNull();
    expect(ids(document.querySelectorAll("input:CHECKED"))).toEqual(["b"]);
    expect(ids(document.querySelectorAll(String.raw`input:ch\65 cked`))).toEqual(["b"]);

    const clone = b.cloneNode() as HTMLInputElement;
    expect(clone.matches(":checked")).toBe(true);
    const other = new Window().document;
    other.body.append(b);
    expect(other.querySelector(":checked")).toBe(b);
    expect(document.querySelector(":checked")).toBeNull();
    form.reset();
    expect(document.querySelector(":checked")).toBe(a);
  });

  it("closes unterminated strings and blocks at the end of a selector", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = '<nav><a data-type="page" class="x">1</a><b>2</b></nav>';
    const link = document.querySelector("a")!;
    // Each accepted by Chromium.
    for (const selector of [
      '[data-type="page"',
      "[data-type=page",
      "[data-type",
      '[data-type="page',
      ":is(a",
      "a:not(.y",
      "nav [data-type"
    ]) {
      expect(link.matches(selector)).toBe(true);
      expect(document.querySelector(selector)).toBe(link);
      expect(link.closest(selector)).toBe(link);
    }
    // Still invalid once closed: attribute names must be identifiers.
    for (const selector of ["[1", "[1]", "[-1]", "[", "("]) {
      expect(() => document.querySelectorAll(selector)).toThrow("is not a valid selector");
    }
    expect(document.querySelectorAll("[-a], [_a], [data-type]").length).toBe(1);
  });

  it("sees radio activation inside callbacks and rolls selector state back on cancellation", () => {
    const { document } = new Window(
      '<form><input type="radio" id="a" name="r" checked><input type="radio" id="b" name="r"></form>'
    );
    const a = document.querySelector("#a") as HTMLInputElement;
    const b = document.querySelector("#b") as HTMLInputElement;
    const selector = "form > input:checked";
    expect(document.querySelector(selector)).toBe(a);
    let matched: Element | null = null;
    b.addEventListener(
      "click",
      (event) => {
        matched = document.querySelector(selector);
        event.preventDefault();
      },
      { once: true }
    );
    b.click();
    expect(matched).toBe(b);
    expect(document.querySelector(selector)).toBe(a);
    b.click();
    expect(document.querySelector(selector)).toBe(b);
  });

  it("matches select defaults and option changes without using selected attributes as live state", () => {
    const { document } = new Window(
      '<select id="s"><option id="a"></option><optgroup><option id="b"></option></optgroup></select>'
    );
    const select = document.querySelector("select") as HTMLSelectElement;
    const selector = "select:has(option:checked)";
    expect(document.querySelector(selector)).toBe(select);
    expect(ids(select.querySelectorAll(":checked"))).toEqual(["a"]);
    select.selectedIndex = 1;
    expect(ids(select.querySelectorAll(":checked"))).toEqual(["b"]);
    expect(select.options!.item(1)!.hasAttribute("selected")).toBe(false);
    select.selectedIndex = -1;
    expect(document.querySelector(selector)).toBeNull();
    select.options!.item(0)!.selected = true;
    expect(document.querySelector(selector)).toBe(select);
  });

  it("matches focus on ancestors' selector branches and retargets it through shadow hosts", () => {
    const { document } = new Window(
      '<main id="main"><div id="host"></div><button id="outside"></button></main>'
    );
    const host = document.querySelector("#host")!;
    const outside = document.querySelector("#outside") as HTMLButtonElement;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = '<section><input id="inside"></section>';
    const inside = shadow.querySelector("input") as HTMLInputElement;
    const branch = "main:has(> :focus) > :not(:focus)";
    expect(ids(document.querySelectorAll(branch))).toEqual([]);
    inside.focus();
    expect(ids(document.querySelectorAll(branch))).toEqual(["outside"]);
    expect(document.querySelector(":focus")).toBe(host);
    expect(shadow.querySelector("section > :focus-visible")).toBe(inside);
    outside.focus();
    expect(ids(document.querySelectorAll(branch))).toEqual(["host"]);
    expect(shadow.querySelector(":focus")).toBeNull();
    outside.remove();
    expect(document.activeElement).toBe(document.body);
    expect(document.querySelector(":focus")).toBeNull();
    expect(document.body.matches(":focus")).toBe(false);
    expect(document.querySelector(":focus-within")).toBeNull();
    expect(outside.matches(":focus")).toBe(false);
  });

  it("returns indexed Servo matches in tree order and keeps snapshots after mutation", () => {
    const { document } = new Window(
      '<main><i class="pick" id="a"></i><i class="pick" id="b"></i></main>'
    );
    const main = document.querySelector("main")!;
    const snapshot = main.querySelectorAll(".pick:empty");
    main.prepend(document.getElementById("b")!);
    expect(main.querySelector(".pick:empty")?.id).toBe("b");
    expect(ids(main.querySelectorAll(".pick:empty"))).toEqual(["b", "a"]);
    expect(ids(snapshot)).toEqual(["a", "b"]);
  });

  it("keeps the form state of nodes document.write() detached out of the new document", () => {
    const { document } = new Window(
      '<input id="old" type="checkbox"><select><option id="old-option">x</option></select>'
    );
    const old = document.querySelector("#old") as HTMLInputElement;
    const option = document.querySelector("#old-option") as HTMLElement;
    const detached = document.createElement("input") as HTMLInputElement;
    document.write(
      '<input id="new" type="checkbox"><select><option id="new-option">x</option></select>'
    );

    // The old nodes stay, detached: the old select selects its only option again, as in
    // Chromium.
    old.checked = true;
    detached.checked = true;
    option.selected = false;
    expect(old.checked).toBe(true);
    expect(detached.checked).toBe(true);
    expect(option.selected).toBe(true);
    expect(ids(document.querySelectorAll(":checked"))).toEqual(["new-option"]);
    const current = document.querySelector("#new") as HTMLInputElement;
    current.checked = true;
    expect(ids(document.querySelectorAll(":checked"))).toEqual(["new", "new-option"]);
  });

  it("retains XML type-name compatibility and keeps XML attributes case-sensitive", () => {
    const window = new Window();
    const xml = new window.DOMParser().parseFromString(
      '<Feed><Item id="one"/><Item id="two"/></Feed>',
      "application/xml"
    );
    expect(ids(xml.querySelectorAll("Item"))).toEqual(["one", "two"]);
    xml.querySelector("Item")!.setAttribute("Name", "VaLuE");
    expect(ids(xml.querySelectorAll('Item[Name="value" i]:first-child'))).toEqual(["one"]);
    expect(ids(xml.querySelectorAll("Item[name]"))).toEqual([]);
    expect(ids(xml.querySelectorAll("Item:first-child"))).toEqual(["one"]);
    expect(ids(xml.querySelectorAll(":scope > Item:first-child"))).toEqual(["one"]);
    expect(ids(xml.querySelectorAll(":root > Item:last-child"))).toEqual(["two"]);
    const xhtml = new window.DOMParser().parseFromString(
      '<input xmlns="http://www.w3.org/1999/xhtml" type="checkbox"/>',
      "application/xhtml+xml"
    );
    expect(xhtml.querySelector("input[type=CHECKBOX]")).toBeNull();
    expect(xhtml.querySelector("input[type=CHECKBOX]:empty")).toBeNull();
    expect(xhtml.querySelector("input[type=CHECKBOX i]:empty")).not.toBeNull();
  });

  it("matches :disabled and :enabled only on form controls and form-associated custom elements", () => {
    // Chromium: a disabled attribute on any other element matches neither.
    const window = new Window(
      '<main><div id="d" disabled></div><my-el id="custom" disabled></my-el>' +
        '<fieldset disabled><x-face id="in-fieldset"></x-face></fieldset>' +
        '<x-face id="face" disabled></x-face><x-face id="enabled"></x-face></main>' +
        "<style>x-face:disabled { width: 7px }</style>"
    );
    const { document } = window;
    expect(ids(document.querySelectorAll("div:disabled"))).toEqual([]);
    expect(ids(document.querySelectorAll("div:disabled:first-child"))).toEqual([]);
    expect(ids(document.querySelectorAll("div:enabled"))).toEqual([]);
    expect(ids(document.querySelectorAll("my-el:disabled"))).toEqual([]);
    expect(ids(document.querySelectorAll("x-face:disabled, x-face:enabled"))).toEqual([]);

    window.customElements.define("my-el", class extends window.HTMLElement {});
    window.customElements.define(
      "x-face",
      class extends window.HTMLElement {
        static formAssociated = true;
      }
    );
    expect(ids(document.querySelectorAll("my-el:disabled, my-el:enabled"))).toEqual([]);
    expect(ids(document.querySelectorAll("x-face:disabled"))).toEqual(["in-fieldset", "face"]);
    expect(ids(document.querySelectorAll("x-face:disabled:not(:focus)"))).toEqual([
      "in-fieldset",
      "face"
    ]);
    expect(ids(document.querySelectorAll("x-face:enabled"))).toEqual(["enabled"]);
    const face = document.getElementById("face")!;
    expect(window.getComputedStyle(face).width).toBe("7px");
    face.removeAttribute("disabled");
    expect(face.matches(":enabled")).toBe(true);
    expect(window.getComputedStyle(face).width).toBe("auto");
    const created = document.createElement("x-face");
    created.setAttribute("disabled", "");
    expect(created.matches(":disabled")).toBe(true);
  });

  it("matches controls disabled by a fieldset, except in its first legend", () => {
    const window = new Window(
      '<fieldset disabled><legend><button id="in-legend"></button></legend>' +
        '<button id="trigger"></button></fieldset><button id="out"></button>' +
        "<style>button:disabled { width: 7px }</style>"
    );
    const { document } = window;
    const trigger = document.getElementById("trigger")!;
    expect(ids(document.querySelectorAll("button:disabled"))).toEqual(["trigger"]);
    expect(ids(document.querySelectorAll("button:enabled"))).toEqual(["in-legend", "out"]);
    expect(trigger.matches(":disabled")).toBe(true);
    expect(trigger.closest(":enabled")).toBeNull();
    expect(window.getComputedStyle(trigger).width).toBe("7px");
    document.querySelector("fieldset")!.removeAttribute("disabled");
    expect(trigger.matches(":disabled")).toBe(false);
    expect(window.getComputedStyle(trigger).width).toBe("auto");
  });

  it("uses consistent scope for documents, elements and fragments", () => {
    const { document } = new Window('<ul><li id="a"></li><li id="b"></li></ul>');
    const tags = (selector: string) =>
      [...document.querySelectorAll(selector)].map((node) => node.localName);
    expect(tags(":scope")).toEqual(["html"]);
    expect(tags(":scope > *")).toEqual(["head", "body"]);
    expect(tags(":scope > :first-child")).toEqual(["head"]);
    const list = document.querySelector("ul")!;
    expect(ids(list.querySelectorAll(":scope > li:first-child"))).toEqual(["a"]);
    const fragment = document.createDocumentFragment();
    fragment.append(...list.children);
    expect(ids(fragment.querySelectorAll("li:first-child"))).toEqual(["a"]);
    expect(ids(fragment.querySelectorAll(":scope > li"))).toEqual([]);
    expect(ids(fragment.querySelectorAll(":scope > li:first-child"))).toEqual([]);
  });

  it("uses HTML attribute case rules across paths and rejects malformed flags", () => {
    const { document } = new Window('<input id="a" type="checkbox" checked data-v="1">');
    for (const selector of [
      "input[type=CHECKBOX]",
      "input[type=CHECKBOX]:checked",
      "[type^=CHECK]",
      "input[type$=BOX]",
      "input[type*=ECK]",
      'input[data-v="1"/**/i]'
    ]) {
      expect(ids(document.querySelectorAll(selector))).toEqual(["a"]);
    }
    // Chromium 158 doesn't parse the `s` flag.
    expect(() => document.querySelector("input[type=CHECKBOX s]")).toThrow(
      "is not a valid selector"
    );
    for (const selector of ["[data-v=1 i]", "[data-v=1 i extra]", '[data-v="1" i extra]']) {
      expect(() => document.querySelectorAll(selector)).toThrow("is not a valid selector");
    }
  });

  it("reads items like an array of ids", () => {
    const window = new Window(`<ul>${rows(3)}</ul>`);
    const list = window.document.querySelectorAll("li");
    const item = (index: unknown) => list.item(index as number)?.id ?? null;
    expect([item(0), item(2), item(-0), item("1")]).toEqual(["r0", "r2", "r0", "r1"]);
    // WebIDL's unsigned long conversion, as in Chromium: -1 is 2 ** 32 - 1, "x" and NaN are 0.
    expect([item(3), item(-1), item(1.5), item(NaN), item("01"), item(" 1"), item("x")]).toEqual([
      null,
      null,
      "r1",
      "r0",
      "r1",
      "r1",
      "r0"
    ]);
    expect(Object.keys(list)).toEqual(["0", "1", "2"]);
    expect(2 in list).toBe(true);
    expect(3 in list).toBe(false);
    expect(Array.prototype.map.call(list, (element: Element) => element.id)).toEqual([
      "r0",
      "r1",
      "r2"
    ]);
    expect(window.document.querySelectorAll("nothing")).toHaveLength(0);
  });

  it("does not let internal queries reuse a published range", () => {
    const window = new Window(`<fieldset><input id="i1"><input id="i2"></fieldset>${rows(4)}`);
    const { document } = window;
    const list = document.querySelectorAll("li");
    const fieldset = document.querySelector("fieldset") as HTMLElement & {
      elements: Iterable<Element>;
    };
    for (let index = 0; index < 100; index++) {
      expect(ids(fieldset.elements)).toEqual(["i1", "i2"]);
    }
    expect(ids(list)).toEqual(["r0", "r1", "r2", "r3"]);
  });
});

describe("form pseudo-classes", () => {
  // Expected values from Chromium.
  const html = `<style>input:invalid { color: rgb(255, 0, 0) }</style><form id=f>
    <input id=pat pattern="\\d+" value=abc><input id=num type=number required value=abc>
    <input id=date type=date min=2020-01-01 value=2019-01-01><input id=step type=number step=2 value=3>
    <input id=ph placeholder=x><input id=len minlength=3><video id=v></video></form>`;
  const ids = (list: Iterable<Element>) => Array.from(list, (element) => element.id);

  it("match in selector APIs as in stylesheets, from the element's own validity", () => {
    const window = new Window({ html });
    const { document } = window;
    expect(ids(document.querySelectorAll(":invalid"))).toEqual(["f", "pat", "num", "date"]);
    expect(ids(document.querySelectorAll(":out-of-range"))).toEqual(["date"]);
    expect(ids(document.querySelectorAll(":in-range"))).toEqual(["num"]);
    expect(ids(document.querySelectorAll(":paused"))).toEqual(["v"]);
    for (const element of document.querySelectorAll("input")) {
      const input = element as HTMLInputElement;
      const invalid = input.validity?.valid === false;
      expect(input.matches(":invalid"), input.id).toBe(invalid);
      expect(window.getComputedStyle(input).color, input.id).toBe(
        invalid ? "rgb(255, 0, 0)" : "rgb(0, 0, 0)"
      );
    }
    expect(document.getElementById("num")!.matches("form :invalid")).toBe(true);
    expect(() => document.querySelector(":bogus")).toThrow(window.DOMException);
  });

  it("see script changes made just before the query", () => {
    const { document } = new Window({ html });
    const pat = document.getElementById("pat") as HTMLInputElement;
    pat.setAttribute("pattern", "[a-c]+");
    expect(pat.validity?.patternMismatch).toBe(false);
    pat.value = "12";
    expect(pat.validity?.patternMismatch).toBe(true);
    const date = document.getElementById("date") as HTMLInputElement;
    date.value = "2021-01-01";
    expect(date.matches(":invalid")).toBe(false);
    date.setAttribute("min", "2022-01-01");
    expect(date.matches(":out-of-range")).toBe(true);
    date.setCustomValidity("bad");
    date.removeAttribute("min");
    expect(date.matches(":invalid")).toBe(true);
    expect(date.validity?.customError).toBe(true);
    const ph = document.getElementById("ph") as HTMLInputElement;
    ph.value = "q";
    expect(ph.matches(":placeholder-shown")).toBe(false);
    // minlength applies only to a value the user edited.
    const len = document.getElementById("len") as HTMLInputElement;
    len.value = "ab";
    expect(len.matches(":invalid")).toBe(false);
    len.dispatchEvent(new (document.defaultView as Window).InputEvent("input"));
    expect(len.validity?.tooShort).toBe(true);
    expect(len.matches(":invalid")).toBe(true);
    const video = document.getElementById("v") as HTMLVideoElement;
    void video.play();
    expect(ids(document.querySelectorAll(":playing"))).toEqual(["v"]);
  });

  it("evaluate the pattern attribute as Chromium does, after every change", () => {
    const window = new Window({
      html: `<style>input:invalid, form:invalid { color: rgb(255, 0, 0) }</style>
        <form id=f></form><input id=a form=f pattern="\\d+" value=12>
        <input id=b type=email multiple pattern="[a-z]+@x\\.com" value="a@x.com, b@y.com">`
    });
    const { document } = window;
    const a = document.getElementById("a") as HTMLInputElement;
    const form = document.getElementById("f")!;
    const color = (element: Element) => window.getComputedStyle(element).color;
    const red = "rgb(255, 0, 0)";
    // Each address of a multiple email input must match by itself.
    expect(ids(document.querySelectorAll(":invalid"))).toEqual(["b"]);
    expect([a.matches(":valid"), color(a), color(form)]).toEqual([
      true,
      "rgb(0, 0, 0)",
      "rgb(0, 0, 0)"
    ]);
    a.value = "1a";
    expect([a.matches(":invalid"), a.validity?.patternMismatch, color(a)]).toEqual([
      true,
      true,
      red
    ]);
    // A form owns a control associated through the form attribute.
    expect([form.matches(":invalid"), color(form)]).toEqual([true, red]);
    expect(a.validationMessage).toBe("Please match the requested format.");
    // Anchored, with the v flag; a pattern that doesn't compile is ignored.
    for (const [pattern, value, invalid] of [
      ["1", "1a", true],
      ["\\d|a", "1a", true],
      ["[\\p{L}--[a-z]]+", "AB", false],
      ["[\\p{L}--[a-z]]+", "ab", true],
      ["[(]", "(", false],
      ["(", "x", false],
      ["a)(b", "x", false],
      // Chromium's backtrack limit makes a runaway pattern a mismatch.
      ["(\\d+)*$", "12345678901234567890123456789123456789z", true]
    ] as const) {
      a.setAttribute("pattern", pattern);
      a.value = value;
      expect([a.matches(":invalid"), color(a)], `${pattern} ${value}`).toEqual([
        invalid,
        invalid ? red : "rgb(0, 0, 0)"
      ]);
    }
    a.removeAttribute("pattern");
    expect(a.matches(":invalid")).toBe(false);
    a.type = "number";
    a.setAttribute("pattern", "x");
    expect(a.matches(":invalid")).toBe(false);

    // A detached control, before its attributes reach native-core.
    const detached = document.createElement("input") as HTMLInputElement;
    detached.pattern = "a";
    detached.value = "b";
    expect([detached.matches(":invalid"), detached.checkValidity()]).toEqual([true, false]);
    detached.value = "a";
    expect(detached.matches(":invalid")).toBe(false);
  });
});
