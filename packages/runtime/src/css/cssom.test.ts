import { describe, expect, it, vi } from "vite-plus/test";
import {
  CSSKeyframesRule,
  CSSMediaRule,
  CSSStyleRule,
  HTMLElement,
  HTMLStyleElement,
  Text,
  Window
} from "../index.js";

it("supports basic CSSStyleSheet and style elements", () => {
  const window = new Window();
  const sheet = new window.CSSStyleSheet();

  expect(sheet.cssRules).toHaveLength(0);
  expect(sheet.insertRule("body { color: red; margin: 1px; }")).toBe(0);
  expect(sheet.cssRules).toHaveLength(1);
  expect(sheet.cssRules[0]).toBeInstanceOf(window.CSSStyleRule);
  expect(sheet.cssRules[0].type).toBe(window.CSSRule.STYLE_RULE);
  expect(sheet.cssRules[0].parentStyleSheet).toBe(sheet);
  expect((sheet.cssRules[0] as CSSStyleRule).selectorText).toBe("body");
  expect((sheet.cssRules[0] as CSSStyleRule).style.color).toBe("red");
  expect((sheet.cssRules[0] as CSSStyleRule).style.margin).toBe("1px");
  expect((sheet.cssRules[0] as CSSStyleRule).style.parentRule).toBe(sheet.cssRules[0]);
  expect(sheet.insertRule("main { display: block; }", 1)).toBe(1);
  sheet.deleteRule(0);
  expect(Array.from(sheet.cssRules).map((rule) => rule.cssText)).toEqual([
    "main { display: block; }"
  ]);

  const mediaIndex = sheet.insertRule("@media screen { p { display: none; } }");
  const mediaRule = sheet.cssRules[mediaIndex] as CSSMediaRule;

  expect(mediaRule).toBeInstanceOf(window.CSSMediaRule);
  expect(mediaRule.conditionText).toBe("screen");
  expect(mediaRule.cssRules[0].parentRule).toBe(mediaRule);

  const style = window.document.createElement("style") as HTMLStyleElement;

  expect(style).toBeInstanceOf(window.HTMLStyleElement);
  expect(style.sheet).toBeNull();
  style.textContent = "h1 { color: blue; }\np { display: none; }";
  window.document.head.appendChild(style);

  expect(style.sheet).toBe(window.document.styleSheets[0]);
  style.disabled = true;
  expect(style.disabled).toBe(true);
  expect(style.getAttribute("disabled")).toBeNull();
  expect(style.sheet?.cssRules).toHaveLength(2);
  expect((style.sheet?.cssRules[0] as CSSStyleRule).selectorText).toBe("h1");
  expect((style.sheet?.cssRules[0] as CSSStyleRule).style.color).toBe("blue");
  style.textContent = "section { visibility: hidden; }";
  expect(Array.from(style.sheet?.cssRules ?? []).map((rule) => rule.cssText)).toEqual([
    "section { visibility: hidden; }"
  ]);
  style.textContent = "html { background-color: blue; }";
  style.disabled = false;
  const documentElementStyle = window.getComputedStyle(window.document.documentElement);
  expect(documentElementStyle.backgroundColor).toBe("rgb(0, 0, 255)");
  const textNode = style.firstChild as Text;
  textNode.data = "html { background-color: green; }";
  expect(style.sheet?.cssRules[0].cssText).toBe("html { background-color: green; }");
  expect(documentElementStyle.backgroundColor).toBe("rgb(0, 128, 0)");
  // Unrelated mutations keep the sheet; changes to its children replace it.
  window.document.body.append("unrelated");
  expect(style.sheet?.cssRules[0].cssText).toBe("html { background-color: green; }");
  const appended = style.appendChild(window.document.createTextNode("p { color: red; }"));
  expect(Array.from(style.sheet?.cssRules ?? []).map((rule) => rule.cssText)).toEqual([
    "html { background-color: green; }",
    "p { color: red; }"
  ]);
  appended.appendData(" a { color: red; }");
  expect(style.sheet?.cssRules).toHaveLength(3);
  appended.remove();
  expect(style.sheet?.cssRules).toHaveLength(1);
  style.remove();
  expect([...window.document.styleSheets]).toEqual([]);
  expect(style.sheet).toBeNull();
});

it.each([false, true])("rebuilds a reinserted style block from its text (layout: %s)", (layout) => {
  const window = new Window({ layout });
  try {
    const { document } = window;
    const target = document.body.appendChild(document.createElement("span"));
    const host = document.head.appendChild(document.createElement("div"));
    const style = host.appendChild(document.createElement("style")) as HTMLStyleElement;
    style.textContent = "span { opacity: .5 }";
    for (const read of ["none", "owner", "sheet"]) {
      const previous = style.sheet!;
      (previous.cssRules[0] as CSSStyleRule).style.opacity = ".2";
      expect(window.getComputedStyle(target).opacity).toBe("0.2");
      target.id = read;
      expect(style.sheet).toBe(previous);
      host.remove();
      if (read === "owner") expect(previous.ownerNode).toBeNull();
      if (read === "sheet") expect(style.sheet).toBeNull();
      document.head.appendChild(host);
      expect(previous.ownerNode).toBeNull();
      expect(window.getComputedStyle(target).opacity).toBe("0.5");
      expect(style.sheet).not.toBe(previous);
      expect(style.sheet!.ownerNode).toBe(style);
    }
  } finally {
    window.close();
  }
});

it("keeps a style element's @import rules and applies data: imports", () => {
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style") as HTMLStyleElement;
  style.textContent =
    '@import "data:text/css,body{color:green}" screen; ' +
    "@import url(other.css) layer(base) supports(display: grid); p { color: red; }";
  document.head.append(style);

  const sheet = style.sheet!;
  expect(sheet.cssRules).toHaveLength(3);
  const [first, second] = sheet.cssRules as unknown as InstanceType<typeof window.CSSImportRule>[];
  expect(first).toBeInstanceOf(window.CSSImportRule);
  expect(first.href).toBe("data:text/css,body{color:green}");
  expect(first.media.mediaText).toBe("screen");
  expect(first.layerName).toBeNull();
  expect(second.layerName).toBe("base");
  expect(second.supportsText).toBe("display: grid");
  expect(second.cssText).toBe('@import url("other.css") layer(base) supports(display: grid);');
  expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 128, 0)");

  const imported = first.styleSheet!;
  expect(imported.ownerRule).toBe(first);
  expect(imported.parentStyleSheet).toBe(sheet);
  expect(imported.cssRules[0].cssText).toBe("body { color: green; }");
  first.media.mediaText = "print";
  expect(first.cssText).toBe('@import url("data:text/css,body{color:green}") print;');
  expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 0, 0)");

  sheet.deleteRule(0);
  expect(imported.parentStyleSheet).toBeNull();
});

it("lists a shadow root's own sheets in shadowRoot.styleSheets", () => {
  const window = new Window();
  const host = window.document.createElement("div");
  window.document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const style = window.document.createElement("style") as HTMLStyleElement;
  style.textContent = ":host { color: red; }";
  shadow.append(style);
  shadow.adoptedStyleSheets = [new window.CSSStyleSheet()];

  expect([...shadow.styleSheets]).toEqual([style.sheet]);
  expect([...window.document.styleSheets]).toEqual([]);
});

it("applies stylesheet rules with fast selector prefiltering", () => {
  const window = new Window();
  const style = window.document.createElement("style");
  const parent = window.document.createElement("section");
  const button = window.document.createElement("button");
  button.className = "primary";
  parent.appendChild(button);
  window.document.body.appendChild(parent);

  style.textContent = `
      [data-missing] { color: red; }
      button::before { color: red; }
      button.primary { color: green; }
      [data-panel] .primary { background-color: blue; }
    `;
  window.document.head.appendChild(style);

  expect(window.getComputedStyle(button).color).toBe("rgb(0, 128, 0)");
  // Chromium's UA sheet gives buttons a background.
  expect(window.getComputedStyle(button).backgroundColor).toBe("rgb(239, 239, 239)");
  parent.setAttribute("data-panel", "");
  expect(window.getComputedStyle(button).backgroundColor).toBe("rgb(0, 0, 255)");
});

