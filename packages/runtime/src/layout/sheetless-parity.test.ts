import { describe, expect, it } from "vite-plus/test";
import {
  CSSStyleRule,
  type Element,
  type HTMLElement,
  type HTMLStyleElement,
  Window
} from "../index.js";
import {
  sheetlessCheckVisibility,
  sheetlessComputedValue,
  sheetlessIsRendered
} from "./rendering.js";

const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";
const MATH_NS = "http://www.w3.org/1998/Math/MathML";

// Non-matching rule touching every sheet capability family (`SHEET_CAP_*`), forcing all
// sheetless fast paths off so Stylo (and Taffy when `layout: true`) answers directly without
// altering the cascade of any element in the document.
const STYLO_FORCE_CSS = `.nd-never-matches-differential-oracle {
  all: initial;
  display: none;
  visibility: hidden;
  content-visibility: hidden;
  opacity: 0;
  overflow: hidden;
  pointer-events: none;
  direction: rtl;
  position: fixed;
  transform: translateX(1px);
  translate: 1px;
  scale: 2;
  rotate: 45deg;
  perspective: 100px;
  filter: blur(1px);
  backdrop-filter: blur(1px);
  contain: layout;
  will-change: transform;
  z-index: 1;
  scrollbar-gutter: stable;
  margin: 1px;
  padding: 1px;
  border: 1px solid red;
  float: left;
  width: 10px;
  height: 10px;
  animation: nd-never 1s;
  transition: opacity 1s;
}`;

// Every property currently bypassed by `sheetlessComputedValue` plus sizing properties that
// future bypasses may target.
const BYPASSED_PROPERTIES = [
  "display",
  "visibility",
  "content-visibility",
  "opacity",
  "overflow",
  "overflow-x",
  "overflow-y",
  "pointer-events",
  "direction",
  "position",
  "transform",
  "translate",
  "scale",
  "rotate",
  "perspective",
  "filter",
  "backdrop-filter",
  "contain",
  "will-change",
  "z-index",
  "scrollbar-gutter",
  "margin-left",
  "margin-right",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "padding-block-start",
  "padding-block-end",
  "padding-inline-start",
  "padding-inline-end",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "animation-name",
  "animation-duration",
  "animation-delay",
  "transition-duration",
  "transition-delay",
  "width",
  "height"
] as const;

// Exhaustive HTML tag list covering HTML5 + legacy elements + every tag styled in ua.css +
// a custom element.
const HTML_TAGS = [
  "a",
  "abbr",
  "acronym",
  "address",
  "area",
  "article",
  "aside",
  "audio",
  "b",
  "base",
  "basefont",
  "bdi",
  "bdo",
  "big",
  "blockquote",
  "br",
  "button",
  "canvas",
  "caption",
  "center",
  "cite",
  "code",
  "col",
  "colgroup",
  "data",
  "datalist",
  "dd",
  "del",
  "details",
  "dfn",
  "dialog",
  "dir",
  "div",
  "dl",
  "dt",
  "em",
  "embed",
  "fieldset",
  "figcaption",
  "figure",
  "font",
  "footer",
  "form",
  "frame",
  "frameset",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "header",
  "hgroup",
  "hr",
  "i",
  "iframe",
  "img",
  "input",
  "ins",
  "kbd",
  "label",
  "legend",
  "li",
  "link",
  "listing",
  "main",
  "map",
  "mark",
  "marquee",
  "menu",
  "meta",
  "meter",
  "nav",
  "nobr",
  "noembed",
  "noframes",
  "noscript",
  "object",
  "ol",
  "optgroup",
  "option",
  "output",
  "p",
  "param",
  "picture",
  "plaintext",
  "pre",
  "progress",
  "q",
  "rp",
  "rt",
  "rtc",
  "ruby",
  "s",
  "samp",
  "script",
  "search",
  "section",
  "select",
  "slot",
  "small",
  "source",
  "span",
  "strike",
  "strong",
  "style",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "template",
  "textarea",
  "tfoot",
  "th",
  "thead",
  "time",
  "title",
  "tr",
  "track",
  "tt",
  "u",
  "ul",
  "var",
  "video",
  "wbr",
  "x-custom",
  "xmp"
] as const;

const SVG_TAGS = [
  "svg",
  "g",
  "rect",
  "circle",
  "path",
  "text",
  "foreignObject",
  "symbol",
  "image",
  "marker",
  "pattern"
] as const;

const MATH_TAGS = ["math", "mi", "mo", "mrow"] as const;

