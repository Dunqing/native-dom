import { expect, it } from "vite-plus/test";
import { type Element, Window } from "./index.js";

// Expected values were read from Chromium 158.

it("keeps DOMTokenList's tokens as Chromium parses and writes them", () => {
  const window = new Window();
  const { document } = window;
  const element = document.createElement("x");
  element.classList.remove("a");
  expect(element.hasAttribute("class")).toBe(false);
  element.classList.toggle("a", false);
  expect(element.hasAttribute("class")).toBe(false);
  // Chromium (decision D9): add() creates the attribute even with no tokens.
  element.classList.add();
  expect(element.getAttribute("class")).toBe("");

  // Only ASCII whitespace separates tokens; a no-break space stays inside one.
  element.setAttribute("class", " a  b a");
  expect([...element.classList]).toEqual([" a ", "b", "a"]);

  element.className = "p q";
  element.classList.add("r");
  expect([element.classList.length, element.className]).toEqual([3, "p q r"]);
  element.setAttribute("class", "s");
  expect([...element.classList]).toEqual(["s"]);
  window.close();
});

it("keeps each token list's indexed properties its own with one shared Proxy handler", () => {
  const window = new Window();
  const { document } = window;
  const a = document.createElement("div");
  const b = document.createElement("div");
  // Both start empty, sharing no tokens array that one of them could change.
  expect([a.classList.length, b.classList.length]).toEqual([0, 0]);
  a.classList.add("x", "y");
  b.setAttribute("class", "z");
  expect([a.classList[0], a.classList[1], a.classList[2]]).toEqual(["x", "y", undefined]);
  expect([b.classList[0], 1 in b.classList, Object.keys(b.classList)]).toEqual(["z", false, ["0"]]);
  a.classList.remove("x", "y");
  expect([
    a.classList.length,
    b.classList.length,
    document.createElement("p").classList.length
  ]).toEqual([0, 1, 0]);
  window.close();
});

it("gives relList, sandbox, output.htmlFor and part Chromium's token lists", () => {
  const window = new Window();
  const { document } = window;
  type WithRelList = Element & { relList: { length: number; supports(token: string): boolean } };
  const anchor = document.createElement("a") as unknown as WithRelList;
  anchor.setAttribute("rel", "noopener x");
  expect([
    anchor.relList.length,
    anchor.relList.supports("noopener"),
    anchor.relList.supports("x")
  ]).toEqual([2, true, false]);
  const link = document.createElement("link") as unknown as WithRelList;
  expect([link.relList.supports("stylesheet"), link.relList.supports("nope")]).toEqual([
    true,
    false
  ]);
  const iframe = document.createElement("iframe") as unknown as {
    sandbox: { supports(token: string): boolean };
  };
  expect(iframe.sandbox.supports("allow-scripts")).toBe(true);
  const output = document.createElement("output") as unknown as {
    htmlFor: { constructor: { name: string } };
  };
  expect(output.htmlFor.constructor.name).toBe("DOMTokenList");
  const div = document.createElement("div");
  div.part.add("p");
  expect(div.getAttribute("part")).toBe("p");
  window.close();
});

it("implements DOMStringMap's named properties", () => {
  const window = new Window();
  const { document, DOMStringMap } = window;
  const element = document.createElement("div");
  for (const [name, value] of [
    ["data-foo-bar", "1"],
    ["data-", "2"],
    ["data-x-", "3"],
    ["data--y", "4"],
    ["data-1a", "7"]
  ]) {
    element.setAttribute(name!, value!);
  }
  const dataset = element.dataset;
  expect(Object.getPrototypeOf(dataset)).toBe(DOMStringMap.prototype);
  expect(String(dataset)).toBe("[object DOMStringMap]");
  expect(Object.keys(dataset)).toEqual(["fooBar", "", "x-", "Y", "1a"]);
  expect([dataset.fooBar, dataset[""], dataset["x-"], dataset.Y]).toEqual(["1", "2", "3", "4"]);
  expect(() => {
    dataset["a-b"] = "1";
  }).toThrow(expect.objectContaining({ name: "SyntaxError" }));
  (dataset as Record<string, unknown>).undef = undefined;
  expect(element.getAttribute("data-undef")).toBe("undefined");
  expect(delete dataset.fooBar).toBe(true);
  expect(element.hasAttribute("data-foo-bar")).toBe(false);
  expect(dataset.toString).toBe(Object.prototype.toString);
  expect(() => Object.defineProperty(dataset, "z", { get: () => "1" })).toThrow(TypeError);
  expect(() => new (DOMStringMap as unknown as new () => object)()).toThrow(TypeError);

  element.setAttributeNS(null, "data-UP", "6");
  expect([Object.keys(dataset).includes("UP"), dataset.UP]).toEqual([false, "6"]);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "g") as unknown as {
    dataset: Record<string, string>;
    getAttribute(name: string): string | null;
  };
  svg.dataset.a = "1";
  expect(svg.getAttribute("data-a")).toBe("1");
  expect("dataset" in window.Element.prototype).toBe(false);
  window.close();
});

