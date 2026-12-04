// What the HTML parser builds beyond the tree: parser-set form owners and the scripting flag
// of documents without a browsing context.
// Expected values are Chromium 158's.
import { describe, expect, it } from "vite-plus/test";
import { type HTMLFormElement, type HTMLInputElement, Window } from "../index.js";

describe("parser form owners", () => {
  it("owns controls of a form the parser closed in a table", () => {
    const { document } = new Window({
      html: "<!doctype html><table><form id=f><tr><td><input name=a></td></tr></form></table><input name=b>"
    });
    const form = document.getElementById("f") as HTMLFormElement;
    const [a, b] = document.querySelectorAll("input") as unknown as HTMLInputElement[];
    expect(a.form).toBe(form);
    expect(b.form).toBeNull();
    expect(Array.from(form.elements)).toEqual([a]);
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
    expect((div.querySelector("form") as HTMLFormElement).elements.length).toBe(0);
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
    const template = document.createElement("template");
    template.innerHTML = "<noscript><p>a</p></noscript>";
    expect(template.content.firstChild!.firstChild!.nodeType).toBe(1);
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