const CHECK_VISIBILITY_OPTIONS: ReadonlyArray<Record<string, boolean>> = [
  {},
  { checkOpacity: true },
  { checkVisibilityCSS: true },
  { contentVisibilityAuto: true },
  { checkOpacity: true, checkVisibilityCSS: true },
  { checkOpacity: true, contentVisibilityAuto: true },
  { checkVisibilityCSS: true, contentVisibilityAuto: true },
  { checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true }
];

function forceStylo(window: Window): void {
  const style = window.document.createElement("style");
  style.textContent = STYLO_FORCE_CSS;
  window.document.head.appendChild(style);
}

function readAllBypassed(window: Window, element: Element): Record<string, string> {
  const computed = window.getComputedStyle(element);
  const values: Record<string, string> = {};
  for (const property of BYPASSED_PROPERTIES) {
    values[property] = computed.getPropertyValue(property);
  }
  return values;
}

function assertParity(window: Window, cases: Array<{ label: string; element: Element }>): void {
  expect(cases.some(({ element }) => sheetlessComputedValue(element, "display") !== null)).toBe(
    true
  );
  const fastResults = cases.map(({ label, element }) => ({
    label,
    element,
    values: readAllBypassed(window, element)
  }));
  forceStylo(window);
  const mismatches: string[] = [];
  for (const { label, element, values: fast } of fastResults) {
    const oracle = readAllBypassed(window, element);
    for (const property of BYPASSED_PROPERTIES) {
      if (sheetlessComputedValue(element, property) !== null) {
        mismatches.push(`${label} [${property}]: oracle still uses the fast path`);
      } else if (fast[property] !== oracle[property]) {
        mismatches.push(
          `${label} [${property}]: fast=${JSON.stringify(fast[property])} oracle=${JSON.stringify(oracle[property])}`
        );
      }
    }
  }
  expect(mismatches).toEqual([]);
}