it("iterates DOMTokenList live, as Array.prototype's iterators do", () => {
  const { document } = new Window();
  const element = document.createElement("div");
  const list = element.classList;

  element.className = "a b c";
  for (const token of list) {
    list.remove(token);
  }
  expect(element.className).toBe("b");

  // forEach reads the length once and each token when it's reached.
  element.className = "a b c";
  list.forEach((token) => list.remove(token));
  expect(element.className).toBe("b");
  element.className = "a b c";
  const visited: string[] = [];
  list.forEach((token, index) => {
    visited.push(token + index);
    if (index === 0) {
      list.value = "q r s t";
    }
  });
  expect(visited).toEqual(["a0", "r1", "s2"]);
  expect(() => list.forEach(1 as never)).toThrow("number 1 is not a function");

  element.className = "a b c";
  const entries: string[] = [];
  for (const [index, token] of list.entries()) {
    entries.push(index + token);
    if (index === 0) {
      list.add("d");
    }
  }
  expect(entries).toEqual(["0a", "1b", "2c", "3d"]);
  element.className = "a b c";
  const keys: number[] = [];
  for (const key of list.keys()) {
    keys.push(key);
    element.className = "x";
  }
  expect(keys).toEqual([0]);

  // An iterator that ran out stays done.
  element.className = "a";
  const iterator = list.values();
  expect([iterator.next(), iterator.next()]).toEqual([
    { done: false, value: "a" },
    { done: true, value: undefined }
  ]);
  list.add("b");
  expect(iterator.next()).toEqual({ done: true, value: undefined });

  expect(Object.prototype.toString.call(list.values())).toBe("[object Array Iterator]");
  expect([list.keys, list.entries]).toEqual([Array.prototype.keys, Array.prototype.entries]);
  expect(list[Symbol.iterator]).toBe(list.values);
});

it("keeps the case of a null-namespace *NS name on HTML elements, as Chromium does", async () => {
  const window = new Window();
  const { document } = window;
  const { body } = document;
  const toggles: string[] = [];
  const details = (open: boolean) => {
    const element = document.createElement("details") as unknown as HTMLDetailsElement;
    if (open) element.setAttribute("open", "");
    element.addEventListener("toggle", (event) => {
      const { oldState, newState } = event as ToggleEvent;
      toggles.push(`${oldState}>${newState}`);
    });
    body.append(element as unknown as Element);
    return element;
  };
  const frame = () => new Promise((resolve) => window.setTimeout(resolve, 30));
  const closed = details(false);
  const open = details(true);
  await frame();
  toggles.length = 0;
  closed.setAttributeNS(null, "OPEN", "");
  open.setAttributeNS(null, "OPEN", "");
  expect([
    closed.open,
    closed.getAttributeNames(),
    closed.hasAttribute("open"),
    closed.getAttribute("OPEN"),
    closed.getAttributeNS(null, "OPEN"),
    open.open,
    open.getAttributeNames()
  ]).toEqual([false, ["OPEN"], false, null, "", true, ["open", "OPEN"]]);
  closed.removeAttributeNS(null, "OPEN");
  open.removeAttributeNS(null, "OPEN");
  expect([closed.open, closed.getAttributeNames(), open.open, open.getAttributeNames()]).toEqual([
    false,
    [],
    true,
    ["open"]
  ]);
  await frame();
  expect(toggles).toEqual([]);
  // The lowercase name is still `open`: removing it closes the details, setting it opens one.
  open.setAttributeNS(null, "OPEN", "");
  open.removeAttributeNS(null, "open");
  closed.setAttribute("open", "");
  expect([open.open, open.getAttributeNames(), closed.open]).toEqual([false, ["OPEN"], true]);
  await frame();
  expect(toggles).toEqual(["open>closed", "closed>open"]);

  const input = document.createElement("input") as unknown as HTMLInputElement;
  input.setAttributeNS(null, "TYPE", "checkbox");
  expect([input.type, input.getAttributeNames()]).toEqual(["text", ["TYPE"]]);
  input.setAttribute("type", "checkbox");
  input.removeAttributeNS(null, "TYPE");
  expect([input.type, input.getAttributeNames()]).toEqual(["checkbox", ["type"]]);

  const popover = document.createElement("div") as unknown as HTMLElement;
  body.append(popover as unknown as Element);
  popover.setAttributeNS(null, "POPOVER", "");
  expect([popover.popover, popover.getAttributeNames()]).toEqual([null, ["POPOVER"]]);

  const fieldset = document.createElement("fieldset") as unknown as HTMLFieldSetElement;
  const inner = document.createElement("button") as unknown as HTMLButtonElement;
  fieldset.append(inner);
  body.append(fieldset as unknown as Element);
  inner.focus();
  fieldset.setAttributeNS(null, "DISABLED", "");
  expect([
    fieldset.disabled,
    document.activeElement === (inner as unknown as Element),
    fieldset.getAttributeNames()
  ]).toEqual([false, true, ["DISABLED"]]);

  const button = document.createElement("button") as unknown as HTMLButtonElement;
  body.append(button as unknown as Element);
  button.focus();
  button.setAttributeNS(null, "HIDDEN", "");
  expect([
    button.hidden,
    document.activeElement === (button as unknown as Element),
    button.getAttributeNames()
  ]).toEqual([false, true, ["HIDDEN"]]);

  const div = document.createElement("div") as unknown as HTMLElement;
  div.setAttributeNS(null, "Title", "x");
  div.setAttributeNS(null, "ID", "y");
  expect([
    div.title,
    div.id,
    div.getAttributeNames(),
    div.getAttribute("title"),
    div.getAttribute("Title")
  ]).toEqual(["", "", ["Title", "ID"], null, null]);

  window.close();
});
