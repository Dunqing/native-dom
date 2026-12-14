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

  it.each(["pending", "connected", "detached tree"])(
    "observes attribute order only on a relevant read (%s)",
    (state) => {
      const { document } = new Window();
      const make = () => {
        const box = document.createElement("div");
        if (state === "connected") document.body.appendChild(box);
        if (state === "detached tree") document.createElement("div").appendChild(box);
        box.style.color = "red";
        return box;
      };
      type Box = ReturnType<typeof make>;
      const reads: Array<[string, (box: Box) => unknown, boolean]> = [
        ["names", (box) => box.getAttributeNames(), true],
        ["has any", (box) => box.hasAttributes(), true],
        ["equal", (box) => box.isEqualNode(document.createElement("div")), true],
        ["dataset", (box) => Object.keys(box.dataset), true],
        ["map", (box) => box.attributes, false],
        ["missing name", (box) => box.attributes.getNamedItem("role"), false],
        ["own innerHTML", (box) => box.innerHTML, false],
        ["closest", (box) => box.closest("[style]"), true],
        ["matches", (box) => box.matches("[style]"), true],
        ["value miss", (box) => box.matches('[style*="blue"]'), true],
        ["unrelated selector", (box) => box.matches("[role]"), false]
      ];
      for (const [name, read, observed] of reads) {
        const box = make();
        read(box);
        box.id = "after";
        expect(box.getAttributeNames(), name).toEqual(observed ? ["style", "id"] : ["id", "style"]);
      }
    }
  );

  it("observes only the style attributes reached by a query", () => {
    const { document } = new Window();
    const first = document.body.appendChild(document.createElement("div"));
    const next = document.body.appendChild(document.createElement("div"));
    first.style.color = next.style.color = "red";
    expect(document.body.querySelector("[style]")).toBe(first);
    first.id = next.id = "after";
    expect(first.getAttributeNames()).toEqual(["style", "id"]);
    expect(next.getAttributeNames()).toEqual(["id", "style"]);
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
