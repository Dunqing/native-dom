import { expect, it } from "vite-plus/test";
import { Text, Window } from "./index.js";
import { getRuntimeStats, resetRuntimeStats } from "./stats.js";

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