it("matches shadow stylesheet selectors anchored at host", () => {
  const window = new Window();
  const host = window.document.createElement("section");
  host.className = "active";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
      <style>
        :host { display: block; color: green; }
        :host(.active) .label { background-color: blue; }
        :host(.active) > .direct { width: 25px; }
        :host(.active) > .nested { width: 100px; }
        :host(.active) > div .nested { height: 30px; }
        :host-context(.theme) .label { height: 10px; }
      </style>
      <span class="label">Label</span>
      <button class="direct">Direct</button>
      <div><button class="nested">Nested</button></div>
    `;
  const wrapper = window.document.createElement("main");
  wrapper.className = "theme";
  wrapper.appendChild(host);
  window.document.body.appendChild(wrapper);
  const label = root.querySelector(".label") as HTMLElement;
  const direct = root.querySelector(".direct") as HTMLElement;
  const nested = root.querySelector(".nested") as HTMLElement;

  expect(window.getComputedStyle(host).color).toBe("rgb(0, 128, 0)");
  expect(window.getComputedStyle(label).backgroundColor).toBe("rgb(0, 0, 255)");
  // Stylo's selectors crate does not parse :host-context() (Chromium supports it).
  expect(window.getComputedStyle(label).height).toBe("auto");
  expect(window.getComputedStyle(direct).width).toBe("25px");
  expect(window.getComputedStyle(nested).width).toBe("auto");
  expect(window.getComputedStyle(nested).height).toBe("30px");
});

it("parses Chromium's :-webkit-autofill as written, matching nothing", () => {
  const window = new Window(`<style>input:-webkit-autofill { color: red; }</style><input>`);
  const rule = window.document.styleSheets[0]!.cssRules[0] as unknown as CSSStyleRule;
  expect(rule.selectorText).toBe("input:-webkit-autofill");
  expect(window.CSS.supports("selector(:-webkit-autofill)")).toBe(true);
  const input = window.document.querySelector("input")!;
  expect(input.matches(":-webkit-autofill")).toBe(false);
  expect(window.getComputedStyle(input).color).toBe("rgb(0, 0, 0)");
  window.close();
});

it("does not reject selectors based on punctuation inside attributes or Unicode names", () => {
  const window = new Window(`
      <style>
        a[href$=".pdf"] { display: none; }
        a[href="#main"] { visibility: hidden; }
        .café, #été { display: none; }
      </style>
      <a id="pdf" href="a.pdf">pdf</a><a id="fragment" href="#main">fragment</a>
      <div id="accent" class="café"></div><div id="été"></div>
      <a id="other" href="a.txt">other</a>
    `);
  const style = (id: string) => window.getComputedStyle(window.document.getElementById(id)!);
  expect(style("pdf").display).toBe("none");
  expect(style("fragment").visibility).toBe("hidden");
  expect(style("accent").display).toBe("none");
  expect(style("été").display).toBe("none");
  expect(style("other").display).not.toBe("none");
});

it("gives :not(), :is(), and :has() only their arguments' specificity", () => {
  const window = new Window();
  const document = window.document;
  const sheet = document.createElement("style");
  // Each pair has equal specificity, so the later rule wins.
  sheet.textContent = [
    ".box:not([aria-hidden]) { color: blue; }",
    "[data-theme] .box { color: white; }",
    ".box:is(.wide) { width: 1px; }",
    ".card .box { width: 2px; }",
    ".card:has(.box) { height: 1px; }",
    ".page .card { height: 2px; }"
  ].join("\n");
  document.head.appendChild(sheet);
  document.body.innerHTML =
    '<div class="page" data-theme="dark"><div class="card"><div class="box wide"></div></div></div>';
  const box = document.querySelector(".box") as HTMLElement;
  const card = document.querySelector(".card") as HTMLElement;
  expect(window.getComputedStyle(box).color).toBe("rgb(255, 255, 255)");
  expect(window.getComputedStyle(box).width).toBe("2px");
  expect(window.getComputedStyle(card).height).toBe("2px");

  // Arguments count by their most specific selector, type selectors
  // included, and :where() counts nothing.
  const more = document.createElement("style");
  more.textContent = [
    ":is(span) { color: green; }",
    ":where(span) { color: red; }",
    "em:not(.x, #y) { width: 5px; }",
    "#z em { width: 6px; }",
    ":is(.a, b) i { height: 3px; }",
    ".page i { height: 4px; }"
  ].join("\n");
  document.head.appendChild(more);
  document.body.innerHTML =
    '<div class="page"><b class="a"><i></i></b><span></span><em></em></div>';
  const span = document.querySelector("span") as HTMLElement;
  const em = document.querySelector("em") as HTMLElement;
  const italic = document.querySelector("i") as HTMLElement;
  expect(window.getComputedStyle(span).color).toBe("rgb(0, 128, 0)");
  expect(window.getComputedStyle(em).width).toBe("5px");
  expect(window.getComputedStyle(italic).height).toBe("4px");
});

it("does not let selector counts carry into a higher specificity", () => {
  const window = new Window();
  const document = window.document;
  const depth = 11;
  document.body.innerHTML = `${"<div>".repeat(depth)}<p class="x" id="p"></p>${"</div>".repeat(depth)}`;
  const sheet = document.createElement("style");
  // 0,1,0 beats 0,0,12 and 1,0,0 beats 0,11,0.
  sheet.textContent = [
    `.x { color: green; }`,
    `${"div ".repeat(depth)}p { color: red; }`,
    `#p { width: 1px; }`,
    `${".x".repeat(11)} { width: 2px; }`
  ].join("\n");
  document.head.appendChild(sheet);
  const paragraph = document.getElementById("p") as HTMLElement;
  const style = window.getComputedStyle(paragraph);
  expect(style.color).toBe("rgb(0, 128, 0)");
  expect(style.width).toBe("1px");
});

it("applies in-place rule edits to computed styles", () => {
  const window = new Window();
  const panel = window.document.createElement("section");
  const label = window.document.createElement("p");
  panel.className = "panel";
  label.className = "label";
  panel.appendChild(label);
  window.document.body.appendChild(panel);
  const style = window.document.createElement("style") as HTMLStyleElement;
  style.textContent = ".panel { color: blue; } .label { color: green; font: 12px serif; }";
  window.document.head.appendChild(style);
  const [panelRule, labelRule] = style.sheet?.cssRules as unknown as CSSStyleRule[];

  expect(window.getComputedStyle(label).color).toBe("rgb(0, 128, 0)");
  expect(window.getComputedStyle(label).fontSize).toBe("12px");

  panelRule.style.setProperty("color", "red", "important");
  labelRule.style.setProperty("font", "20px serif");
  // Each read follows a DOM write so the cached computed style is resolved again.
  label.setAttribute("data-step", "1");
  // In Chromium the parent's !important color does not beat the label's own color:
  // importance orders declarations for one element, and inheritance only fills in
  // what the element does not declare.
  expect(window.getComputedStyle(label).color).toBe("rgb(0, 128, 0)");
  expect(window.getComputedStyle(label).fontSize).toBe("20px");

  panelRule.style.setProperty("color", "red");
  label.setAttribute("data-step", "2");
  expect(window.getComputedStyle(label).color).toBe("rgb(0, 128, 0)");

  labelRule.selectorText = ".missing";
  label.setAttribute("data-step", "3");
  expect(window.getComputedStyle(label).color).toBe("rgb(255, 0, 0)");
  expect(window.getComputedStyle(label).fontSize).toBe("16px");
});