function buildTagAndContextCases(window: Window): Array<{ label: string; element: Element }> {
  const { document } = window;
  const cases: Array<{ label: string; element: Element }> = [
    { label: "<html>", element: document.documentElement },
    { label: "<body>", element: document.body }
  ];

  // Plain HTML elements directly under <body>.
  for (const tag of HTML_TAGS) {
    const element = document.createElement(tag);
    document.body.appendChild(element);
    cases.push({ label: `<${tag}>`, element });
  }

  // SVG elements (both top-level <svg> under <body> and children inside <svg>).
  const svgRoot = document.createElementNS(SVG_NS, "svg");
  document.body.appendChild(svgRoot);
  cases.push({ label: "svg:<svg>", element: svgRoot });
  for (const tag of SVG_TAGS) {
    if (tag === "svg") {
      continue;
    }
    const element = document.createElementNS(SVG_NS, tag);
    svgRoot.appendChild(element);
    cases.push({ label: `svg:<${tag}>`, element });
  }

  // MathML elements.
  const mathRoot = document.createElementNS(MATH_NS, "math");
  document.body.appendChild(mathRoot);
  cases.push({ label: "math:<math>", element: mathRoot });
  for (const tag of MATH_TAGS) {
    if (tag === "math") {
      continue;
    }
    const element = document.createElementNS(MATH_NS, tag);
    mathRoot.appendChild(element);
    cases.push({ label: `math:<${tag}>`, element });
  }

  // Non-HTML namespace elements sharing HTML tag names (`body`, `div`, `span`).
  const xmlBody = document.createElementNS("http://example.com/ns", "body");
  const xmlDiv = document.createElementNS("http://example.com/ns", "div");
  const svgBody = document.createElementNS(SVG_NS, "body");
  document.body.append(xmlBody, xmlDiv, svgBody);
  cases.push(
    { label: "xml:<body>", element: xmlBody },
    { label: "xml:<div>", element: xmlDiv },
    { label: "svg:<body>", element: svgBody }
  );

  // Contextual UA selector structures.
  const closedDetails = document.createElement("details");
  const closedFirstSummary = document.createElement("summary");
  const closedSecondSummary = document.createElement("summary");
  const closedDetailsChild = document.createElement("div");
  closedDetails.append(closedFirstSummary, closedSecondSummary, closedDetailsChild);
  document.body.appendChild(closedDetails);
  cases.push(
    { label: "details(closed) > summary:first", element: closedFirstSummary },
    { label: "details(closed) > summary:second", element: closedSecondSummary },
    { label: "details(closed) > div", element: closedDetailsChild }
  );

  const openDetails = document.createElement("details");
  openDetails.setAttribute("open", "");
  const openSummary = document.createElement("summary");
  const openDetailsChild = document.createElement("div");
  openDetails.append(openSummary, openDetailsChild);
  document.body.appendChild(openDetails);
  cases.push(
    { label: "details(open) > summary", element: openSummary },
    { label: "details(open) > div", element: openDetailsChild }
  );

  // Inline children inside flex/grid/block containers (blockification check).
  for (const parentDisplay of ["block", "flex", "grid", "inline-flex"]) {
    const parent = document.createElement("div");
    if (parentDisplay !== "block") {
      parent.setAttribute("style", `display: ${parentDisplay}`);
    }
    const span = document.createElement("span");
    const div = document.createElement("div");
    parent.append(span, div);
    document.body.appendChild(parent);
    cases.push(
      { label: `div(${parentDisplay}) > span`, element: span },
      { label: `div(${parentDisplay}) > div`, element: div }
    );
    for (const tag of ["li", "button", "input", "select", "textarea"]) {
      const child = parent.appendChild(document.createElement(tag));
      cases.push({ label: `div(${parentDisplay}) > ${tag}`, element: child });
    }
  }

  // List items under their usual and unusual parents, and the hidden input's spellings.
  for (const parentTag of ["ul", "ol", "menu", "ruby", "span", "li"]) {
    const parent = document.body.appendChild(document.createElement(parentTag));
    const li = parent.appendChild(document.createElement("li"));
    const button = parent.appendChild(document.createElement("button"));
    cases.push(
      { label: `${parentTag} > li`, element: li },
      { label: `${parentTag} > button`, element: button }
    );
  }
  for (const type of ["hidden", "HIDDEN", "Hidden", "hidden ", "hiddenx", "text", "checkbox", ""]) {
    const input = document.body.appendChild(document.createElement("input"));
    input.setAttribute("type", type);
    cases.push({ label: `input[type=${JSON.stringify(type)}]`, element: input });
  }
  const upperLi = document.body.appendChild(document.createElementNS(HTML_NS, "LI"));
  cases.push({ label: "html:<LI>", element: upperLi });

  // Table with cellpadding / border / rules affecting cells.
  const table = document.createElement("table");
  table.setAttribute("cellpadding", "6");
  table.setAttribute("border", "2");
  table.setAttribute("rules", "all");
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  const th = document.createElement("th");
  tr.append(td, th);
  table.appendChild(tr);
  document.body.appendChild(table);
  cases.push(
    { label: "table[cellpadding,border,rules]", element: table },
    { label: "table > tr > td", element: td },
    { label: "table > tr > th", element: th }
  );

  // Table parts under parents that may blockify them, and controls in table cells, captions,
  // labels and other inline parents.
  const tableParts = ["table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr"];
  for (const parentDisplay of ["block", "flex", "grid", "inline-flex", "contents"]) {
    const parent = document.body.appendChild(document.createElement("div"));
    if (parentDisplay !== "block") {
      parent.setAttribute("style", `display: ${parentDisplay}`);
    }
    for (const tag of [...tableParts, "td", "th"]) {
      const child = parent.appendChild(document.createElement(tag));
      cases.push({ label: `div(${parentDisplay}) > ${tag}`, element: child });
    }
  }
  const cellTable = document.body.appendChild(document.createElement("table"));
  cellTable.setAttribute("align", "left");
  const caption = cellTable.appendChild(document.createElement("caption"));
  const cellBody = cellTable.appendChild(document.createElement("tbody"));
  const cellRow = cellBody.appendChild(document.createElement("tr"));
  const cell = cellRow.appendChild(document.createElement("td"));
  const alignedCell = cellRow.appendChild(document.createElement("td"));
  alignedCell.setAttribute("align", "right");
  const hiddenRow = cellBody.appendChild(document.createElement("tr"));
  hiddenRow.setAttribute("hidden", "");
  const hiddenRowCell = hiddenRow.appendChild(document.createElement("td"));
  cases.push(
    { label: "table[align=left]", element: cellTable },
    { label: "table > caption", element: caption },
    { label: "table > tbody", element: cellBody },
    { label: "tbody > tr", element: cellRow },
    { label: "tr > td", element: cell },
    { label: "tr > td[align=right]", element: alignedCell },
    { label: "tr[hidden] > td", element: hiddenRowCell }
  );
  for (const tag of tableParts) {
    const child = cellRow.appendChild(document.createElement(tag));
    cases.push({ label: `tr > ${tag}`, element: child });
  }
  const flexSlotParent = document.body.appendChild(document.createElement("div"));
  flexSlotParent.setAttribute("style", "display: flex");
  const inlineParents: Array<[string, Element]> = [
    ["td", cell],
    ["caption", caption],
    ["label", document.body.appendChild(document.createElement("label"))],
    ["span", document.body.appendChild(document.createElement("span"))],
    ["a", document.body.appendChild(document.createElement("a"))],
    ["div(flex) > slot", flexSlotParent.appendChild(document.createElement("slot"))],
    ["tr", cellRow]
  ];
  for (const [label, parent] of inlineParents) {
    for (const tag of ["button", "input", "select", "textarea", "span", "a", "div"]) {
      const child = parent.appendChild(document.createElement(tag));
      cases.push({ label: `${label} > ${tag}`, element: child });
    }
  }
  for (const [type, align] of [
    ["image", "left"],
    ["image", "right"],
    ["IMAGE", "LEFT"],
    ["image", "middle"],
    ["text", "left"]
  ]) {
    const input = document.body.appendChild(document.createElement("input"));
    input.setAttribute("type", type!);
    input.setAttribute("align", align!);
    cases.push({ label: `input[type=${type}][align=${align}]`, element: input });
  }

  // Select + option (single vs multiple).
  const singleSelect = document.createElement("select");
  const singleOption = document.createElement("option");
  singleSelect.appendChild(singleOption);
  const multiSelect = document.createElement("select");
  multiSelect.setAttribute("multiple", "");
  const multiOption = document.createElement("option");
  multiSelect.appendChild(multiOption);
  document.body.append(singleSelect, multiSelect);
  cases.push(
    { label: "select", element: singleSelect },
    { label: "select > option", element: singleOption },
    { label: "select[multiple]", element: multiSelect },
    { label: "select[multiple] > option", element: multiOption }
  );

  return cases;
}

