// What the HTML parser builds beyond the tree: declarative shadow roots, parser-set form
// owners, the scripting flag of documents without a browsing context, and selectedcontent.
// Expected values are Chromium 158's.
import { describe, expect, it } from "vite-plus/test";
import {
  type Document,
  type HTMLFormElement,
  type HTMLInputElement,
  type HTMLTemplateElement,
  type ShadowRoot,
  Window
} from "../index.js";

describe("declarative shadow roots", () => {
  it("attaches them in a document parse, with the template's flags", () => {
    const { document } = new Window({
      html:
        "<!doctype html><div id=h><template shadowrootmode=open shadowrootdelegatesfocus>" +
        "<style>b { color: red }</style><slot></slot><b>s</b></template>light</div>" +
        "<x-c id=c><template shadowrootmode=closed shadowrootclonable shadowrootserializable>one</template></x-c>"
    });
    const host = document.getElementById("h")!;
    const root = host.shadowRoot!;
    expect(root.mode).toBe("open");
    expect(root.delegatesFocus).toBe(true);
    expect(root.clonable).toBe(false);
    expect(root.host).toBe(host);
    expect(root.innerHTML).toBe("<style>b { color: red }</style><slot></slot><b>s</b>");
    expect(host.innerHTML).toBe("light");
    expect(document.querySelector("template")).toBeNull();
    expect(document.defaultView!.getComputedStyle(root.querySelector("b")!).color).toBe(
      "rgb(255, 0, 0)"
    );

    const closed = document.getElementById("c")!;
    expect(closed.shadowRoot).toBeNull();
    // A custom element's constructor hydrating the closed root gets it back, emptied.
    const hydrated = closed.attachShadow({ mode: "closed" });
    expect(hydrated.clonable).toBe(true);
    expect(hydrated.serializable).toBe(true);
    expect(hydrated.childNodes.length).toBe(0);
    expect(() => closed.attachShadow({ mode: "closed" })).toThrow(/already/);
    expect(() => host.attachShadow({ mode: "closed" })).toThrow(/already/);
  });

  it("gives ElementInternals a closed declarative root", () => {
    const { document, customElements, HTMLElement } = new Window({
      html: "<!doctype html><x-i><template shadowrootmode=closed>in</template></x-i>"
    });
    let found: ShadowRoot | null = null;
    customElements.define(
      "x-i",
      class extends HTMLElement {
        constructor() {
          super();
          found = this.attachInternals().shadowRoot;
        }
      }
    );
    expect(found).not.toBeNull();
    expect(found!.innerHTML).toBe("in");
    expect(document.querySelector("x-i")!.shadowRoot).toBeNull();
  });

  it("leaves templates as they are in innerHTML and DOMParser", () => {
    const { document, DOMParser } = new Window({ html: "<!doctype html><body>" });
    const markup = "<div id=h><template shadowrootmode=open>s</template></div>";
    document.body.innerHTML = markup;
    expect(document.getElementById("h")!.shadowRoot).toBeNull();
    const parsed = new DOMParser().parseFromString(markup, "text/html");
    expect(parsed.getElementById("h")!.shadowRoot).toBeNull();
    expect(parsed.querySelector("template")).not.toBeNull();
  });

  it("doesn't attach them in a clone of a DOMParser document", () => {
    const { DOMParser } = new Window({ html: "<!doctype html><body>" });
    const cloned = new DOMParser()
      .parseFromString("<body>", "text/html")
      .cloneNode(true) as Document;
    cloned.open();
    cloned.write("<div id=h><template shadowrootmode=open>w</template></div>");
    cloned.close();
    expect(cloned.getElementById("h")!.shadowRoot).toBeNull();
  });

  it("attaches them in document.write()", () => {
    const { document } = new Window({ html: "<!doctype html><body>" });
    document.open();
    document.write("<div id=h><template shadowrootmode=open>w</template></div>");
    document.close();
    expect(document.getElementById("h")!.shadowRoot!.innerHTML).toBe("w");
  });
});

describe("parser form owners", () => {
  it("owns controls of a form the parser closed in a table", () => {
    const { document } = new Window({
      html: "<!doctype html><table><form id=f><tr><td><input name=a></td></tr></form></table><input name=b>"
    });
    const form = document.getElementById("f") as HTMLFormElement;
    const [a, b] = Array.from(document.querySelectorAll("input")) as unknown as [
      HTMLInputElement,
      HTMLInputElement
    ];
    expect(a.form).toBe(form);
    expect(b.form).toBeNull();
    expect(form.elements!.length).toBe(1);
    expect(form.elements!.item(0)).toBe(a);
    // Moved out of the form's tree, the control loses it.
    a.remove();
    expect(a.form).toBeNull();
  });

  it("sets none in innerHTML", () => {
    const { document } = new Window({ html: "<!doctype html><body>" });
    const div = document.createElement("div");
    div.innerHTML = "<table><form id=f><tr><td><input name=a></td></tr></form></table>";
    document.body.append(div);
    expect((div.querySelector("input") as HTMLInputElement).form).toBeNull();
    expect((div.querySelector("form") as HTMLFormElement).elements!.length).toBe(0);
  });
});

describe("noscript without scripting", () => {
  it("parses as markup in DOMParser and createHTMLDocument documents", () => {
    const { document, DOMParser } = new Window({ html: "<!doctype html><body>" });
    const parsed = new DOMParser().parseFromString(
      "<head><noscript><link rel=a><p>c</p></noscript>",
      "text/html"
    );
    expect(parsed.documentElement.outerHTML).toBe(
      '<html><head><noscript><link rel="a"></noscript></head><body><p>c</p></body></html>'
    );
    const created = document.implementation.createHTMLDocument("");
    created.body.innerHTML = "<noscript><p>a</p></noscript>";
    expect(created.body.firstChild!.firstChild!.nodeType).toBe(1);
    const noscript = created.createElement("noscript");
    noscript.textContent = "a<b";
    expect(noscript.outerHTML).toBe("<noscript>a&lt;b</noscript>");
  });

  it("stays text in a scripted document, but not in template contents", () => {
    const { document } = new Window({ html: "<!doctype html><body>" });
    const noscript = document.createElement("noscript");
    noscript.innerHTML = "<p>a&amp;b</p>";
    expect(noscript.firstChild!.nodeType).toBe(3);
    const template = document.createElement("template") as HTMLTemplateElement;
    template.innerHTML = "<noscript><p>a</p></noscript>";
    expect(template.content.firstChild!.firstChild!.nodeType).toBe(1);
  });
});

describe("selectedcontent", () => {
  it("is filled from the selected option of parsed markup", () => {
    const { document } = new Window({
      html:
        "<!doctype html><select><button><selectedcontent></selectedcontent></button>" +
        "<option>a</option><option selected><b>x</b></option></select>"
    });
    expect(document.querySelector("selectedcontent")!.innerHTML).toBe("<b>x</b>");
  });
});

describe("raw binding", () => {
  it("rejects setInnerHtml on the document node", () => {
    const { document } = new Window({ html: "<!doctype html><body>" });
    const native = (
      document as unknown as {
        _native: { documentNode(): number; setInnerHtml(id: number, html: string): void };
      }
    )._native;
    expect(() => native.setInnerHtml(native.documentNode(), "<p>x</p>")).toThrow();
  });
});