it("matches class selectors against any whitespace-separated class token", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  element.setAttribute("class", " first\tsecond\nthird\fsecond ");
  window.document.body.appendChild(element);
  const style = window.document.createElement("style");
  style.textContent = `
      .second.third { color: green; }
      .second.fourth { background-color: red; }
      div#main.first { width: 10px; }
    `;
  window.document.head.appendChild(style);

  expect(window.getComputedStyle(element).color).toBe("rgb(0, 128, 0)");
  expect(window.getComputedStyle(element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(window.getComputedStyle(element).width).toBe("auto");
  element.id = "main";
  expect(window.getComputedStyle(element).width).toBe("10px");
  element.classList.remove("third");
  expect(window.getComputedStyle(element).color).toBe("rgb(0, 0, 0)");
});

it("keeps supported stylesheet at-rules while ignoring invalid rules", () => {
  const window = new Window();
  const sheet = new window.CSSStyleSheet();

  expect(() =>
    sheet.replaceSync(`
        .card { color: red; }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        [data-vaul-handle-hitarea]: { width: 100%; }
        @media screen { .card { display: block; } @keyframes slide { to { opacity: 1; } } }
      `)
  ).not.toThrow();

  expect(Array.from(sheet.cssRules).map((rule) => rule.cssText)).toEqual(
    // Chromium writes keyframe selectors as percentages, and a space after a
    // @keyframes rule's brace.
    [
      ".card { color: red; }",
      "@keyframes fadeIn { \n  0% { opacity: 0; }\n  100% { opacity: 1; }\n}",
      "@media screen {\n  .card { display: block; }\n  @keyframes slide { \n  100% { opacity: 1; }\n}\n}"
    ]
  );
  // Chromium inserts at the start when insertRule has no index.
  const index = sheet.insertRule("@supports (display: grid) { .grid { display: grid; } }");
  expect(index).toBe(0);
  expect(sheet.cssRules[index]).toBeInstanceOf(window.CSSSupportsRule);
});

it("edits a stylesheet's rules before its cssRules are first read", () => {
  const window = new Window();
  const sheet = new window.CSSStyleSheet();
  sheet.replaceSync(".a { color: red; } .b { color: blue; }");
  expect(sheet.insertRule(".c { color: green; }", 1)).toBe(1);
  sheet.deleteRule(0);
  expect(() => sheet.insertRule(".d {}", 4)).toThrow(window.DOMException);
  expect(Array.from(sheet.cssRules).map((rule) => (rule as CSSStyleRule).selectorText)).toEqual([
    ".c",
    ".b"
  ]);
  // An attribute that only an unread sheet's selector tests still restyles.
  const style = window.document.createElement("style");
  style.textContent = "[data-lazy] { color: rgb(0, 128, 0); }";
  window.document.head.append(style);
  const element = window.document.createElement("div");
  window.document.body.append(element);
  expect(window.getComputedStyle(element).color).not.toBe("rgb(0, 128, 0)");
  element.setAttribute("data-lazy", "");
  expect(window.getComputedStyle(element).color).toBe("rgb(0, 128, 0)");
});

it("keeps style rules whose blocks have no valid declarations", () => {
  const window = new Window();
  const sheet = new window.CSSStyleSheet();

  // StyleX marks its rule groups with empty rules and reads them back.
  expect(sheet.insertRule('[stylesheet-group="0"]{}')).toBe(0);
  expect(sheet.insertRule(".a { junk }", 1)).toBe(1);
  expect(Array.from(sheet.cssRules).map((rule) => rule.cssText)).toEqual([
    '[stylesheet-group="0"] { }',
    ".a { }"
  ]);
  expect((sheet.cssRules[0] as CSSStyleRule).selectorText).toBe('[stylesheet-group="0"]');
  expect(() => sheet.insertRule("a: {}")).toThrow(expect.objectContaining({ name: "SyntaxError" }));

  const style = window.document.createElement("style") as HTMLStyleElement;
  style.textContent = ".empty {}\n.card { color: red; }";
  window.document.head.appendChild(style);
  expect(Array.from(style.sheet?.cssRules ?? []).map((rule) => rule.cssText)).toEqual([
    ".empty { }",
    ".card { color: red; }"
  ]);
});

describe("constructed style sheets", () => {
  it("replaces rules with replace() and replaceSync(), without @import", async () => {
    const window = new Window();
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync('@import url("a.css"); .a { color: red; } .b { color: blue; }');
    const [first] = sheet.cssRules;
    expect(Array.from(sheet.cssRules).map((rule) => rule.cssText)).toEqual([
      ".a { color: red; }",
      ".b { color: blue; }"
    ]);
    await expect(sheet.replace(".c { color: green; }")).resolves.toBe(sheet);
    expect(Array.from(sheet.cssRules).map((rule) => rule.cssText)).toEqual([
      ".c { color: green; }"
    ]);
    expect(first.parentStyleSheet).toBeNull();
    expect(() => sheet.insertRule('@import url("a.css");')).toThrow(
      expect.objectContaining({ name: "SyntaxError" })
    );
    expect(new window.CSSStyleSheet({ disabled: true }).disabled).toBe(true);
  });

  it("refuses replace() and replaceSync() on a style element's sheet", async () => {
    const window = new Window("<style>.a { color: red; }</style>");
    const sheet = (window.document.querySelector("style") as HTMLStyleElement).sheet!;
    expect(() => sheet.replaceSync(".b {}")).toThrow(
      expect.objectContaining({ name: "NotAllowedError" })
    );
    await expect(sheet.replace(".b {}")).rejects.toMatchObject({ name: "NotAllowedError" });
    expect([...sheet.cssRules].map((rule) => rule.cssText)).toEqual([".a { color: red; }"]);
  });
});

describe("style sheets that apply", () => {
  const setup = () => {
    const window = new Window("<div id=box></div>");
    const box = window.document.getElementById("box")!;
    const style = window.document.createElement("style") as HTMLStyleElement;
    style.textContent = "#box { color: red; }";
    window.document.head.append(style);
    const color = () => window.getComputedStyle(box).color;
    return { window, style, color };
  };

  it("carry Gecko-only properties only in declarations, as Chromium parses them", () => {
    const window = new Window(
      `<style>[data-x="a;resize: both"] { color: red }` +
        ` @supports (resize: both) and (scroll-margin: 1px 2px) { p { color: red } }` +
        ` @supports (scroll-snap-type: banana) { p { background-color: red } }` +
        ` div { scroll-snap-type: X Mandatory; scroll-snap-type: banana; resize: vertical; resize: nope }</style>` +
        `<div data-x="a;resize: both">x</div><p>p</p><textarea></textarea>`
    );
    const { document } = window;
    const sheet = (document.querySelector("style") as HTMLStyleElement).sheet!;
    const rules = sheet.cssRules;
    const div = window.getComputedStyle(document.querySelector("div")!);
    const p = window.getComputedStyle(document.querySelector("p")!);
    // A `;` inside an attribute selector doesn't start a declaration.
    expect(div.color).toBe("rgb(255, 0, 0)");
    expect(rules[0].cssText).toBe('[data-x="a;resize: both"] { color: red; }');
    // Conditions on carried properties hold when the value is valid.
    expect(p.color).toBe("rgb(255, 0, 0)");
    expect(p.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect((rules[1] as unknown as { conditionText: string }).conditionText).toBe(
      "(resize: both) and (scroll-margin: 1px 2px)"
    );
    // Invalid values are dropped, and keywords are normalized.
    expect(rules[3].cssText).toBe("div { scroll-snap-type: x mandatory; resize: vertical; }");
    expect([div.getPropertyValue("scroll-snap-type"), div.getPropertyValue("resize")]).toEqual([
      "x mandatory",
      "vertical"
    ]);
    expect(window.CSS.supports("scroll-snap-type", "banana")).toBe(false);
    expect(window.CSS.supports("(resize: both)")).toBe(true);
    const element = document.createElement("div");
    element.style.cssText = "scroll-snap-type: y proximity; scrollbar-gutter: wat; resize: auto";
    expect(element.style.cssText).toBe("scroll-snap-type: y; resize: auto;");
    // Chromium's UA sheet gives textareas `resize: auto`, which computes to `both`.
    const textarea = window.getComputedStyle(document.querySelector("textarea")!);
    expect(textarea.getPropertyValue("resize")).toBe("both");
  });

  it("carry logical scroll-margin and scroll-padding sides as Chromium cascades them", () => {
    // Expected values measured in Chromium 158.
    const window = new Window(
      `<style>#x1 { scroll-margin-top: 7px } .a { scroll-margin-block-start: 5px; scroll-padding-inline: 1em auto }` +
        ` #x3 { scroll-margin-block-start: 3px } .b { scroll-margin-top: 4px }` +
        ` .c { scroll-margin: 1px; scroll-margin-inline-start: 6px } .v { writing-mode: vertical-rl; direction: rtl }</style>` +
        `<div id=x1 class=a></div><div id=x2 class="a c"></div><div id=x3 class=b></div><div id=x4></div><div id=v class=v></div>`
    );
    const { document } = window;
    const sides = (id: string) => {
      const style = window.getComputedStyle(document.getElementById(id)!);
      return [
        "scroll-margin-top",
        "scroll-margin-block-start",
        "scroll-margin-left",
        "scroll-padding-inline-start",
        "scroll-margin"
      ].map((name) => style.getPropertyValue(name));
    };
    // The later declaration in the cascade wins, whether physical or logical.
    expect(sides("x1")).toEqual(["7px", "7px", "0px", "16px", "7px 0px 0px"]);
    expect(sides("x2")).toEqual(["1px", "1px", "6px", "16px", "1px 1px 1px 6px"]);
    expect(sides("x3")).toEqual(["3px", "3px", "0px", "auto", "3px 0px 0px"]);
    const sheet = (document.querySelector("style") as HTMLStyleElement).sheet!;
    expect(sheet.cssRules[1].cssText).toBe(
      ".a { scroll-margin-block-start: 5px; scroll-padding-inline: 1em auto; }"
    );

    const style = (document.getElementById("x4") as HTMLElement).style;
    style.cssText =
      "scroll-margin-block-start: 5px; scroll-margin-top: 7px; scroll-margin-inline: 2px";
    expect(style.cssText).toBe(
      "scroll-margin-block-start: 5px; scroll-margin-top: 7px; scroll-margin-inline: 2px;"
    );
    expect(Array.from({ length: style.length }, (_, i) => style.item(i))).toEqual([
      "scroll-margin-block-start",
      "scroll-margin-top",
      "scroll-margin-inline-start",
      "scroll-margin-inline-end"
    ]);
    expect(style.removeProperty("scroll-margin-top")).toBe("7px");
    expect(sides("x4")[0]).toBe("5px");
    style.setProperty("scroll-margin-top", "9px");
    expect(sides("x4")[0]).toBe("9px");
    expect(style.removeProperty("scroll-margin-block-start")).toBe("5px");
    expect(style.cssText).toBe("scroll-margin-inline: 2px; scroll-margin-top: 9px;");
    expect([
      window.CSS.supports("scroll-margin-block-start", "1px"),
      window.CSS.supports("scroll-padding-inline", "1px 2px 3px"),
      window.CSS.supports("scroll-margin-inline: 1em")
    ]).toEqual([true, false, true]);

    // Logical sides map to physical ones by the writing mode.
    const vertical = (document.getElementById("v") as HTMLElement).style;
    vertical.cssText =
      "scroll-margin-block-start: 5px; scroll-padding-inline: 1px 2px; scroll-margin-top: 7px";
    const computed = window.getComputedStyle(document.getElementById("v")!);
    expect(
      ["scroll-margin", "scroll-margin-block-start", "scroll-padding", "scroll-padding-inline"].map(
        (name) => computed.getPropertyValue(name)
      )
    ).toEqual(["7px 5px 0px 0px", "5px", "2px auto 1px", "1px 2px"]);
  });

  it("compute -webkit-text-stroke-width keywords as Chromium", () => {
    const window = new Window("<div></div>");
    const div = window.document.querySelector("div")!;
    const widths = ["thin", "medium", "thick", "2px"].map((width) => {
      div.style.setProperty("-webkit-text-stroke-width", width);
      return [
        div.style.getPropertyValue("-webkit-text-stroke-width"),
        window.getComputedStyle(div).getPropertyValue("-webkit-text-stroke-width")
      ];
    });
    expect(widths).toEqual([
      ["thin", "0.333333px"],
      ["medium", "1px"],
      ["thick", "1.66667px"],
      ["2px", "2px"]
    ]);
  });

  it("keep paged-media properties as Chromium", () => {
    const window = new Window(
      `<style>.p { page-break-before: always; size: A4 portrait; widows: calc(1 + 2) }</style>` +
        `<div style="print-color-adjust: exact; orphans: 5; page: cover"><p class=p></p></div>`
    );
    const { document, CSS } = window;
    const rule = (document.querySelector("style") as HTMLStyleElement).sheet!.cssRules[0];
    expect(rule.cssText).toBe(".p { break-before: page; size: a4; widows: calc(3); }");
    const p = window.getComputedStyle(document.querySelector("p")!);
    // `print-color-adjust`, `widows` and `orphans` inherit; `page` doesn't, and `size`
    // computes to "".
    expect(
      [
        "break-before",
        "page-break-before",
        "widows",
        "orphans",
        "print-color-adjust",
        "page",
        "size"
      ].map((name) => p.getPropertyValue(name))
    ).toEqual(["page", "always", "3", "5", "exact", "auto", ""]);
    const names = Array.from({ length: p.length }, (_, i) => p.item(i));
    expect(
      ["break-before", "widows", "print-color-adjust", "page", "size"].map((name) =>
        names.includes(name)
      )
    ).toEqual([true, true, true, false, false]);
    const div = document.body.appendChild(document.createElement("div"));
    div.style.cssText =
      "break-after: always; break-after: column; widows: 0; size: 10px 10px; -webkit-print-color-adjust: exact";
    expect(div.style.cssText).toBe(
      "break-after: column; size: 10px 10px; print-color-adjust: exact;"
    );
    expect(div.style.getPropertyValue("page-break-after")).toBe("");
    div.style.cssText = "break-inside: avoid-page";
    expect([
      div.style.getPropertyValue("page-break-inside"),
      window.getComputedStyle(div).getPropertyValue("page-break-inside")
    ]).toEqual(["", "avoid"]);
    expect(
      [
        ["page-break-before", "always"],
        ["page-break-before", "page"],
        ["break-before", "always"],
        ["break-before", "recto"],
        ["widows", "1"],
        ["orphans", "auto"],
        ["size", "a4 landscape"],
        ["color-adjust", "exact"]
      ].map(([name, value]) => CSS.supports(name, value))
    ).toEqual([true, false, false, true, true, false, true, false]);
  });

  it("serialize transform matrices as Chromium", () => {
    const window = new Window(
      `<div></div><svg width=200 height=100 viewBox="0 0 50 50"><rect width=10 height=10 style="transform: translate(50%, 10%)"/>` +
        `<g style="transform: translate(50%, 10%)"><svg><rect style="transform: translateX(10%)"/></svg></g>` +
        `<rect style="display: none; transform: translate(50%, 10%)"/></svg>` +
        `<svg width=200 height=100 viewBox="0 0 -5 50"><rect style="transform: translate(50%, 10%)"/></svg>`
    );
    const { document } = window;
    const div = document.querySelector("div")!;
    const transforms = [
      "rotate(90deg)",
      "rotate(-0.25turn)",
      "rotateY(180deg)",
      "rotate3d(1, 1, 0, 90deg)",
      "rotate(1e-7deg)",
      "translate(1234567px, 0.00001234px)"
    ].map((transform) => {
      div.style.transform = transform;
      return window.getComputedStyle(div).transform;
    });
    // Exact quarter turns, and C's %.6g (Chromium 158).
    expect(transforms).toEqual([
      "matrix(0, 1, -1, 0, 0, 0)",
      "matrix(0, -1, 1, 0, 0, 0)",
      "matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)",
      "matrix3d(0.5, 0.5, -0.707107, 0, 0.5, 0.5, 0.707107, 0, 0.707107, -0.707107, 0, 0, 0, 0, 0, 1)",
      "matrix(1, 1.74533e-09, -1.74533e-09, 1, 0, 0)",
      "matrix(1, 0, 0, 1, 1.23457e+06, 1.234e-05)"
    ]);
    // Inside SVG, percentages resolve against the nearest viewport's view box: its
    // viewBox, else its size (a nested <svg> is 100% of its own viewport).
    expect(
      [...document.querySelectorAll("svg *")].map(
        (element) => `${element.localName} ${window.getComputedStyle(element).transform}`
      )
    ).toEqual([
      "rect matrix(1, 0, 0, 1, 25, 5)",
      "g matrix(1, 0, 0, 1, 25, 5)",
      "svg none",
      "rect matrix(1, 0, 0, 1, 5, 0)",
      "rect none",
      "rect matrix(1, 0, 0, 1, 100, 10)"
    ]);
  });

  it("follow the disabled flag of a sheet and its style element", () => {
    const { window, style, color } = setup();
    expect(color()).toBe("rgb(255, 0, 0)");
    style.sheet!.disabled = true;
    expect(color()).toBe("rgb(0, 0, 0)");
    style.sheet!.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");
    style.disabled = true;
    expect(style.sheet!.disabled).toBe(true);
    expect(color()).toBe("rgb(0, 0, 0)");
    style.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");

    const adopted = new window.CSSStyleSheet();
    adopted.replaceSync("#box { color: blue; }");
    window.document.adoptedStyleSheets = [adopted];
    expect(color()).toBe("rgb(0, 0, 255)");
    adopted.disabled = true;
    expect(color()).toBe("rgb(255, 0, 0)");
    adopted.disabled = false;
    expect(color()).toBe("rgb(0, 0, 255)");

    // Without a sheet, a style element is not disabled and ignores the setter.
    const detached = window.document.createElement("style") as HTMLStyleElement;
    detached.disabled = true;
    expect(detached.disabled).toBe(false);
  });

  it("follow media lists from the media attribute and the sheet", () => {
    const { window, style, color } = setup();
    style.media = "print";
    expect(style.sheet!.media.mediaText).toBe("print");
    expect(color()).toBe("rgb(0, 0, 0)");
    style.media = "screen";
    expect(color()).toBe("rgb(255, 0, 0)");
    style.media = "(max-width: 500px)";
    expect(color()).toBe("rgb(0, 0, 0)");
    window.resizeTo(400, 300);
    expect(color()).toBe("rgb(255, 0, 0)");
    style.removeAttribute("media");
    expect(style.sheet!.media.mediaText).toBe("");
    style.sheet!.media.mediaText = "print";
    expect(color()).toBe("rgb(0, 0, 0)");
    style.sheet!.media.deleteMedium("print");
    expect(color()).toBe("rgb(255, 0, 0)");

    const constructed = new window.CSSStyleSheet({ media: "print" });
    expect(constructed.media.mediaText).toBe("print");
  });

  it("apply titled sheets of the preferred set only", () => {
    const { window, style, color } = setup();
    style.title = "preferred";
    expect(style.sheet!.title).toBe("preferred");
    const alternate = window.document.createElement("style") as HTMLStyleElement;
    alternate.title = "alternate";
    alternate.textContent = "#box { color: blue; }";
    window.document.head.append(alternate);
    expect(color()).toBe("rgb(255, 0, 0)");
    const persistent = window.document.createElement("style") as HTMLStyleElement;
    persistent.textContent = "#box { background-color: green; }";
    window.document.head.append(persistent);
    expect(window.getComputedStyle(window.document.getElementById("box")!).backgroundColor).toBe(
      "rgb(0, 128, 0)"
    );
    alternate.title = "preferred";
    expect(color()).toBe("rgb(0, 0, 255)");
    // The preferred name stays once set.
    style.remove();
    alternate.title = "other";
    expect(color()).toBe("rgb(0, 0, 0)");
  });

  it("take the preferred set from the first titled sheet added, not tree order", () => {
    const window = new Window("<div id=box></div>");
    const { head } = window.document;
    const titled = (title: string, css: string) => {
      const style = window.document.createElement("style") as HTMLStyleElement;
      style.title = title;
      style.textContent = css;
      return style;
    };
    const preferred = titled("preferred", "#box { color: green; }");
    head.prepend(preferred);
    head.prepend(titled("not preferred", "#box { color: red; }"));
    expect(preferred.sheet!.ownerNode).toBe(preferred);
    expect(window.getComputedStyle(window.document.getElementById("box")!).color).toBe(
      "rgb(0, 128, 0)"
    );
  });

  // Duplicates are legal; the debug binding used to abort on a Stylo assertion here.
  it("apply a sheet adopted more than once at its last position", () => {
    const window = new Window("<div id=box></div>");
    const { document } = window;
    const box = document.getElementById("box")!;
    const red = new window.CSSStyleSheet();
    red.replaceSync("#box { color: red; }");
    const blue = new window.CSSStyleSheet();
    blue.replaceSync("#box { color: blue; }");
    document.adoptedStyleSheets = [red, blue, red];
    expect(document.adoptedStyleSheets).toEqual([red, blue, red]);
    expect(window.getComputedStyle(box).color).toBe("rgb(255, 0, 0)");
    document.adoptedStyleSheets = [blue, red, blue];
    expect(window.getComputedStyle(box).color).toBe("rgb(0, 0, 255)");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, red];
    expect(window.getComputedStyle(box).color).toBe("rgb(255, 0, 0)");

    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<span id=box></span>";
    root.adoptedStyleSheets = [red, blue, red, red];
    expect(window.getComputedStyle(root.getElementById("box")!).color).toBe("rgb(255, 0, 0)");
  });

  // Chromium's adoptedStyleSheets is an ObservableArray: changing it in place restyles.
  it("restyle when adoptedStyleSheets changes in place", () => {
    const window = new Window("<div id=box></div>");
    const { document } = window;
    const red = new window.CSSStyleSheet();
    red.replaceSync("#box { color: red; }");
    const blue = new window.CSSStyleSheet();
    blue.replaceSync("#box { color: blue; }");
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<span id=box></span>";
    for (const [owner, box] of [
      [document, document.getElementById("box")!],
      [root, root.getElementById("box")!]
    ] as const) {
      const color = () => window.getComputedStyle(box).color;
      const list = owner.adoptedStyleSheets;
      expect(owner.adoptedStyleSheets).toBe(list);
      expect(Array.isArray(list)).toBe(true);
      expect(color()).toBe("rgb(0, 0, 0)");
      list.push(red);
      expect(color()).toBe("rgb(255, 0, 0)");
      list.push(blue);
      expect(color()).toBe("rgb(0, 0, 255)");
      list.pop();
      expect(color()).toBe("rgb(255, 0, 0)");
      list.splice(0, 1, blue);
      expect(color()).toBe("rgb(0, 0, 255)");
      list[1] = red;
      expect(color()).toBe("rgb(255, 0, 0)");
      list.length = 1;
      expect(color()).toBe("rgb(0, 0, 255)");
      list.unshift(red);
      list.reverse();
      expect(color()).toBe("rgb(255, 0, 0)");
      expect(Reflect.deleteProperty(list, "0")).toBe(false);
      expect(Reflect.deleteProperty(list, "1")).toBe(true);
      expect([...list]).toEqual([blue]);
      list.shift();
      expect(color()).toBe("rgb(0, 0, 0)");
      // Assigning keeps the same array.
      owner.adoptedStyleSheets = [red];
      expect(list).toEqual([red]);
      expect(color()).toBe("rgb(255, 0, 0)");
      owner.adoptedStyleSheets = [];
    }
  });

  it("check what adoptedStyleSheets is given as Chromium does", () => {
    const window = new Window("<style>#box { color: red; }</style><div id=box></div>");
    const { document } = window;
    const sheet = new window.CSSStyleSheet();
    const owned = (document.querySelector("style") as unknown as { sheet: typeof sheet }).sheet;
    const list = document.adoptedStyleSheets;
    expect(() => list.push({} as never)).toThrow(TypeError);
    expect(() => {
      list[0] = null as never;
    }).toThrow(TypeError);
    expect(() => list.push(owned)).toThrow(expect.objectContaining({ name: "NotAllowedError" }));
    expect(() => {
      document.adoptedStyleSheets = [sheet, owned];
    }).toThrow(expect.objectContaining({ name: "NotAllowedError" }));
    expect(() => {
      document.adoptedStyleSheets = null as never;
    }).toThrow(TypeError);
    expect(list).toHaveLength(0);
    // Indices past the end and a longer length are refused rather than leaving holes.
    expect(Reflect.set(list, "1", sheet)).toBe(false);
    expect(Reflect.set(list, "length", 2)).toBe(false);
    expect(() => {
      list.length = 1.5;
    }).toThrow(RangeError);
    expect(Object.isExtensible(list)).toBe(true);
    expect(Reflect.preventExtensions(list)).toBe(false);
    list.push(sheet);
    expect(list).toHaveLength(1);

    // An Array.prototype setter never sees the backing list.
    let seen: unknown = null;
    Object.defineProperty(Array.prototype, "1", {
      configurable: true,
      set(this: unknown) {
        seen = this;
      }
    });
    try {
      document.adoptedStyleSheets = [sheet, new window.CSSStyleSheet()];
      list.push(new window.CSSStyleSheet());
    } finally {
      delete (Array.prototype as unknown as Record<string, unknown>)["1"];
    }
    expect(seen).toBeNull();
    expect(list).toHaveLength(3);
  });
});

describe("CSSOM rule edits that reach the cascade", () => {
  const load = (css: string, body: string) => {
    const window = new Window({ html: `<!doctype html><style>${css}</style>${body}` });
    const { document } = window;
    const rules = document.styleSheets[0].cssRules;
    const computed = (id: string) => window.getComputedStyle(document.getElementById(id)!);
    return { window, document, rules, computed };
  };

  it("applies a @media rule's new media list", () => {
    const { rules, computed } = load("@media screen { #a { color: rgb(255, 0, 0) } }", "<p id=a>");
    const media = rules[0] as CSSMediaRule;
    expect(computed("a").color).toBe("rgb(255, 0, 0)");
    media.media.mediaText = "print";
    expect(media.conditionText).toBe("print");
    expect(computed("a").color).toBe("rgb(0, 0, 0)");
    media.media.appendMedium("(min-width:0px)");
    expect(media.media.mediaText).toBe("print, (min-width: 0px)");
    expect(media.cssText.replace(/\s+/g, " ")).toBe(
      "@media print, (min-width: 0px) { #a { color: rgb(255, 0, 0); } }"
    );
    expect(computed("a").color).toBe("rgb(255, 0, 0)");
  });

  it("applies a keyframe's new keyText and a @keyframes rule's new name", () => {
    const { rules, computed } = load(
      "@keyframes grow { 0% { width: 100px } 100% { width: 200px } } " +
        "@keyframes spin { 0% { height: 100px } 100% { height: 200px } } " +
        "#a { width: 0px; animation: grow 100s -50s paused linear } " +
        "#b { height: 0px; animation: other 100s -50s paused linear }",
      "<div id=a></div><div id=b></div>"
    );
    const grow = rules[0] as CSSKeyframesRule;
    // Iterable like an interface with an indexed getter and a length (Chromium 158).
    expect([...grow]).toEqual([grow.cssRules[0], grow.cssRules[1]]);
    expect(computed("a").width).toBe("150px");
    grow.cssRules[1].keyText = "50%";
    expect(grow.cssRules[1].keyText).toBe("50%");
    expect(computed("a").width).toBe("200px");
    expect(() => {
      grow.cssRules[1].keyText = "nope";
    }).toThrow(expect.objectContaining({ name: "SyntaxError" }));
    expect(grow.cssRules[1].keyText).toBe("50%");
    grow.cssRules[0].keyText = "from";
    expect(grow.cssRules[0].keyText).toBe("0%");

    expect(computed("b").height).toBe("0px");
    (rules[1] as CSSKeyframesRule).name = "other";
    expect((rules[1] as CSSKeyframesRule).name).toBe("other");
    expect(computed("b").height).toBe("150px");

    // A keyframe that doesn't parse is ignored.
    grow.appendRule("nope");
    expect(grow.cssRules).toHaveLength(2);
  });

  it("invalidates :has() written in any case", () => {
    const { document, computed } = load(
      ".p:HAS(.c) { color: rgb(255, 0, 0) }",
      "<div class=p id=p><span id=s>x</span></div>"
    );
    expect(computed("p").color).toBe("rgb(0, 0, 0)");
    document.getElementById("s")!.className = "c";
    expect(computed("p").color).toBe("rgb(255, 0, 0)");
  });

  it("starts a transition given through rule.style", () => {
    const { document, rules, computed } = load(
      "#a { opacity: 1 } #a.x { opacity: 0 }",
      "<div id=a>x</div>"
    );
    (rules[0] as CSSStyleRule).style.setProperty("transition", "opacity 1s");
    expect(computed("a").opacity).toBe("1");
    const element = document.getElementById("a")!;
    element.className = "x";
    expect(computed("a").opacity).toBe("1");
    expect(element.getAnimations()).toHaveLength(1);
  });

  it("restyles after a rule's declarations change", () => {
    const { rules, computed } = load("#a { color: rgb(255, 0, 0) }", "<p id=a>");
    const style = (rules[0] as CSSStyleRule).style;
    for (const color of ["rgb(0, 0, 255)", "rgb(0, 128, 0)", "rgb(255, 0, 0)"]) {
      style.color = color;
      expect(computed("a").color).toBe(color);
    }
  });

  it("updates sheet capabilities across successive rule.style edits", () => {
    const { rules, computed } = load("div { color: red }", "<div id=a></div>");
    const style = (rules[0] as CSSStyleRule).style;
    expect(computed("a").display).toBe("block");

    style.opacity = "0.3";
    expect(computed("a").opacity).toBe("0.3");

    style.display = "none";
    expect(computed("a").display).toBe("none");

    style.pointerEvents = "none";
    expect(computed("a").pointerEvents).toBe("none");

    style.overflow = "hidden";
    expect(computed("a").overflow).toBe("hidden");

    style.direction = "rtl";
    expect(computed("a").direction).toBe("rtl");

    style.position = "fixed";
    expect(computed("a").position).toBe("fixed");

    style.transform = "translateX(10px)";
    expect(computed("a").transform).toBe("matrix(1, 0, 0, 1, 10, 0)");

    style.animationName = "fade";
    expect(computed("a").animationName).toBe("fade");

    // Verify `will-change` updates sheet capabilities independently of `transform`.
    const willChangeCase = load("div { color: red }", "<div id=w></div>");
    const willChangeStyle = (willChangeCase.rules[0] as CSSStyleRule).style;
    expect(willChangeCase.computed("w").getPropertyValue("will-change")).toBe("auto");
    willChangeStyle.setProperty("will-change", "transform");
    expect(willChangeCase.computed("w").getPropertyValue("will-change")).toBe("transform");
  });

  it("does not hide active CSS transitions behind sheetless property bypasses", () => {
    // Both reads must sample the start of the transition, even on a busy worker.
    vi.useFakeTimers();
    try {
      const window = new Window("<!doctype html><div></div>");
      const el = window.document.querySelector("div") as HTMLElement;
      el.style.cssText = "transition: 10s linear; transform: translateX(100px); opacity: 0.2";
      expect(window.getComputedStyle(el).transform).toBe("matrix(1, 0, 0, 1, 100, 0)");
      expect(window.getComputedStyle(el).opacity).toBe("0.2");

      el.style.removeProperty("transform");
      el.style.removeProperty("opacity");
      expect(window.getComputedStyle(el).transform).toBe("matrix(1, 0, 0, 1, 100, 0)");
      expect(window.getComputedStyle(el).opacity).toBe("0.2");

      vi.advanceTimersByTime(5000);
      expect(window.getComputedStyle(el).opacity).toBe("0.6");
    } finally {
      vi.useRealTimers();
    }
  });
});

it("serializes a computed fragment-only url() as written", () => {
  const window = new Window({
    html: "<!doctype html><style>#a { clip-path: url(#c); mask-image: url('#m'); background-image: url(a.png) }</style><div id=a></div>"
  });
  const style = window.getComputedStyle(window.document.getElementById("a")!);
  expect(style.getPropertyValue("clip-path")).toBe('url("#c")');
  expect(style.getPropertyValue("mask-image")).toBe('url("#m")');
  // A relative URL stays as written (docs/design/stylo-servo-gaps.md).
  expect(style.getPropertyValue("background-image")).toBe('url("a.png")');
});

describe("CSSOM rule lists and rule interfaces as in Chromium", () => {
  it("keeps live rule and sheet lists, making rule objects only when read", () => {
    const window = new Window({
      html: "<style id=a>.a { color: red } .b { color: blue }</style><p>x</p>"
    });
    const { document } = window;
    const sheet = (document.getElementById("a") as HTMLStyleElement).sheet!;
    const rules = sheet.cssRules;
    expect(rules).toBeInstanceOf(window.CSSRuleList);
    expect(Object.prototype.toString.call(rules)).toBe("[object CSSRuleList]");
    expect(Array.isArray(rules)).toBe(false);
    expect(sheet.cssRules).toBe(rules);
    expect(sheet.rules).toBe(rules);
    expect(rules.item(1)).toBe(rules[1]);
    expect(rules.item(5)).toBeNull();
    expect(rules[5]).toBeUndefined();
    expect(Object.keys(rules)).toEqual(["0", "1"]);
    expect([...rules].map((rule) => rule.cssText)).toEqual([
      ".a { color: red; }",
      ".b { color: blue; }"
    ]);
    // Live: an insert at the end shows without a new list.
    sheet.insertRule(".c { color: green }", rules.length);
    expect(rules).toHaveLength(3);
    expect((rules[2] as CSSStyleRule).selectorText).toBe(".c");
    const b = rules[1];
    sheet.insertRule(".z {}", 0);
    expect(rules[2]).toBe(b);
    expect((b as CSSStyleRule).style.color).toBe("blue");
    (b as CSSStyleRule).style.color = "lime";
    expect(sheet.cssRules[2]!.cssText).toBe(".b { color: lime; }");

    const sheets = document.styleSheets;
    expect(sheets).toBeInstanceOf(window.StyleSheetList);
    expect(document.styleSheets).toBe(sheets);
    expect(sheets.item(0)).toBe(sheet);
    expect(sheets[0]).toBe(sheet);
    const style = document.createElement("style");
    style.textContent = "p { top: 0 }";
    document.head.append(style);
    expect(sheets).toHaveLength(2);
    expect(sheet).toBeInstanceOf(window.StyleSheet);
    expect(sheet.type).toBe("text/css");
  });

  it("retains no rule objects for inserts at cssRules.length", () => {
    const window = new Window({ html: "<style id=a></style>" });
    const sheet = (window.document.getElementById("a") as HTMLStyleElement).sheet!;
    for (let index = 0; index < 50; index++) {
      sheet.insertRule(`.r${index} { color: red }`, sheet.cssRules.length);
    }
    // Rules read before and after a replace are new objects; the list stays.
    const list = sheet.cssRules;
    expect(list).toHaveLength(50);
    expect((list[49] as CSSStyleRule).selectorText).toBe(".r49");
    (window.document.getElementById("a") as HTMLStyleElement).textContent = ".n {}";
    const next = (window.document.getElementById("a") as HTMLStyleElement).sheet!;
    expect(next.cssRules).toHaveLength(1);
  });

  it("converts rule indexes as WebIDL does and checks arguments", () => {
    const window = new Window();
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(".a {} .b {}");
    expect(sheet.insertRule(".frac {}", 1.7)).toBe(1);
    expect(sheet.insertRule(".str {}", "abc" as unknown as number)).toBe(0);
    expect(() => sheet.insertRule(".neg {}", -1)).toThrow(
      expect.objectContaining({ name: "IndexSizeError" })
    );
    expect(() => sheet.insertRule('@charset "utf-8";', 0)).toThrow(
      expect.objectContaining({ name: "SyntaxError" })
    );
    expect(() => (sheet.insertRule as () => number)()).toThrow(TypeError);
    expect(() => (sheet.deleteRule as () => void)()).toThrow(TypeError);
    expect(() => sheet.deleteRule(-1)).toThrow(expect.objectContaining({ name: "IndexSizeError" }));
    expect(Array.from(sheet.cssRules, (rule) => rule.cssText)).toEqual([
      ".str { }",
      ".a { }",
      ".frac { }",
      ".b { }"
    ]);
  });

  it("inserts and deletes rules nested in a style rule", () => {
    const window = new Window({
      html: "<style id=a>.a { color: red }</style><div class=a><b>x</b></div>"
    });
    const { document } = window;
    const sheet = (document.getElementById("a") as HTMLStyleElement).sheet!;
    const rule = sheet.cssRules[0] as CSSStyleRule;
    expect(rule).toBeInstanceOf(window.CSSGroupingRule);
    expect(rule.insertRule("& b { color: blue }", 0)).toBe(0);
    expect(rule.cssText).toBe(".a {\n  color: red;\n  & b { color: blue; }\n}");
    expect(rule.cssRules[0]!.parentRule).toBe(rule);
    expect(window.getComputedStyle(document.querySelector("b")!).color).toBe("rgb(0, 0, 255)");
    rule.deleteRule(0);
    expect(rule.cssRules).toHaveLength(0);
    expect(window.getComputedStyle(document.querySelector("b")!).color).toBe("rgb(255, 0, 0)");
  });

  it("gives @property, @namespace, @starting-style and nested declarations their interfaces", () => {
    const window = new Window({
      html:
        "<style id=a>@namespace svg url(http://www.w3.org/2000/svg);" +
        '@property --my { syntax: "<length>"; inherits: false; initial-value: 0px; }' +
        "@starting-style { .s { opacity: 0 } }" +
        ".n { color: red; &:hover { color: blue } bottom: 0 }" +
        "@keyframes k { from { top: 0 } to { top: 1px } }</style>"
    });
    const rules = (window.document.getElementById("a") as HTMLStyleElement).sheet!.cssRules;
    const namespace = rules[0] as InstanceType<typeof window.CSSNamespaceRule>;
    expect(namespace).toBeInstanceOf(window.CSSNamespaceRule);
    expect([namespace.prefix, namespace.namespaceURI, namespace.type]).toEqual([
      "svg",
      "http://www.w3.org/2000/svg",
      10
    ]);
    const property = rules[1] as InstanceType<typeof window.CSSPropertyRule>;
    expect(property).toBeInstanceOf(window.CSSPropertyRule);
    expect([property.name, property.syntax, property.inherits, property.initialValue]).toEqual([
      "--my",
      "<length>",
      false,
      "0px"
    ]);
    expect(rules[2]).toBeInstanceOf(window.CSSStartingStyleRule);
    expect((rules[2] as InstanceType<typeof window.CSSStartingStyleRule>).cssRules).toHaveLength(1);
    const nested = (rules[3] as CSSStyleRule).cssRules[1]!;
    expect(nested).toBeInstanceOf(window.CSSNestedDeclarations);
    expect((nested as InstanceType<typeof window.CSSNestedDeclarations>).style.bottom).toBe("0px");
    expect((rules[4] as CSSKeyframesRule).length).toBe(2);
  });

  it("has Chromium's rule constants and illegal constructors", () => {
    const window = new Window();
    const { CSSRule } = window;
    const prototype = CSSRule.prototype as unknown as Record<string, number>;
    expect([CSSRule.CHARSET_RULE, CSSRule.MARGIN_RULE, prototype.STYLE_RULE]).toEqual([2, 9, 1]);
    expect(Object.keys(CSSRule)).toHaveLength(13);
    expect("SCOPE_RULE" in CSSRule).toBe(false);
    for (const name of [
      "CSSRule",
      "CSSStyleRule",
      "CSSGroupingRule",
      "CSSKeyframesRule",
      "CSSFontFaceRule",
      "CSSRuleList",
      "MediaList",
      "StyleSheet",
      "StyleSheetList"
    ] as const) {
      expect(() => new (window[name] as unknown as new () => unknown)(), name).toThrow(TypeError);
    }
    expect(() =>
      window.getComputedStyle(null as unknown as InstanceType<typeof window.Element>)
    ).toThrow(TypeError);
  });

  it("leaves out the rules of an @import whose supports() is false, exposing its sheet", () => {
    const window = new Window({
      html:
        '<style id=a>@import url("data:text/css,%23c{color:rgb(255,0,0)}") supports(not (display: grid));' +
        '@import url("data:text/css,%23d{color:rgb(255,0,0)}") supports(resize: both);</style>' +
        "<p id=c>c</p><p id=d>d</p>"
    });
    const { document } = window;
    const rules = (document.getElementById("a") as HTMLStyleElement).sheet!.cssRules;
    const color = (id: string) => window.getComputedStyle(document.getElementById(id)!).color;
    expect([color("c"), color("d")]).toEqual(["rgb(0, 0, 0)", "rgb(255, 0, 0)"]);
    const inert = rules[0] as InstanceType<typeof window.CSSImportRule>;
    expect(inert.styleSheet?.cssRules).toHaveLength(1);
    expect((rules[1] as InstanceType<typeof window.CSSImportRule>).supportsText).toBe(
      "resize: both"
    );
  });

  it("answers CSS.supports for pointer-events and bare conditions as Chromium", () => {
    const { CSS } = new Window();
    expect(CSS.supports("pointer-events", "all")).toBe(true);
    expect(CSS.supports("pointer-events", "none")).toBe(true);
    expect(CSS.supports("(pointer-events: visiblePainted)")).toBe(true);
    expect(CSS.supports("not (resize: both)")).toBe(false);
    expect(CSS.supports(" color", "red")).toBe(false);
    expect(CSS.supports("--x", "")).toBe(false);
  });
});

describe("style sheets after mutations that leave their owners alone", () => {
  // The runtime collects sheets again only when a style, link, base or meta element
  // connects, disconnects, moves or changes (native-core's sheet owners), not after
  // every mutation.
  const color = (window: Window, element: Parameters<Window["getComputedStyle"]>[0]) =>
    window.getComputedStyle(element).color;
  const stats = (window: Window) =>
    (window.document as unknown as { _native: { styloStats(): number[] } })._native.styloStats();

  it("sees style changes in the document and in shadow trees", () => {
    const window = new Window({
      html: `<style id=s>p { color: rgb(1, 1, 1) }</style><p id=t>x</p><div id=light></div><div id=host></div>`
    });
    const document = window.document;
    const t = document.getElementById("t")!;
    const light = document.getElementById("light")!;
    const host = document.getElementById("host")!;
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>p { color: rgb(2, 2, 2) }</style><p>in</p>`;
    const inner = root.querySelector("p")!;
    expect(color(window, t)).toBe("rgb(1, 1, 1)");
    expect(color(window, inner)).toBe("rgb(2, 2, 2)");

    // Unrelated mutations, then a style's text in each tree.
    t.className = "a";
    light.append(document.createElement("b"));
    expect(color(window, t)).toBe("rgb(1, 1, 1)");
    document.getElementById("s")!.textContent = "p { color: rgb(3, 3, 3) }";
    root.querySelector("style")!.firstChild!.textContent = "p { color: rgb(4, 4, 4) }";
    expect(color(window, t)).toBe("rgb(3, 3, 3)");
    expect(color(window, inner)).toBe("rgb(4, 4, 4)");

    // A style inside an inserted subtree, then moved into the shadow tree before the
    // other one, which now wins.
    const wrapper = document.createElement("section");
    wrapper.innerHTML = "<style>p { color: rgb(5, 5, 5) }</style>";
    light.append(wrapper);
    expect(color(window, t)).toBe("rgb(5, 5, 5)");
    root.prepend(wrapper.firstChild!);
    expect(color(window, t)).toBe("rgb(3, 3, 3)");
    expect(color(window, inner)).toBe("rgb(4, 4, 4)");
    root.append(root.querySelector("style")!);
    expect(color(window, inner)).toBe("rgb(5, 5, 5)");

    // An owner's attribute; a host leaving and coming back.
    document.getElementById("s")!.setAttribute("media", "print");
    expect(color(window, t)).toBe("rgb(0, 0, 0)");
    host.remove();
    root.querySelectorAll("style")[1].remove();
    light.append(host);
    expect(color(window, inner)).toBe("rgb(4, 4, 4)");
    window.close();
  });

  it("follows a meta color scheme changed after a style read", () => {
    const window = new Window({
      html: `<meta name=color-scheme content=light><style>p { color: CanvasText }</style><p id=t>x</p>`
    });
    const t = window.document.getElementById("t")!;
    expect(color(window, t)).toBe("rgb(0, 0, 0)");
    t.className = "a";
    window.document.querySelector("meta")!.setAttribute("content", "dark");
    const dark = new Window({
      html: `<meta name=color-scheme content=dark><style>p { color: CanvasText }</style><p id=t>x</p>`
    });
    expect(color(window, t)).toBe(color(dark, dark.document.getElementById("t")!));
    expect(color(window, t)).not.toBe("rgb(0, 0, 0)");
    dark.close();
    window.close();
  });

  it("doesn't restyle shadow trees or assign slots after an unrelated change", () => {
    const window = new Window({ html: `<p id=t>x</p><div id=light></div><div id=hosts></div>` });
    const document = window.document;
    for (let index = 0; index < 20; index++) {
      const host = document.createElement("x-card");
      host.attachShadow({ mode: "open" }).innerHTML =
        "<style>:host { display: block }</style><div><slot></slot></div>";
      host.append(document.createElement("i"));
      document.getElementById("hosts")!.append(host);
    }
    const t = document.getElementById("t")!;
    const light = document.getElementById("light")!;
    color(window, t);
    const before = stats(window);
    for (let index = 0; index < 4; index++) {
      t.className = index & 1 ? "a" : "b";
      color(window, t);
      light.append(document.createElement("b"));
      color(window, t);
    }
    const after = stats(window);
    // [flushes, sync ms, traversal ms, restyles, slot assignments]
    expect(after[0] - before[0]).toBe(8);
    expect(after[3]).toBe(before[3]);
    expect(after[4]).toBe(before[4]);
    window.close();
  });
});

describe("sheetless computed-style fast paths and invalidations", () => {
  it("matches Stylo for content-visibility, inline display, z-index, scrollbar-gutter, body margins, and clean box padding/borders", () => {
    const window = new Window({
      html: `<div id=box><span id=inline>hi</span><button id=btn>b</button></div>`
    });
    const { document } = window;
    const body = document.body;
    const box = document.getElementById("box") as HTMLElement;
    const span = document.getElementById("inline") as HTMLElement;
    const btn = document.getElementById("btn") as HTMLElement;

    expect(window.getComputedStyle(box).getPropertyValue("content-visibility")).toBe("visible");
    expect(window.getComputedStyle(span).display).toBe("inline");
    expect(window.getComputedStyle(box).zIndex).toBe("auto");
    expect(window.getComputedStyle(box).getPropertyValue("scrollbar-gutter")).toBe("auto");
    expect(window.getComputedStyle(body).getPropertyValue("margin-left")).toBe("8px");
    expect(window.getComputedStyle(body).getPropertyValue("margin-right")).toBe("8px");
    expect(window.getComputedStyle(box).getPropertyValue("padding-left")).toBe("0px");
    expect(window.getComputedStyle(box).getPropertyValue("border-top-width")).toBe("0px");
    // Controls keep non-zero UA padding/border.
    expect(window.getComputedStyle(btn).getPropertyValue("padding-left")).not.toBe("0px");

    // Inline overrides & HTML hints invalidate the fast paths.
    box.setAttribute("hidden", "until-found");
    expect(window.getComputedStyle(box).getPropertyValue("content-visibility")).toBe("hidden");
    box.removeAttribute("hidden");

    span.style.setProperty("float", "left");
    expect(window.getComputedStyle(span).display).toBe("block");
    span.style.removeProperty("float");
    expect(window.getComputedStyle(span).display).toBe("inline");

    body.setAttribute("marginwidth", "20");
    expect(window.getComputedStyle(body).getPropertyValue("margin-left")).toBe("20px");
    expect(window.getComputedStyle(body).getPropertyValue("margin-right")).toBe("20px");
    body.removeAttribute("marginwidth");

    // Author sheets with matching rules override each fast path.
    const style = document.createElement("style");
    style.textContent =
      "body { margin-left: 12px } #box { z-index: 3; padding-left: 4px; border: 2px solid black } #inline { float: right }";
    document.head.appendChild(style);
    expect(window.getComputedStyle(body).getPropertyValue("margin-left")).toBe("12px");
    expect(window.getComputedStyle(box).zIndex).toBe("3");
    expect(window.getComputedStyle(box).getPropertyValue("padding-left")).toBe("4px");
    expect(window.getComputedStyle(box).getPropertyValue("border-top-width")).toBe("2px");
    expect(window.getComputedStyle(span).display).toBe("block");
    window.close();
  });

  it("invalidates sheetless scrollbar-gutter bypass after CSSOM rule edits", () => {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML = "<style>div { color: red }</style>";
    const el = document.createElement("div");
    document.body.append(el);
    expect(window.getComputedStyle(el).getPropertyValue("scrollbar-gutter")).toBe("auto");
    const rule = document.styleSheets[0]!.cssRules[0] as CSSStyleRule;
    rule.style.setProperty("scrollbar-gutter", "stable");
    expect(window.getComputedStyle(el).getPropertyValue("scrollbar-gutter")).toBe("stable");
    window.close();
  });
});