describe("sheetless fast-path Stylo parity", () => {
  it.each([false, true])(
    "computes atomic inline display across writing axes (layout: %s)",
    (layout) => {
      const window = new Window({ layout });
      try {
        const { document } = window;
        const parent = document.body.appendChild(document.createElement("div"));
        const span = parent.appendChild(document.createElement("span"));
        const style = document.head.appendChild(
          document.createElement("style")
        ) as HTMLStyleElement;
        const saved = window.getComputedStyle(span);
        const check = (expected: string) => {
          expect(saved.display).toBe(expected);
          expect(window.getComputedStyle(span).display).toBe(expected);
        };
        check("inline");
        style.sheet!.insertRule("span { writing-mode: vertical-rl }");
        check("inline-block");
        style.sheet!.insertRule(".never { display: none }");
        check("inline-block");
        style.textContent = "span { writing-mode: vertical-rl }";
        check("inline-block");
        parent.style.setProperty("writing-mode", "vertical-lr");
        check("inline-block");
        parent.style.setProperty("writing-mode", "vertical-rl");
        check("inline");
        style.textContent = "span { writing-mode: horizontal-tb }";
        check("inline-block");
        style.textContent = "";
        check("inline");
      } finally {
        window.close();
      }
    }
  );

  it.each([false, true])(
    "matches Stylo across HTML, SVG, MathML, custom elements and UA contexts (layout: %s)",
    (layout) => {
      const window = new Window({ width: 800, height: 600, layout });
      try {
        assertParity(window, buildTagAndContextCases(window));
      } finally {
        window.close();
      }
    }
  );

  it("matches Stylo for presentational hints, UA attributes, SVG presentation attrs, and @media print", () => {
    const window = new Window({ width: 800, height: 600 });
    try {
      const { document } = window;
      const cases: Array<{ label: string; element: Element }> = [];

      const add = (
        label: string,
        tag: string,
        attrs: Record<string, string>,
        ns?: string,
        parent: Element = document.body
      ): Element => {
        const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) {
          el.setAttribute(k, v);
        }
        parent.appendChild(el);
        cases.push({ label, element: el });
        return el;
      };

      // Hidden & popover states.
      add("div[hidden]", "div", { hidden: "" });
      add("div[hidden=until-found]", "div", { hidden: "until-found" });
      add("div[hidden=UNTIL-FOUND]", "div", { hidden: "UNTIL-FOUND" });
      add("div[popover]", "div", { popover: "" });
      const openPopover = add("div[popover]:open", "div", { popover: "manual" }) as HTMLElement;
      openPopover.showPopover();

      // Direction inheritance & overrides.
      const rtlParent = add("div[dir=rtl]", "div", { dir: "rtl" });
      add("div[dir=rtl] > span", "span", {}, undefined, rtlParent);
      const ltrReset = add(
        "div[dir=rtl] > div[dir=ltr]",
        "div",
        { dir: "ltr" },
        undefined,
        rtlParent
      );
      add("div[dir=rtl] > div[dir=ltr] > span", "span", {}, undefined, ltrReset);
      add("div[dir=auto]", "div", { dir: "auto" });
      add("bdi", "bdi", {});
      add("bdo[dir=rtl]", "bdo", { dir: "rtl" });

      // Controls, media, dialog, marquee.
      for (const type of [
        "text",
        "hidden",
        "button",
        "submit",
        "checkbox",
        "radio",
        "range",
        "color",
        "file",
        "image"
      ]) {
        add(`input[type=${type}]`, "input", { type });
      }
      add("audio", "audio", {});
      add("audio[controls]", "audio", { controls: "" });
      add("dialog", "dialog", {});
      add("dialog[open]", "dialog", { open: "" });
      add("marquee[direction=up]", "marquee", { direction: "up" });

      // Legacy presentational hint attributes.
      add("img[border,hspace,vspace,align,w,h]", "img", {
        border: "3",
        hspace: "5",
        vspace: "7",
        align: "left",
        width: "40",
        height: "20"
      });
      add("iframe[frameborder=0]", "iframe", { frameborder: "0" });
      add("hr[size=1]", "hr", { size: "1" });
      add("hr[size=5,align=left]", "hr", { size: "5", align: "left" });

      // SVG presentation attributes.
      const svg = add("svg[w,h]", "svg", { width: "120", height: "80" }, SVG_NS);
      add(
        "svg rect[presentation attrs]",
        "rect",
        {
          display: "none",
          visibility: "hidden",
          opacity: "0.5",
          overflow: "hidden",
          "pointer-events": "none",
          direction: "rtl",
          filter: "blur(2px)"
        },
        SVG_NS,
        svg
      );

      // Plain baseline div so the fast path is verified active before forcing Stylo.
      add("baseline div", "div", {});

      assertParity(window, cases);
    } finally {
      window.close();
    }

    // Body legacy margin hint attributes (`marginwidth`, `leftmargin`).
    for (const attr of ["marginwidth", "leftmargin", "marginheight", "topmargin"]) {
      const bodyWindow = new Window({ width: 800, height: 600 });
      try {
        bodyWindow.document.body.setAttribute(attr, "14");
        assertParity(bodyWindow, [
          { label: `body[${attr}=14]`, element: bodyWindow.document.body }
        ]);
      } finally {
        bodyWindow.close();
      }
    }

    // `@media print` sets `pointer-events: none !important` on form controls and details.
    const printWindow = new Window({
      width: 800,
      height: 600,
      settings: { device: { mediaType: "print" } }
    });
    try {
      const printCases: Array<{ label: string; element: Element }> = [];
      for (const tag of ["div", "input", "textarea", "select", "button", "details"]) {
        const el = printWindow.document.createElement(tag);
        printWindow.document.body.appendChild(el);
        printCases.push({ label: `@media print <${tag}>`, element: el });
      }
      assertParity(printWindow, printCases);
    } finally {
      printWindow.close();
    }
  });

  it("matches Stylo for checkVisibility() and focus() across all option combinations and ancestor states", () => {
    const buildScenarios = (window: Window) => {
      const { document } = window;
      const targets: Array<{ label: string; element: HTMLElement }> = [];

      const addTarget = (label: string, setup: () => HTMLElement) => {
        const element = setup();
        element.tabIndex = 0;
        targets.push({ label, element });
      };

      const mk = (tag: string, style?: string, attrs?: Record<string, string>) => {
        const el = document.createElement(tag) as HTMLElement;
        if (style) {
          el.setAttribute("style", style);
        }
        if (attrs) {
          for (const [k, v] of Object.entries(attrs)) {
            el.setAttribute(k, v);
          }
        }
        return el;
      };

      addTarget("plain div", () => {
        const d = mk("div");
        document.body.appendChild(d);
        return d;
      });
      addTarget("plain span in div", () => {
        const p = mk("div");
        const s = mk("span");
        p.appendChild(s);
        document.body.appendChild(p);
        return s;
      });
      addTarget("display:none self", () => {
        const d = mk("div", "display: none");
        document.body.appendChild(d);
        return d;
      });
      addTarget("display:none ancestor", () => {
        const p = mk("div", "display: none");
        const c = mk("div");
        p.appendChild(c);
        document.body.appendChild(p);
        return c;
      });
      addTarget("display:contents self", () => {
        const d = mk("div", "display: contents");
        document.body.appendChild(d);
        return d;
      });
      addTarget("display:contents ancestor", () => {
        const p = mk("div", "display: contents");
        const c = mk("div");
        p.appendChild(c);
        document.body.appendChild(p);
        return c;
      });
      addTarget("visibility:hidden self", () => {
        const d = mk("div", "visibility: hidden");
        document.body.appendChild(d);
        return d;
      });
      addTarget("visibility:hidden ancestor", () => {
        const p = mk("div", "visibility: hidden");
        const c = mk("div");
        p.appendChild(c);
        document.body.appendChild(p);
        return c;
      });
      addTarget("visibility:collapse self", () => {
        const d = mk("div", "visibility: collapse");
        document.body.appendChild(d);
        return d;
      });
      addTarget("opacity:0 self", () => {
        const d = mk("div", "opacity: 0");
        document.body.appendChild(d);
        return d;
      });
      addTarget("opacity:0 ancestor", () => {
        const p = mk("div", "opacity: 0");
        const c = mk("div");
        p.appendChild(c);
        document.body.appendChild(p);
        return c;
      });
      addTarget("opacity:0.5 self", () => {
        const d = mk("div", "opacity: 0.5");
        document.body.appendChild(d);
        return d;
      });
      addTarget("content-visibility:hidden self", () => {
        const d = mk("div", "content-visibility: hidden");
        document.body.appendChild(d);
        return d;
      });
      addTarget("content-visibility:hidden ancestor", () => {
        const p = mk("div", "content-visibility: hidden");
        const c = mk("div");
        p.appendChild(c);
        document.body.appendChild(p);
        return c;
      });
      addTarget("content-visibility:auto ancestor", () => {
        const p = mk("div", "content-visibility: auto");
        const c = mk("div");
        p.appendChild(c);
        document.body.appendChild(p);
        return c;
      });
      addTarget("hidden attr", () => {
        const d = mk("div", undefined, { hidden: "" });
        document.body.appendChild(d);
        return d;
      });
      addTarget("hidden=until-found ancestor", () => {
        const p = mk("div", undefined, { hidden: "until-found" });
        const c = mk("div");
        p.appendChild(c);
        document.body.appendChild(p);
        return c;
      });
      addTarget("closed details child", () => {
        const details = mk("details");
        const summary = mk("summary");
        const child = mk("div");
        details.append(summary, child);
        document.body.appendChild(details);
        return child;
      });
      addTarget("closed details first summary", () => {
        const details = mk("details");
        const summary = mk("summary");
        details.appendChild(summary);
        document.body.appendChild(details);
        return summary;
      });
      addTarget("closed dialog", () => {
        const d = mk("dialog");
        document.body.appendChild(d);
        return d;
      });
      addTarget("open dialog", () => {
        const d = mk("dialog", undefined, { open: "" });
        document.body.appendChild(d);
        return d;
      });
      addTarget("closed popover", () => {
        const d = mk("div", undefined, { popover: "" });
        document.body.appendChild(d);
        return d;
      });
      addTarget("input[type=hidden]", () => {
        const i = mk("input", undefined, { type: "hidden" });
        document.body.appendChild(i);
        return i;
      });
      addTarget("detached div", () => mk("div"));

      return targets;
    };

    const window = new Window({ width: 800, height: 600 });
    try {
      const targets = buildScenarios(window);

      // Confirm fast path is active for the plain connected div before forcing Stylo.
      expect(sheetlessCheckVisibility(targets[0].element, true)).toBe(true);
      expect(sheetlessIsRendered(targets[0].element)).toBe(true);

      const fastSnapshots = targets.map(({ label, element }) => {
        const visibility = CHECK_VISIBILITY_OPTIONS.map((opts) => element.checkVisibility(opts));
        window.document.body.focus();
        element.focus();
        const focused = window.document.activeElement === element;
        return { label, element, visibility, focused };
      });

      forceStylo(window);
      expect(sheetlessCheckVisibility(targets[0].element, true)).toBeNull();
      expect(sheetlessIsRendered(targets[0].element)).toBeNull();

      const mismatches: string[] = [];
      for (const snap of fastSnapshots) {
        for (let i = 0; i < CHECK_VISIBILITY_OPTIONS.length; i++) {
          const oracleVis = snap.element.checkVisibility(CHECK_VISIBILITY_OPTIONS[i]);
          if (snap.visibility[i] !== oracleVis) {
            mismatches.push(
              `${snap.label} checkVisibility(${JSON.stringify(CHECK_VISIBILITY_OPTIONS[i])}): fast=${snap.visibility[i]} oracle=${oracleVis}`
            );
          }
        }
        window.document.body.focus();
        snap.element.focus();
        const oracleFocused = window.document.activeElement === snap.element;
        if (snap.focused !== oracleFocused) {
          mismatches.push(`${snap.label} focus(): fast=${snap.focused} oracle=${oracleFocused}`);
        }
      }
      expect(mismatches).toEqual([]);
    } finally {
      window.close();
    }
  });

  it("matches Stylo across inline style edge cases, deferred CSSOM writes, and carried properties", () => {
    const window = new Window({ width: 800, height: 600 });
    try {
      const { document } = window;
      const cases: Array<{ label: string; element: Element }> = [];
      const addInline = (label: string, css: string) => {
        const div = document.createElement("div");
        div.setAttribute("style", css);
        document.body.appendChild(div);
        cases.push({ label, element: div });
        return div;
      };

      addInline("empty style", "");
      addInline("custom property shadowing", "--display: none; --opacity: 0; --position: fixed");
      addInline("inert transition-duration", "transition-duration: 0s; animation-name: none");
      addInline("inert transition/animation none", "transition: none; animation: none");
      addInline("active transition", "transition: opacity 0.2s");
      addInline("CSS escape in display", "\\64 isplay: none");
      addInline("all: initial", "all: initial");
      addInline("border-style solid", "border-style: solid");
      addInline("-webkit-transform", "-webkit-transform: translateX(4px)");
      addInline("-moz-transform", "-moz-transform: scale(2)");
      addInline("inline float on span", "float: left");
      addInline("url() with semicolon", "background-image: url(a;display:none)");
      addInline("unclosed brace", "color: red; { display: none }");

      // Deferred inline style writes via CSSOM (`el.style.setProperty` / `removeProperty`).
      const deferredDiv = document.createElement("div") as HTMLElement;
      document.body.appendChild(deferredDiv);
      deferredDiv.style.setProperty("border-style", "solid");
      deferredDiv.style.setProperty("content-visibility", "hidden");
      deferredDiv.style.setProperty("scrollbar-gutter", "stable");
      deferredDiv.style.setProperty("z-index", "42");
      deferredDiv.style.setProperty("position", "relative");
      cases.push({ label: "deferred CSSOM inline writes", element: deferredDiv });

      const removedDiv = document.createElement("div") as HTMLElement;
      removedDiv.setAttribute("style", "display: none; opacity: 0");
      document.body.appendChild(removedDiv);
      removedDiv.style.removeProperty("display");
      removedDiv.style.removeProperty("opacity");
      cases.push({ label: "deferred CSSOM inline removals", element: removedDiv });

      // Deferred blockification (`float` / `position`) on a pure-inline tag (`span`).
      const floatedSpan = document.createElement("span") as HTMLElement;
      const absSpan = document.createElement("span") as HTMLElement;
      const borderStyleDiv = document.createElement("div") as HTMLElement;
      document.body.append(floatedSpan, absSpan, borderStyleDiv);
      // Prime fast path first before mutating via deferred CSSOM writes.
      expect(window.getComputedStyle(floatedSpan).display).toBe("inline");
      expect(window.getComputedStyle(absSpan).display).toBe("inline");
      expect(window.getComputedStyle(borderStyleDiv).getPropertyValue("border-top-width")).toBe(
        "0px"
      );
      floatedSpan.style.setProperty("float", "left");
      absSpan.style.setProperty("position", "absolute");
      borderStyleDiv.style.setProperty("border-top-style", "solid");
      cases.push(
        { label: "deferred span.style.float=left", element: floatedSpan },
        { label: "deferred span.style.position=absolute", element: absSpan },
        { label: "deferred div.style.border-top-style=solid", element: borderStyleDiv }
      );

      // Plain baseline div so the fast path is verified active.
      const baseline = document.createElement("div");
      document.body.appendChild(baseline);
      cases.push({ label: "baseline div", element: baseline });

      assertParity(window, cases);
    } finally {
      window.close();
    }

    // Adopted stylesheets (`replaceSync`, `insertRule`, `rule.style.setProperty`) must
    // invalidate sheetless fast paths and match a Stylo-forced oracle.
    const adoptedWindow = new Window({ width: 800, height: 600 });
    try {
      const box = adoptedWindow.document.createElement("div");
      const span = adoptedWindow.document.createElement("span");
      box.appendChild(span);
      adoptedWindow.document.body.appendChild(box);
      expect(sheetlessComputedValue(box, "display")).toBe("block");
      expect(sheetlessComputedValue(span, "display")).toBe("inline");

      const sheet = new adoptedWindow.CSSStyleSheet();
      adoptedWindow.document.adoptedStyleSheets = [sheet];
      expect(adoptedWindow.getComputedStyle(box).display).toBe("block");

      sheet.replaceSync("span { float: left; }");
      const fastAfterReplace = adoptedWindow.getComputedStyle(span).display;
      expect(fastAfterReplace).toBe("block");

      sheet.insertRule("div { border-style: solid; }", 1);
      const fastAfterInsert = adoptedWindow
        .getComputedStyle(box)
        .getPropertyValue("border-top-width");
      expect(fastAfterInsert).toBe("3px");

      forceStylo(adoptedWindow);
      expect(adoptedWindow.getComputedStyle(span).display).toBe(fastAfterReplace);
      expect(adoptedWindow.getComputedStyle(box).getPropertyValue("border-top-width")).toBe(
        fastAfterInsert
      );
    } finally {
      adoptedWindow.close();
    }

    // Document without a browsing context (`createHTMLDocument`).
    const hostWindow = new Window({ width: 800, height: 600 });
    try {
      const dataDoc = hostWindow.document.implementation.createHTMLDocument("data");
      const div = dataDoc.createElement("div");
      const span = dataDoc.createElement("span");
      div.appendChild(span);
      dataDoc.body.appendChild(div);
      const fastValues = BYPASSED_PROPERTIES.map((p) => [
        p,
        hostWindow.getComputedStyle(div).getPropertyValue(p),
        hostWindow.getComputedStyle(span).getPropertyValue(p)
      ]);
      const style = dataDoc.createElement("style");
      style.textContent = STYLO_FORCE_CSS;
      dataDoc.head.appendChild(style);
      const oracleValues = BYPASSED_PROPERTIES.map((p) => [
        p,
        hostWindow.getComputedStyle(div).getPropertyValue(p),
        hostWindow.getComputedStyle(span).getPropertyValue(p)
      ]);
      expect(fastValues).toEqual(oracleValues);
    } finally {
      hostWindow.close();
    }

    // Every carried property in `carried.rs` mutated via CSSOM on an author rule must
    // invalidate sheet capabilities and match a freshly parsed Stylo oracle.
    const carriedMutations: ReadonlyArray<[string, string, string]> = [
      ["content-visibility", "hidden", "hidden"],
      ["scrollbar-gutter", "stable", "stable"],
      ["resize", "both", "both"],
      ["overflow-anchor", "none", "none"],
      ["field-sizing", "content", "content"],
      ["scroll-snap-type", "x mandatory", "x mandatory"],
      ["scroll-snap-align", "center", "center"],
      ["scroll-snap-stop", "always", "always"],
      ["scroll-margin-top", "12px", "12px"],
      ["scroll-padding-top", "16px", "16px"],
      ["contain-intrinsic-width", "100px", "100px"],
      ["stop-opacity", "0.5", "0.5"],
      ["-webkit-text-stroke-width", "2px", "2px"]
    ];

    for (const [property, value, expected] of carriedMutations) {
      const w = new Window({ width: 800, height: 600 });
      try {
        const style = w.document.createElement("style") as HTMLStyleElement;
        style.textContent = ".target { color: red; }";
        w.document.head.appendChild(style);
        const target = w.document.createElement("div");
        target.className = "target";
        w.document.body.appendChild(target);

        // Prime fast-path / sheet capabilities before mutating via CSSOM.
        const before = w.getComputedStyle(target).getPropertyValue(property);
        const rule = style.sheet!.cssRules[0] as CSSStyleRule;
        rule.style.setProperty(property, value);

        const afterFast = w.getComputedStyle(target).getPropertyValue(property);
        expect(afterFast, `${property}: before=${before}`).toBe(expected);

        forceStylo(w);
        const afterOracle = w.getComputedStyle(target).getPropertyValue(property);
        expect(afterFast, `${property} parity`).toBe(afterOracle);
      } finally {
        w.close();
      }
    }
  });
});
