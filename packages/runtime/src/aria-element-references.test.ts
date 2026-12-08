import { expect, it } from "vite-plus/test";
import { Window } from "./index.js";

// Expected values were read from Chromium 158.

it("reflects Chromium's ARIA element references and ariaOwnsElements", () => {
  const window = new Window();
  const names = Object.getOwnPropertyNames(window.Element.prototype).filter((name) =>
    /^aria.*Element/.test(name)
  );
  expect(names.sort()).toEqual([
    "ariaActionsElements",
    "ariaActiveDescendantElement",
    "ariaControlsElements",
    "ariaDescribedByElements",
    "ariaDetailsElements",
    "ariaErrorMessageElements",
    "ariaFlowToElements",
    "ariaLabelledByElements",
    "ariaOwnsElements"
  ]);
  window.close();
});

it("drops explicitly set elements when the content attribute is set, even to its value", () => {
  const window = new Window();
  const { document } = window;
  const element = document.body.appendChild(document.createElement("div")) as unknown as {
    ariaLabelledByElements: readonly unknown[] | null;
    ariaActiveDescendantElement: unknown;
    setAttribute(name: string, value: string): void;
    getAttribute(name: string): string | null;
  };
  const label = document.body.appendChild(document.createElement("i"));
  expect(element.ariaLabelledByElements).toBeNull();
  element.ariaLabelledByElements = [label];
  expect(element.getAttribute("aria-labelledby")).toBe("");
  expect(element.ariaLabelledByElements).toEqual([label]);
  element.setAttribute("aria-labelledby", "");
  expect(element.ariaLabelledByElements).toEqual([]);
  element.ariaActiveDescendantElement = label;
  element.setAttribute("aria-activedescendant", "");
  expect(element.ariaActiveDescendantElement).toBeNull();
  window.close();
});
