import { expect, it } from "vite-plus/test";
import {
  type Element,
  type HTMLInputElement,
  type HTMLOptionElement,
  type HTMLSelectElement,
  type HTMLSlotElement,
  type HTMLTextAreaElement,
  Window
} from "./index.js";

it("imports a node into its own document with cloneNode's clone steps, as Chromium does", () => {
  const { document } = new Window();
  const host = document.createElement("div");
  host.attachShadow({ mode: "open", clonable: true }).innerHTML = "<b>s</b>";
  const input = document.createElement("input");
  input.value = "typed";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = true;
  const textarea = document.createElement("textarea");
  textarea.value = "tv";
  const wrapper = document.createElement("div");
  wrapper.append(host, input, checkbox, textarea);
  wrapper.setAttributeNS("http://x", "p:a", "1");

  const imported = document.importNode(wrapper, true) as Element;
  expect((imported.firstChild as Element).shadowRoot?.innerHTML).toBe("<b>s</b>");
  expect((imported.children.item(1) as HTMLInputElement).value).toBe("typed");
  expect((imported.children.item(2) as HTMLInputElement).checked).toBe(true);
  expect((imported.children.item(3) as HTMLTextAreaElement).value).toBe("tv");
  // Attribute namespaces live in Attr records, which cloneNode copies too.
  expect(imported.attributes[0]?.namespaceURI).toBe("http://x");
  expect((wrapper.cloneNode() as Element).attributes[0]?.namespaceURI).toBe("http://x");
});

it("imports from another document in one native copy, with the clone steps", () => {
  const { document } = new Window();
  const other = document.implementation.createHTMLDocument("");
  other.body.innerHTML = "<ul><li class=x>a<template><i>t</i></template></li></ul>";
  const host = other.createElement("section");
  host.attachShadow({ mode: "open", clonable: true }).innerHTML = "<slot></slot>";
  const input = other.createElement("input");
  input.value = "v";
  other.body.append(host, input);
  const item = other.createElementNS("http://y", "q:item");
  other.body.append(item);
  other.body.append(other.createProcessingInstruction("t", "d"));

  const copy = document.importNode(other.body, true) as Element;
  expect(copy.ownerDocument).toBe(document);
  expect(copy.querySelector("li")?.className).toBe("x");
  expect((copy.querySelector("template") as unknown as { content: Node }).content.textContent).toBe(
    "t"
  );
  expect(copy.querySelector("section")?.shadowRoot?.innerHTML).toBe("<slot></slot>");
  expect((copy.querySelector("input") as HTMLInputElement).value).toBe("v");
  const importedItem = copy.children.item(3)!;
  expect([importedItem.namespaceURI, importedItem.prefix, importedItem.localName]).toEqual([
    "http://y",
    "q",
    "item"
  ]);
  expect(copy.lastChild?.nodeType).toBe(7);
  // The source is untouched.
  expect(other.body.children.length).toBe(4);
  expect(() => document.importNode(host.shadowRoot!, true)).toThrow(
    expect.objectContaining({ name: "NotSupportedError" })
  );
  expect(() => document.importNode(other, true)).toThrow(
    expect.objectContaining({ name: "NotSupportedError" })
  );
});

it("adopts a shadow host with its shadow tree, keeping every wrapper", () => {
  const window = new Window();
  const { document } = window;
  const other = document.implementation.createHTMLDocument("");
  const host = other.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<p id=sp>in shadow</p><slot></slot>";
  host.innerHTML = "<b>light</b>";
  const paragraph = root.firstChild as Element;
  const light = host.firstChild as Element;
  let clicks = 0;
  light.addEventListener("click", () => clicks++);

  document.body.appendChild(host);

  expect(host.ownerDocument).toBe(document);
  expect(host.shadowRoot).toBe(root);
  expect(root.ownerDocument).toBe(document);
  expect(root.host).toBe(host);
  expect(paragraph.ownerDocument).toBe(document);
  expect(paragraph.isConnected).toBe(true);
  expect(root.getElementById("sp")).toBe(paragraph);
  expect((root.querySelector("slot") as HTMLSlotElement).assignedNodes()).toEqual([light]);
  expect(host.firstChild).toBe(light);
  (light as unknown as { click(): void }).click();
  expect(clicks).toBe(1);
  const style = document.createElement("style");
  style.textContent = "p { color: rgb(4, 5, 6); }";
  root.appendChild(style);
  expect(window.getComputedStyle(paragraph).color).toBe("rgb(4, 5, 6)");
});

it("starts a cloned select's and option's selectedness from their attributes, as Chromium does", () => {
  const { document } = new Window();
  const select = document.createElement("select") as HTMLSelectElement;
  select.innerHTML = "<option>a<option selected>b<option>c";
  select.selectedIndex = 2;
  const selectClone = select.cloneNode(true) as HTMLSelectElement;
  expect([selectClone.selectedIndex, selectClone.value]).toEqual([1, "b"]);

  const option = document.createElement("option") as HTMLOptionElement;
  option.selected = true;
  expect((option.cloneNode() as HTMLOptionElement).selected).toBe(false);
  const defaultSelected = document.createElement("option") as HTMLOptionElement;
  defaultSelected.setAttribute("selected", "");
  defaultSelected.selected = false;
  expect((defaultSelected.cloneNode() as HTMLOptionElement).selected).toBe(true);
});

it("copies a clonable shadow tree in a shallow clone and refuses to clone a shadow root", () => {
  const { document } = new Window();
  const host = document.createElement("div");
  host.innerHTML = "<u>l</u>";
  const root = host.attachShadow({ mode: "open", clonable: true });
  root.innerHTML = "<b><i>x</i></b><slot></slot>";
  const shallow = host.cloneNode(false) as Element;
  expect(shallow.childNodes.length).toBe(0);
  expect(shallow.shadowRoot?.innerHTML).toBe("<b><i>x</i></b><slot></slot>");
  expect(() => root.cloneNode(true)).toThrow(
    expect.objectContaining({ name: "NotSupportedError" })
  );
});

it("lets a clone of a document with a browsing context attach declarative shadow roots", () => {
  const { document } = new Window({ html: "<!DOCTYPE html><body></body>" });
  const clone = document.cloneNode(true);
  clone.write("<div><template shadowrootmode=open>test</template></div>");
  expect(clone.body.firstElementChild!.shadowRoot?.textContent).toBe("test");
});
