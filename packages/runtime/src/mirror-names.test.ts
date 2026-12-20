import { expect, it } from "vite-plus/test";
import { MIRRORED_HTML_NAMES } from "./element-names.js";
import { type HTMLTemplateElement, Window } from "./index.js";

// The mirror's name codes (native-core `html_name_code`) must name the same elements, in the
// same order, as MIRRORED_HTML_NAMES: a wrapper made from a code takes its nodeName from here.
it("names every mirrored HTML element as the store does", () => {
  const { document } = new Window();
  // A template's contents take any tag, <html> and <frameset> included.
  const template = document.createElement("template") as HTMLTemplateElement;
  // The parser drops these inside a template; a document holds them instead.
  const documentTags = new Set(["HTML", "HEAD", "BODY", "FRAMESET", "FRAME"]);
  const names = MIRRORED_HTML_NAMES.map((name) => {
    const lower = name.toLowerCase();
    if (documentTags.has(name)) {
      const markup =
        name === "FRAMESET" || name === "FRAME"
          ? "<frameset><frame></frameset>"
          : "<html><head></head><body></body></html>";
      const parsed = new Window().document;
      parsed.write(markup);
      const found = [
        parsed.documentElement,
        parsed.head,
        parsed.body,
        parsed.querySelector("frame")
      ];
      return found.find((element) => element?.nodeName === name)?.nodeName;
    }
    template.innerHTML = `<${lower}></${lower}>`;
    // The first read wraps the parsed element from the mirror's code.
    return template.content.firstChild!.nodeName;
  });
  expect(names).toEqual([...MIRRORED_HTML_NAMES]);
});

it("wraps nodes the mirror doesn't name from the store", () => {
  const { document } = new Window();
  document.body.innerHTML =
    "<my-widget></my-widget><unknown></unknown><svg><clipPath></clipPath></svg><math><mi>x</mi></math>" +
    "text<!--c-->";
  const [custom, unknown, svg, math, text, comment] = [...document.body.childNodes];
  expect([custom!.nodeName, unknown!.nodeName, svg!.nodeName, math!.nodeName]).toEqual([
    "MY-WIDGET",
    "UNKNOWN",
    "svg",
    "math"
  ]);
  expect(svg!.firstChild!.nodeName).toBe("clipPath");
  expect([text!.nodeName, comment!.nodeName]).toEqual(["#text", "#comment"]);
  expect(custom!.constructor.name).toBe("HTMLElement");
  expect(unknown!.constructor.name).toBe("HTMLUnknownElement");
});

it("forgets a freed node's name code when its slot is reused", () => {
  const { document } = new Window();
  // Slots are reused once freed, so a later node in a reused slot must not read the old code.
  for (let i = 0; i < 2000; i++) {
    document.body.innerHTML = i % 2 ? "<span>a</span>" : "<section><b>b</b></section>";
    expect(document.body.firstChild!.nodeName).toBe(i % 2 ? "SPAN" : "SECTION");
    expect(document.body.firstChild!.firstChild!.nodeName).toBe(i % 2 ? "#text" : "B");
  }
});
