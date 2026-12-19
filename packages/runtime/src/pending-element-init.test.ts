import { expect, it } from "vite-plus/test";
import { Text, Window } from "./index.js";
import { getRuntimeStats, resetRuntimeStats } from "./stats.js";

it("appends a deferred element for an explicit undefined insertBefore reference", () => {
  const { document } = new Window();
  const parent = document.createElement("div");
  parent.appendChild(document.createElement("i"));
  const child = document.createElement("b");
  child.id = "example";
  child.textContent = "test";

  expect(() => Reflect.apply(parent.insertBefore, parent, [child])).toThrow(TypeError);
  expect(parent.insertBefore(child, undefined as unknown as null)).toBe(child);
  expect(parent.innerHTML).toBe('<i></i><b id="example">test</b>');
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

it("reads a deferred element's first and last child without applying its init", () => {
  resetRuntimeStats(true);
  try {
    const { document } = new Window();
    const parent = document.body.appendChild(document.createElement("div"));
    const element = document.createElement("span");
    element.className = "card";
    element.style.color = "red";

    expect(element.firstChild).toBeNull();
    expect(element.lastChild).toBeNull();
    element.textContent = "";
    expect(element.firstChild).toBeNull();
    expect(getRuntimeStats().nativeCalls.setAttribute ?? 0).toBe(0);

    element.textContent = "Hello";
    const text = element.firstChild;
    expect(text).toBeInstanceOf(Text);
    expect(element.lastChild).toBe(text);
    parent.appendChild(element);
    expect(parent.innerHTML).toBe('<span class="card" style="color: red;">Hello</span>');
  } finally {
    resetRuntimeStats(false);
  }
});

it("shows attributes set on a parentless element with children to selectors run from them", () => {
  const { document } = new Window();
  const build = () => {
    const parent = document.createElement("div");
    const child = document.createElement("span");
    parent.appendChild(child);
    return { parent, child };
  };

  const { parent, child } = build();
  parent.className = "a";
  parent.id = "k";
  parent.setAttribute("data-k", "1");
  parent.lang = "it";
  parent.dir = "rtl";
  expect(child.closest(".a")).toBe(parent);
  expect(child.closest("#k")).toBe(parent);
  expect(child.matches("[data-k] > span")).toBe(true);
  expect(child.matches(":lang(it)")).toBe(true);
  expect(child.matches(":dir(rtl)")).toBe(true);

  const root = document.createElement("section");
  const inner = build();
  root.appendChild(inner.parent);
  root.className = "g";
  expect(inner.child.closest(".g")).toBe(root);

  // Set before the child, then after it: both are visible.
  const early = document.createElement("div");
  early.className = "a";
  const leaf = document.createElement("i");
  early.insertBefore(leaf, null);
  early.id = "k";
  expect(leaf.matches(".a#k i")).toBe(true);

  const parsed = document.createElement("div");
  parsed.innerHTML = "<b></b>";
  parsed.hidden = true;
  expect(parsed.firstElementChild?.closest("[hidden]")).toBe(parsed);

  const removed = build();
  removed.parent.className = "a";
  removed.parent.removeAttribute("class");
  expect(removed.child.closest(".a")).toBe(null);
});

it("replaces an element's children when textContent is set on it without a parent", () => {
  const { document } = new Window();
  const parent = document.createElement("div");
  const child = document.createElement("span");
  parent.appendChild(child);
  parent.textContent = "t";
  expect(child.parentNode).toBe(null);
  expect(parent.outerHTML).toBe("<div>t</div>");
});

it("puts an attribute removed and set again on a parentless element last", () => {
  const { document } = new Window();
  const fresh = document.createElement("div");
  const map = fresh.attributes;
  fresh.setAttribute("a", "1");
  fresh.setAttribute("b", "2");
  fresh.removeAttribute("a");
  fresh.setAttribute("a", "3");
  expect(fresh.getAttributeNames()).toEqual(["b", "a"]);
  expect(fresh.outerHTML).toBe('<div b="2" a="3"></div>');
  expect([map[0].name, map[1].name]).toEqual(["b", "a"]);
  document.body.appendChild(fresh);
  expect(fresh.outerHTML).toBe('<div b="2" a="3"></div>');

  // The attributes are in the store already: removed, then deferred again.
  const stored = document.createElement("div");
  stored.setAttribute("a", "1");
  stored.setAttribute("b", "2");
  document.body.appendChild(stored);
  stored.remove();
  stored.setAttribute("c", "3");
  stored.removeAttribute("a");
  stored.setAttribute("a", "4");
  stored.removeAttribute("c");
  expect(stored.getAttributeNames()).toEqual(["b", "a"]);
  document.body.appendChild(stored);
  expect(stored.outerHTML).toBe('<div b="2" a="4"></div>');

  const styled = document.createElement("div");
  styled.style.color = "red";
  styled.title = "t";
  styled.removeAttribute("style");
  styled.style.color = "blue";
  expect(styled.outerHTML).toBe('<div title="t" style="color: blue;"></div>');
});

it("keeps a deferred element's init on its insertion after a removal", () => {
  resetRuntimeStats(true);
  try {
    const { document } = new Window();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    resetRuntimeStats(true);
    const element = document.createElement("div");
    element.setAttribute("a", "1");
    element.setAttribute("b", "2");
    element.removeAttribute("a");
    element.setAttribute("c", "3");
    parent.appendChild(element);

    const stats = getRuntimeStats();
    expect(stats.nativeCalls.removeAttribute).toBe(1);
    expect(stats.nativeCalls.setAttribute).toBe(1);
    expect(stats.nativeCalls.appendChildWithAttributeAndTextInit).toBe(1);
    expect(stats.nativeCalls.appendChild ?? 0).toBe(0);
    expect(element.outerHTML).toBe('<div b="2" c="3"></div>');
  } finally {
    resetRuntimeStats(false);
  }
});
