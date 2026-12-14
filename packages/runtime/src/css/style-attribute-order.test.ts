import { describe, expect, it } from "vite-plus/test";
import { Window } from "../index.js";

// Chromium adds the style attribute that an inline style write creates to the element's
// attribute list only when something first reads it (Element::SynchronizeAttribute), so an
// attribute added in between comes first. Expected strings are Chromium 154's output.
describe("style attribute created by a CSSStyleDeclaration write", () => {
  function connected(run: (element: HTMLElement, document: Document) => unknown): string {
    const window = new Window();
    const document = window.document as unknown as Document;
    const element = document.createElement("div");
    document.body.appendChild(element);
    const result = run(element, document);
    return typeof result === "string" ? result : element.outerHTML;
  }

  it("goes after attributes added before it is read", () => {
    expect(
      connected((element) => {
        element.style.transform = "translate(1px,2px)";
        element.classList.add("m");
      })
    ).toBe('<div class="m" style="transform: translate(1px, 2px);"></div>');
    expect(
      connected((element) => {
        element.style.color = "red";
        element.classList.add("m");
        element.id = "x";
      })
    ).toBe('<div class="m" id="x" style="color: red;"></div>');
    expect(
      connected((element) => {
        element.style.cssText = "color: red";
        element.classList.add("m");
      })
    ).toBe('<div class="m" style="color: red;"></div>');
    expect(
      connected((element) => {
        element.style.color = "red";
        element.classList.add("m");
        return element.getAttributeNames().join(",");
      })
    ).toBe("class,style");
  });

  it("keeps its place once read", () => {
    const reads: Array<[string, (element: HTMLElement, document: Document) => unknown]> = [
      ["getAttribute", (element) => element.getAttribute("style")],
      ["hasAttribute", (element) => element.hasAttribute("style")],
      ["outerHTML", (element) => element.outerHTML],
      ["parent innerHTML", (_element, document) => document.body.innerHTML],
      ["getAttributeNames", (element) => element.getAttributeNames()],
      ["attributes", (element) => element.attributes.length]
    ];
    for (const [name, read] of reads) {
      expect(
        connected((element, document) => {
          element.style.color = "red";
          read(element, document);
          element.classList.add("m");
        }),
        name
      ).toBe('<div style="color: red;" class="m"></div>');
    }
  });

  it("follows setAttribute and removeAttribute", () => {
    expect(
      connected((element) => {
        element.setAttribute("style", "color: red");
        element.classList.add("m");
      })
    ).toBe('<div style="color: red" class="m"></div>');
    expect(
      connected((element) => {
        element.style.color = "red";
        element.removeAttribute("style");
        element.classList.add("m");
        element.style.color = "blue";
        element.id = "x";
      })
    ).toBe('<div class="m" id="x" style="color: blue;"></div>');
  });

  it("is read by cloning", () => {
    expect(
      connected((element) => {
        element.style.color = "red";
        const clone = element.cloneNode() as HTMLElement;
        clone.classList.add("m");
        return clone.outerHTML;
      })
    ).toBe('<div style="color: red;" class="m"></div>');
  });

  it("applies to elements not yet inserted", () => {
    const window = new Window();
    const document = window.document;
    const before = document.createElement("div");
    before.style.color = "red";
    before.className = "m";
    document.body.appendChild(before);
    expect(before.outerHTML).toBe('<div class="m" style="color: red;"></div>');

    const after = document.createElement("div");
    after.style.color = "red";
    document.body.appendChild(after);
    after.className = "m";
    after.id = "x";
    expect(after.outerHTML).toBe('<div class="m" id="x" style="color: red;"></div>');

    const read = document.createElement("div");
    read.style.color = "red";
    read.getAttribute("style");
    read.className = "m";
    document.body.appendChild(read);
    expect(read.outerHTML).toBe('<div style="color: red;" class="m"></div>');
  });
});
