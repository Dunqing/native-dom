import { expect, it } from "vite-plus/test";
import { type HTMLCollection, type Node, Window } from "./index.js";
import type { Element } from "./index.js";

// Expected values were read from Chromium 158.

it("returns the same live collection from each collection getter", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<form name=f></form><img><a href=x></a><map><area href=y></map><script></script>" +
    "<table><thead><tr><th></th></tr></thead><tbody><tr id=r1><td></td></tr></tbody>" +
    "<tr><td></td></tr><tfoot><tr><td></td></tr></tfoot></table>" +
    "<datalist><option></option></datalist><fieldset><input></fieldset>";
  const table = document.querySelector("table") as unknown as {
    rows: HTMLCollection<Element>;
    tBodies: HTMLCollection<Element>;
    getElementsByTagName(name: string): HTMLCollection<Element>;
    querySelector(selector: string): Element | null;
    appendChild(node: Node): Node;
  };
  const row = table.querySelector("#r1")!;
  const map = document.querySelector("map")!;
  const datalist = document.querySelector("datalist")!;
  const fieldset = document.querySelector("fieldset")!;
  const form = document.querySelector("form")!;
  for (const read of [
    () => document.forms,
    () => document.images,
    () => document.links,
    () => document.scripts,
    () => document.getElementsByTagName("td"),
    () => document.getElementsByTagNameNS("*", "td"),
    () => document.getElementsByClassName("k"),
    () => document.getElementsByName("f"),
    () => table.getElementsByTagName("td"),
    () => table.rows,
    () => table.tBodies,
    () => (row as unknown as { cells: unknown }).cells,
    () => (map as unknown as { areas: unknown }).areas,
    () => (datalist as unknown as { options: unknown }).options,
    () => (fieldset as unknown as { elements: unknown }).elements,
    () => (form as unknown as { elements: unknown }).elements
  ]) {
    expect(read()).toBe(read());
  }

  const rows = table.rows;
  expect([...rows].map((element) => element.parentElement!.localName)).toEqual([
    "thead",
    "tbody",
    "tbody",
    "tfoot"
  ]);
  table.appendChild(document.createElement("tr"));
  // A row added to the table after tfoot still comes before tfoot's rows.
  expect(rows.length).toBe(5);
  expect(rows[3]!.parentElement as unknown).toBe(table);

  const forms = document.forms;
  document.body.appendChild(document.createElement("form"));
  expect(forms.length).toBe(2);
  const links = document.links;
  document.querySelector("a")!.removeAttribute("href");
  expect(links.length).toBe(1);
  expect(String(links)).toBe("[object HTMLCollection]");
  window.close();
});

it("keeps getElementsByName() live and lists HTML elements only", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<span id=s></span>";
  const list = document.getElementsByName("n");
  expect([list.length, list.constructor.name]).toEqual([0, "NodeList"]);
  document.getElementById("s")!.setAttribute("name", "n");
  expect(list.length).toBe(1);
  const svg = document.body.appendChild(
    document.createElementNS("http://www.w3.org/2000/svg", "g")
  );
  svg.setAttribute("name", "n");
  expect(list.length).toBe(1);
  document.getElementById("s")!.removeAttribute("name");
  expect(list.length).toBe(0);
  window.close();
});

it("ends NodeList.forEach at the length it started with", () => {
  const window = new Window();
  const { document } = window;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = "<i></i><i></i>";
  let calls = 0;
  host.childNodes.forEach((child) => {
    calls++;
    host.appendChild(child.cloneNode());
  });
  expect([calls, host.childNodes.length]).toEqual([2, 4]);
  window.close();
});

it("gives NodeList and HTMLCollection WebIDL's shape", () => {
  const window = new Window();
  const { document, NodeList, HTMLCollection } = window;
  document.body.innerHTML =
    "<div id=p><span id=s1 name=nm></span><a id=5 name=length></a><b id=item></b></div>";
  const p = document.getElementById("p")!;
  const children = p.children;
  const childNodes = p.childNodes;
  expect(Object.getPrototypeOf(NodeList.prototype)).toBe(Object.prototype);
  expect(Object.getPrototypeOf(HTMLCollection.prototype)).toBe(Object.prototype);
  expect(Object.getOwnPropertyNames(NodeList.prototype).sort()).toEqual([
    "constructor",
    "entries",
    "forEach",
    "item",
    "keys",
    "length",
    "values"
  ]);
  expect(Object.getOwnPropertyNames(HTMLCollection.prototype).sort()).toEqual([
    "constructor",
    "item",
    "length",
    "namedItem"
  ]);
  expect("namedItem" in childNodes).toBe(false);
  expect(Object.getOwnPropertyDescriptor(NodeList.prototype, "length")!.get!.call(childNodes)).toBe(
    3
  );
  expect(() => (HTMLCollection.prototype.item as Function).call(childNodes, 0)).toThrow(TypeError);
  expect(() => (children.item as Function)()).toThrow(TypeError);

  // An array index is never a named property; a shadowed name still lists.
  expect(String(children["5" as unknown as number])).toBe("undefined");
  expect("5" in children).toBe(false);
  expect(Object.getOwnPropertyNames(children)).toEqual([
    "0",
    "1",
    "2",
    "s1",
    "nm",
    "5",
    "length",
    "item"
  ]);
  const forIn: string[] = [];
  for (const key in children) {
    forIn.push(key);
  }
  expect(forIn).toEqual(["0", "1", "2", "length", "item", "namedItem"]);

  // Indices and named properties are read-only and can't be deleted.
  const record = children as unknown as Record<string, unknown>;
  expect(Reflect.set(record, "s1", 1)).toBe(false);
  expect(record.s1).toBe(document.getElementById("s1"));
  expect(Reflect.deleteProperty(record, "s1")).toBe(false);
  expect(Reflect.deleteProperty(record, "0")).toBe(false);
  expect(Reflect.deleteProperty(childNodes, "0")).toBe(false);
  expect(Reflect.defineProperty(record, "s1", { value: 1, configurable: true })).toBe(false);
  expect(() => Object.preventExtensions(children)).toThrow(TypeError);
  record.foo = 1;
  expect(record.foo).toBe(1);
  window.close();
});

it("answers a named miss without reading each element again", () => {
  const window = new Window();
  const { document } = window;
  const list = document.body.appendChild(document.createElement("ul"));
  list.innerHTML = "<li id=a></li><li name=b></li>" + "<li></li>".repeat(20);
  const children = list.children as unknown as Record<string, unknown>;
  expect(children.then).toBeUndefined();
  expect("foo" in children).toBe(false);
  expect(children.a).toBe(list.firstElementChild);
  expect(children.b).toBe(list.children[1]);
  // The index is rebuilt after a change.
  list.firstElementChild!.id = "c";
  expect(children.a).toBeUndefined();
  expect(children.c).toBe(list.firstElementChild);
  window.close();
});

it("keeps getElementsBy*() lists only while they are used", async () => {
  const window = new Window();
  const { document } = window;
  const kept = document.getElementsByClassName("kept");
  let weak = new WeakRef(document.getElementsByClassName("dropped"));
  for (let round = 0; round < 6 && weak.deref() !== undefined; round++) {
    (globalThis as { gc?: () => void }).gc?.();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  expect(document.getElementsByClassName("kept")).toBe(kept);
  if ((globalThis as { gc?: () => void }).gc) {
    expect(weak.deref()).toBeUndefined();
  }
  weak = new WeakRef(kept);
  expect(weak.deref()).toBe(kept);
  window.close();
});
