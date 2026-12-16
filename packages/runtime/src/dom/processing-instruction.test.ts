// Processing instruction attributes, checked against Chromium 158.0.8127.88 (Playwright).
import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

function attributesOf(pi: {
  getAttributeNames(): string[];
  getAttribute(name: string): string | null;
}): Array<[string, string | null]> {
  return pi.getAttributeNames().map((name) => [name, pi.getAttribute(name)]);
}

it("lists parsed attributes in Blink's HashMap order", () => {
  const { document } = new Window();
  const names = (data: string): string[] =>
    document.createProcessingInstruction("t", data).getAttributeNames();

  expect(names('a="1" c="2"')).toEqual(["c", "a"]);
  expect(names('c="1" a="2"')).toEqual(["c", "a"]);
  expect(names('a="1" b="2" c="3" d="4" e="5" f="6" g="7" h="8"')).toEqual(
    "g,e,d,a,f,h,c,b".split(",")
  );
  expect(names('foo="1" bar="2" baz="3" qux="4"')).toEqual(["qux", "bar", "baz", "foo"]);
});

it("reads attributes the way libxml2 parses a start tag", () => {
  const { document } = new Window();
  const parse = (data: string): Array<[string, string | null]> =>
    attributesOf(document.createProcessingInstruction("t", data));

  expect(parse(`a='x\ty'   b = "&#9;&amp;&#x41;"`)).toEqual([
    ["a", "x y"],
    ["b", "\t&A"]
  ]);
  expect(parse('a="1">ignored')).toEqual([["a", "1"]]);
  for (const data of ['a="1" a="2"', "a=b", 'a="1"b="2"', 'a="<"', 'a="&unknown;"', 'a="1"/']) {
    expect(parse(data), data).toEqual([]);
  }
  // Namespace errors aren't fatal: an unbound prefix stays, and its last value wins.
  expect(parse('p:x="1" p:x="2"')).toEqual([["p:x", "2"]]);
  expect(parse('xmlns:p="u" p:x="1" p:x="2"')).toEqual([]);
  expect(parse('xmlns="u" xmlns:p="v" xmlns:1="w" a:b:c="1"')).toEqual([
    ["a:b:c", "1"],
    ["xmlns:1", "w"]
  ]);
});

it("writes attributes into the data without moving live ranges", () => {
  const window = new Window();
  const pi = window.document.createProcessingInstruction("t", 'a="b" x="yy"');
  const range = window.document.createRange();
  range.setStart(pi, 6);
  range.setEnd(pi, 9);
  const observer = new window.MutationObserver(() => {});
  observer.observe(pi, { characterData: true, attributes: true, characterDataOldValue: true });

  pi.setAttribute("x", "1");
  pi.setAttribute("z", "2");
  pi.removeAttribute("a");
  pi.removeAttribute("missing");

  expect(pi.data).toBe('x="1" z="2"');
  expect(pi.getAttributeNames()).toEqual(["x", "z"]);
  expect(observer.takeRecords().map((record) => [record.type, record.oldValue])).toEqual([
    ["characterData", 'a="b" x="yy"'],
    ["characterData", 'a="b" x="1"'],
    ["characterData", 'a="b" x="1" z="2"']
  ]);
  expect([range.startOffset, range.endOffset]).toEqual([6, 9]);
  // A data write parses again, in HashMap order.
  pi.data = pi.data;
  expect(pi.getAttributeNames()).toEqual(["z", "x"]);
});

it("escapes values as Blink's MarkupFormatter does for the node document", () => {
  const window = new Window();
  const value = "&\"<> \t\n\r'";
  const html = window.document.createProcessingInstruction("t", "");
  const xml = new window.DOMParser()
    .parseFromString("<r/>", "application/xml")
    .createProcessingInstruction("t", "");
  html.setAttribute("a", value);
  xml.setAttribute("a", value);

  expect(html.data).toBe('a="&amp;&quot;&lt;&gt;&nbsp;\t\n\r\'"');
  expect(xml.data).toBe('a="&amp;&quot;&lt;&gt; &#9;&#10;&#13;\'"');
  expect(html.getAttribute("a")).toBe(value);
});

it("validates names in setAttribute and toggleAttribute only", () => {
  const { document } = new Window();
  const pi = document.createProcessingInstruction("t", "");

  expect(() => pi.setAttribute("a b", "x")).toThrow(
    "Failed to execute 'setAttribute' on 'ProcessingInstruction': Invalid attribute name: a b"
  );
  expect(() => pi.toggleAttribute("=")).toThrow(/Invalid attribute name: =/);
  expect(pi.getAttribute("a b")).toBeNull();
  pi.removeAttribute("a b");
  // Chromium accepts names outside XML's Name production and values outside its Char.
  pi.setAttribute("$", "\u0001");
  expect(pi.getAttribute("$")).toBe("\u0001");
  expect(pi.toggleAttribute("t")).toBeUndefined();
  expect(pi.toggleAttribute.length).toBe(1);
  expect(pi.getAttribute("t")).toBe("");
});

it("gives a DOMParser processing instruction its attributes before the error block", () => {
  const window = new Window();
  const document = new window.DOMParser().parseFromString('<?t ABC="1"?>', "application/xml");
  const pi = document.firstChild as unknown as {
    nodeType: number;
    setAttribute(name: string, value: string): void;
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
  };

  expect(pi.nodeType).toBe(window.Node.PROCESSING_INSTRUCTION_NODE);
  expect(document.documentElement?.localName).toBe("html");
  expect(pi.getAttribute("ABC")).toBe("1");
  pi.setAttribute("abc", "2");
  expect(pi.hasAttribute("ABC")).toBe(true);
  expect(pi.getAttribute("abc")).toBe("2");
});
