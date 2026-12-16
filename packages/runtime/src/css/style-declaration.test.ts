import { expect, it, vi } from "vite-plus/test";
import { Attr, CSSStyleDeclaration, Element, HTMLElement, Window } from "../index.js";

it("serializes specified and computed backgrounds like Chromium 158", () => {
  const window = new Window();
  const element = window.document.body.appendChild(window.document.createElement("div"));
  const { style } = element;
  const background = () => window.getComputedStyle(element).background;
  const defaults = "repeat scroll 0% 0% / auto padding-box border-box";
  const transparent = "rgba(0, 0, 0, 0)";
  expect(background()).toBe(`${transparent} none ${defaults}`);
  style.background = "transparent";
  expect(style.background).toBe("transparent");
  expect(style.backgroundColor).toBe("transparent");
  expect(style.cssText).toBe("background: transparent;");
  expect(background()).toBe(`${transparent} none ${defaults}`);
  // The same longhands from another source update the attribute.
  style.background = "none";
  expect(element.getAttribute("style")).toBe("background: none;");
  style.background = "#0000 no-repeat";
  expect(style.background).toBe(`no-repeat ${transparent}`);
  style.cssText = "background: none, center / cover transparent !important";
  expect(style.cssText).toBe("background: none, center center / cover transparent !important;");
  expect(background()).toBe(
    `none ${defaults}, ${transparent} none repeat scroll 50% 50% / cover padding-box border-box`
  );
  style.background = "red url(#i) fixed center / cover no-repeat content-box";
  expect(style.background).toBe(
    'url("#i") center center / cover no-repeat fixed content-box content-box red'
  );
  expect(background()).toBe(
    'rgb(255, 0, 0) url("#i") no-repeat fixed 50% 50% / cover content-box content-box'
  );
  style.cssText = "background-repeat: no-repeat, repeat-x";
  expect(style.background).toBe("");
  expect(background()).toBe(
    `none no-repeat scroll 0% 0% / auto padding-box border-box, ${transparent} none repeat-x scroll 0% 0% / auto padding-box border-box`
  );
  window.close();
});

it("keeps the background components the source gave, as Chromium 158 does", () => {
  // [value, style.background, style.getPropertyValue("background-image"), style.getPropertyValue("background-repeat")], measured in
  // Playwright's Chromium 158.0.8127.88. Chromium 160 leaves out every component with its
  // initial value (`transparent` reads `none` there).
  const cases = [
    ["transparent", "transparent", "initial", "initial"],
    ["transparent none", "none transparent", "none", "initial"],
    ["red none", "none red", "none", "initial"],
    ["repeat transparent", "repeat transparent", "initial", "repeat"],
    ["0 0 transparent", "0px 0px transparent", "initial", "initial"],
    ["0 0 / auto", "0px 0px / auto", "initial", "initial"],
    ["none, transparent", "none, transparent", "none, initial", "initial, initial"],
    [
      "url(a.png), transparent",
      'url("a.png"), transparent',
      'url("a.png"), initial',
      "initial, initial"
    ],
    ["content-box", "content-box content-box", "initial", "initial"],
    ["padding-box border-box", "padding-box border-box", "initial", "initial"],
    ["scroll", "scroll", "initial", "initial"],
    ["left 10px top 5px", "left 10px top 5px", "initial", "initial"],
    ["rgba(0,0,0,0)", "rgba(0, 0, 0, 0)", "initial", "initial"],
    ["initial", "initial", "initial", "initial"],
    ["var(--x) transparent", "var(--x) transparent", "", ""],
    [
      "none repeat scroll 0% 0% / auto padding-box border-box transparent",
      "none 0% 0% / auto repeat scroll padding-box border-box transparent",
      "none",
      "repeat"
    ]
  ];
  const window = new Window();
  const element = window.document.body.appendChild(window.document.createElement("div"));
  const { style } = element;
  for (const [value, shorthand, image, repeat] of cases) {
    style.cssText = "";
    style.background = value;
    expect([
      value,
      style.background,
      style.getPropertyValue("background-image"),
      style.getPropertyValue("background-repeat")
    ]).toEqual([value, shorthand, image, repeat]);
    expect(style.cssText).toBe(`background: ${shorthand};`);
  }

  // Longhands set one by one are all explicit.
  style.cssText =
    "background-image: none; background-position: 0% 0%; background-size: auto; background-repeat: repeat; background-attachment: scroll; background-origin: padding-box; background-clip: border-box; background-color: transparent";
  expect(style.background).toBe(
    "none 0% 0% / auto repeat scroll padding-box border-box transparent"
  );
  // A longhand set after the shorthand is explicit in every layer.
  style.background = "transparent";
  style.backgroundColor = "red";
  expect(style.background).toBe("red");
  // background-position can't write an implicit layer.
  style.background = "url(a.png), url(b.png)";
  expect(style.getPropertyValue("background-position")).toBe("");
  expect(style.getPropertyValue("background-position-x")).toBe("initial, initial");
  style.removeProperty("background-color");
  expect(style.cssText).toBe(
    'background-image: url("a.png"), url("b.png"); background-position-x: initial, initial; background-position-y: initial, initial; background-size: initial, initial; background-repeat: initial, initial; background-attachment: initial, initial; background-origin: initial, initial; background-clip: initial, initial;'
  );
  // Longhand lists set one by one give one layer per item.
  style.cssText =
    "background-image: none, none; background-position: 0% 0%, 0% 0%; background-size: auto, auto; background-repeat: repeat, repeat; background-attachment: scroll, scroll; background-origin: padding-box, padding-box; background-clip: border-box, border-box; background-color: transparent";
  expect(style.background).toBe(
    "none 0% 0% / auto repeat scroll padding-box border-box, none 0% 0% / auto repeat scroll padding-box border-box transparent"
  );
  style.cssText =
    "background-color: transparent; background-image: none, none; background-position: 0% 0%, 0% 0%; background-size: auto, auto; background-repeat: repeat, repeat; background-attachment: scroll, scroll; background-origin: padding-box, padding-box; background-clip: border-box, border-box";
  expect(style.background).toBe(
    "none 0% 0% / auto repeat scroll padding-box border-box, none 0% 0% / auto repeat scroll padding-box border-box transparent"
  );
  // A normal declaration after an important one doesn't change what the block holds.
  style.cssText = "background: red !important; background: url(a), url(b)";
  expect(style.backgroundColor).toBe("red");
  expect(style.cssText).toBe("background: red !important;");
  // Other longhands keep their Chromium forms.
  style.cssText = "background: red; stroke-width: 2";
  expect(style.getPropertyValue("stroke-width")).toBe("2");
  window.close();
});

it("keeps pending background substitutions intact until var() resolves", () => {
  const window = new Window();
  const element = window.document.body.appendChild(window.document.createElement("div"));
  const { style } = element;
  style.cssText = "--bg: red; background: var(--bg) transparent !important";
  expect(style.background).toBe("var(--bg) transparent");
  expect(style.cssText).toBe("--bg: red; background: var(--bg) transparent !important;");
  // Two colors after substitution invalidate the entire declaration.
  expect(window.getComputedStyle(element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  style.setProperty("--bg", "no-repeat");
  expect(window.getComputedStyle(element).getPropertyValue("background-repeat")).toBe("no-repeat");
  window.close();
});

it("supports inline style and getComputedStyle basics", () => {
  const window = new Window();
  const element = window.document.createElement("button");
  const child = window.document.createElement("span");

  expect(window.Node.ELEMENT_NODE).toBe(1);
  expect(element.ELEMENT_NODE).toBe(1);
  expect(element.TEXT_NODE).toBe(3);

  element.style.display = "none";
  element.style.flexDirection = "column";
  element.style.backgroundColor = "red";
  element.style.left = "12px";
  element.style.width = "140px";
  element.style.inlineSize = "100%";
  element.style.outlineColor = "none";
  element.style.outlineStyle = "none";
  element.style.outlineWidth = "initial";
  element.style.outline = "none";
  element.style.animation = "none";
  element.style.minWidth = "max-content";
  element.style.border = "0";
  element.style.wordWrap = "normal";
  element.style.clipPath = "inset(50%)";
  element.style.caretColor = "transparent";
  element.style.transitionDuration = "0s";
  element.style.animationDuration = "0s";
  element.style.animationName = "none";
  (element.style as unknown as { blockSize: number }).blockSize = 300;
  (element.style as unknown as { top: number }).top = 0;

  // Chromium: the animation longhands set later fold into the shorthand, which
  // lists every component; word-wrap is an alias of overflow-wrap; a unitless
  // block-size is invalid.
  const expectedStyle =
    "display: none; flex-direction: column; background-color: red; left: 12px; width: 140px; inline-size: 100%; outline: none; animation: 0s ease 0s 1 normal none running none; min-width: max-content; border: 0px; overflow-wrap: normal; clip-path: inset(50%); caret-color: transparent; transition-duration: 0s; top: 0px;";
  expect(element.getAttribute("style")).toBe(expectedStyle);
  // As in Chromium, the outline shorthand serializes in place.
  expect(element.style.item(element.style.length - 1)).toBe("top");
  expect(element.style.outlineStyle).toBe("none");
  // Chromium: property names are CSS names, so a camelCase one reads nothing.
  expect(element.style.getPropertyValue("backgroundColor")).toBe("");
  expect(element.style.getPropertyValue("background-color")).toBe("red");
  expect(element.style.getPropertyValue("outline-color")).toBe("initial");
  const styleAttribute = element.getAttributeNode("style");
  expect(styleAttribute).toBeInstanceOf(Attr);
  expect(styleAttribute?.localName).toBe("style");
  expect(styleAttribute?.name).toBe("style");
  expect(styleAttribute?.value).toBe(expectedStyle);
  // As in Chromium, only connected elements have a computed style.
  expect(window.getComputedStyle(element).display).toBe("");
  window.document.body.append(element);
  expect(window.getComputedStyle(element).display).toBe("none");
  const connected = (name: string) =>
    window.document.body.appendChild(window.document.createElement(name));
  expect(window.getComputedStyle(connected("div")).display).toBe("block");
  expect(window.getComputedStyle(connected("input")).display).toBe("inline-block");

  element.style.removeProperty("display");
  expect(element.style.display).toBe("");
  element.style.visibility = "hidden";
  element.style.opacity = "0";
  element.style.content = '"*"';
  element.appendChild(child);
  expect(window.getComputedStyle(child).visibility).toBe("hidden");
  expect(window.getComputedStyle(element).opacity).toBe("0");
  expect(window.getComputedStyle(element).content).toBe('"*"');
  // content is not inherited, and no rule styles the ::before.
  expect(window.getComputedStyle(element, "::before").content).toBe("none");

  element.hidden = true;
  expect(element.hasAttribute("hidden")).toBe(true);
  expect(window.getComputedStyle(element).display).toBe("none");
});

it("reads an inline style's values again after each change, past eight properties", () => {
  // The values read since the last change are cached in a flat table, a Map past eight.
  const window = new Window();
  const element = window.document.createElement("div");
  const style = element.style;
  const names = [
    "color",
    "width",
    "height",
    "margin-top",
    "padding-left",
    "opacity",
    "z-index",
    "top",
    "left",
    "right"
  ];
  expect(names.map((name) => style.getPropertyValue(name))).toEqual(names.map(() => ""));
  style.cssText =
    "color: red; width: 1px; height: 2px; margin-top: 3px; padding-left: 4px; opacity: 0.5; z-index: 2; top: 5px; left: 6px; right: 7px";
  const values = ["red", "1px", "2px", "3px", "4px", "0.5", "2", "5px", "6px", "7px"];
  expect(names.map((name) => style.getPropertyValue(name))).toEqual(values);
  expect(style.cssText).toContain("right: 7px;");
  style.setProperty("right", "8px");
  element.setAttribute("style", "color: blue");
  expect([style.color, style.width, style.cssText]).toEqual(["blue", "", "color: blue;"]);
});

it("serializes zero lengths, numbers, and ratios in canonical form", () => {
  const window = new Window();
  const element = window.document.createElement("div");

  const style = element.style;
  (style as unknown as { flexBasis: number }).flexBasis = 0;
  style.setProperty("flex-grow", "30.0");
  style.setProperty("flex-shrink", "01");
  style.setProperty("line-height", "1.50");
  style.setProperty("margin-top", "0");
  style.setProperty("padding-left", "-0");
  style.setProperty("border-top-width", "0");
  (style as unknown as { aspectRatio: number }).aspectRatio = 2;

  expect(element.getAttribute("style")).toBe(
    // Chromium folds the three flex longhands into the shorthand.
    "flex: 30 1 0px; line-height: 1.5; margin-top: 0px; padding-left: 0px; border-top-width: 0px; aspect-ratio: 2 / 1;"
  );

  style.setProperty("aspect-ratio", "16/9");
  expect(style.getPropertyValue("aspect-ratio")).toBe("16 / 9");
  style.setProperty("aspect-ratio", "auto");
  expect(style.getPropertyValue("aspect-ratio")).toBe("auto");
  style.setProperty("line-height", "1.5em");
  expect(style.getPropertyValue("line-height")).toBe("1.5em");
  style.setProperty("flex-basis", "10%");
  expect(style.getPropertyValue("flex-basis")).toBe("10%");
  element.setAttribute("style", "flex-grow: 2.0; aspect-ratio: 1.5");
  expect(style.getPropertyValue("flex-grow")).toBe("2");
  expect(style.getPropertyValue("aspect-ratio")).toBe("1.5 / 1");
});

it("serializes hex colors in color properties as rgb(), as browsers do", () => {
  const window = new Window();
  const style = window.document.createElement("div").style;

  style.setProperty("color", "#1d1d1d");
  expect(style.getPropertyValue("color")).toBe("rgb(29, 29, 29)");
  style.setProperty("background-color", "#ABC");
  expect(style.getPropertyValue("background-color")).toBe("rgb(170, 187, 204)");
  style.setProperty("fill", "#11223380");
  expect(style.getPropertyValue("fill")).toBe("rgba(17, 34, 51, 0.5)");
  style.setProperty("stroke", "#1122");
  expect(style.getPropertyValue("stroke")).toBe("rgba(17, 17, 34, 0.133)");
  style.setProperty("border-color", "#000 #fff");
  expect(style.getPropertyValue("border-color")).toBe("rgb(0, 0, 0) rgb(255, 255, 255)");

  // Named colors, keywords, and var() stay as written, as do shorthands
  // that browsers reorder and properties that are not colors.
  style.setProperty("color", "red");
  expect(style.getPropertyValue("color")).toBe("red");
  style.setProperty("outline-color", "var(--ring, #fff)");
  expect(style.getPropertyValue("outline-color")).toBe("var(--ring, #fff)");
  style.setProperty("box-shadow", "0 0 1px #fff");
  // Chromium serializes a shadow with its color first, as rgb().
  expect(style.getPropertyValue("box-shadow")).toBe("rgb(255, 255, 255) 0px 0px 1px");
  style.setProperty("content", '"#fff"');
  expect(style.getPropertyValue("content")).toBe('"#fff"');
});

it("keeps custom property names case-sensitive", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  const style = element.style;

  style.setProperty("--ui-pointerEvents", "all");
  style.setProperty("--Foo", "1");
  expect(element.getAttribute("style")).toBe("--ui-pointerEvents: all; --Foo: 1;");
  expect(style.getPropertyValue("--ui-pointerEvents")).toBe("all");
  expect(style.getPropertyValue("--ui-pointer-events")).toBe("");
  expect(style.getPropertyValue("--foo")).toBe("");
  expect(style.item(1)).toBe("--Foo");
  expect(style.removeProperty("--Foo")).toBe("1");
  expect(style.length).toBe(1);

  element.setAttribute("style", "--myVar: red; --myvar: blue; color: var(--myVar)");
  expect(style.getPropertyValue("--myVar")).toBe("red");
  expect(style.getPropertyValue("--myvar")).toBe("blue");
  window.document.body.appendChild(element);
  expect(window.getComputedStyle(element).getPropertyValue("--myVar")).toBe("red");
  expect(window.getComputedStyle(element).color).toBe("rgb(255, 0, 0)");

  const sheet = window.document.createElement("style");
  sheet.textContent = ".themed { --Accent: green; background-color: var(--Accent); }";
  window.document.head.appendChild(sheet);
  const themed = window.document.createElement("span");
  themed.className = "themed";
  window.document.body.appendChild(themed);
  expect(window.getComputedStyle(themed).getPropertyValue("--Accent")).toBe("green");
  expect(window.getComputedStyle(themed).backgroundColor).toBe("rgb(0, 128, 0)");
});

it("computes initial values for properties nothing sets", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = '<section style="color: rgb(10, 20, 30)"><div></div></section>';
  const element = document.querySelector("div") as Element;
  const style = window.getComputedStyle(element);
  // Expected values were read from Chromium's getComputedStyle.
  const cases: Array<[string, string]> = [
    ["visibility", "visible"],
    ["opacity", "1"],
    ["position", "static"],
    ["display", "block"],
    ["pointer-events", "auto"],
    ["z-index", "auto"],
    ["transform", "none"],
    ["box-sizing", "content-box"],
    ["overflow-x", "visible"],
    ["margin-top", "0px"],
    ["border-top-width", "0px"],
    ["outline-width", "3px"],
    ["min-width", "0px"],
    ["flex-grow", "0"],
    ["font-weight", "400"],
    ["background-color", "rgba(0, 0, 0, 0)"],
    ["border-top-color", "rgb(10, 20, 30)"],
    ["caret-color", "rgb(10, 20, 30)"]
  ];
  for (const [property, expected] of cases) {
    expect([property, style.getPropertyValue(property)]).toEqual([property, expected]);
  }
  expect(style.getPropertyValue("--unset")).toBe("");
  // Elements outside a document have no computed style.
  expect(window.getComputedStyle(document.createElement("div")).opacity).toBe("");
});

it("inherits every property the CSS specs define as inherited", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    '<div style="cursor: pointer; font-family: Arial; text-align: center; white-space: nowrap; ' +
    'pointer-events: none; list-style-type: square; user-select: none; margin-top: 4px">' +
    "<span></span></div>";
  const style = window.getComputedStyle(document.querySelector("span") as Element);
  expect(style.getPropertyValue("cursor")).toBe("pointer");
  expect(style.getPropertyValue("font-family")).toBe("Arial");
  expect(style.getPropertyValue("text-align")).toBe("center");
  expect(style.getPropertyValue("pointer-events")).toBe("none");
  expect(style.getPropertyValue("list-style-type")).toBe("square");
  // Chromium inherits user-select, against its spec.
  expect(style.getPropertyValue("user-select")).toBe("none");
  expect(style.getPropertyValue("margin-top")).not.toBe("4px");
});

it("serializes lengths, numbers, and colors in inline styles as Chromium does", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  // Expected values were read from Chromium's element.style.
  const cases: Array<[string, string, string]> = [
    ["gap", "0", "0px"],
    ["border-top-left-radius", "0", "0px"],
    ["letter-spacing", "0", "0px"],
    ["max-width", "0", "0px"],
    ["line-height", "0", "0"],
    ["opacity", "0.50", "0.5"],
    ["font-weight", "700.0", "700"],
    ["z-index", "02", "2"],
    ["border-color", "#f00", "rgb(255, 0, 0)"],
    ["caret-color", "#00f", "rgb(0, 0, 255)"],
    ["border-block-color", "#0f0", "rgb(0, 255, 0)"]
  ];
  for (const [property, value, expected] of cases) {
    element.style.setProperty(property, value);
    expect([property, element.style.getPropertyValue(property)]).toEqual([property, expected]);
  }
});

it("serializes computed colors as rgb() the way Chromium does", () => {
  const window = new Window();
  const { document } = window;
  // Expected values were read from Chromium's getComputedStyle.
  const cases: Array<[string, string]> = [
    ["blue", "rgb(0, 0, 255)"],
    ["Blue", "rgb(0, 0, 255)"],
    ["rebeccapurple", "rgb(102, 51, 153)"],
    ["#f00", "rgb(255, 0, 0)"],
    ["#ABC", "rgb(170, 187, 204)"],
    ["#ff000080", "rgba(255, 0, 0, 0.5)"],
    ["#1234", "rgba(17, 34, 51, 0.267)"],
    ["rgb(1,2,3)", "rgb(1, 2, 3)"],
    ["rgb(1 2 3 / 50%)", "rgba(1, 2, 3, 0.5)"],
    ["rgba(1,2,3,0.5)", "rgba(1, 2, 3, 0.5)"],
    ["rgba(1,2,3,1)", "rgb(1, 2, 3)"],
    ["rgb(300, -5, 1.5)", "rgb(255, 0, 2)"],
    ["hsl(120, 100%, 50%)", "rgb(0, 255, 0)"],
    ["hsla(120,100%,50%,.3)", "rgba(0, 255, 0, 0.3)"],
    ["hsl(0 0% 50%)", "rgb(128, 128, 128)"],
    ["transparent", "rgba(0, 0, 0, 0)"],
    ["currentcolor", "rgb(10, 20, 30)"],
    ["currentColor", "rgb(10, 20, 30)"],
    ["var(--c)", "rgb(0, 128, 0)"]
  ];
  const style = document.createElement("style");
  style.textContent = cases
    .map(
      ([value], index) =>
        `.c${index} { --c: green; color: rgb(10, 20, 30); background-color: ${value}; ` +
        `border-top-color: ${value}; outline-color: ${value}; fill: ${value}; }`
    )
    .join("\n");
  document.head.appendChild(style);
  cases.forEach(([value, expected], index) => {
    const element = document.createElement("div");
    element.className = `c${index}`;
    document.body.appendChild(element);
    const computed = window.getComputedStyle(element);
    for (const property of ["background-color", "border-top-color", "outline-color", "fill"]) {
      expect([value, property, computed.getPropertyValue(property)]).toEqual([
        value,
        property,
        expected
      ]);
    }
  });

  // `color: currentcolor` takes the parent's color.
  const parent = document.createElement("div");
  parent.style.color = "navy";
  const child = document.createElement("span");
  child.style.color = "currentcolor";
  parent.appendChild(child);
  document.body.appendChild(parent);
  expect(window.getComputedStyle(child).color).toBe("rgb(0, 0, 128)");

  // Inline styles keep colors as written; shorthands resolve their color.
  const box = document.createElement("div");
  box.style.color = "blue";
  box.style.border = "1px solid red";
  document.body.appendChild(box);
  expect(box.style.color).toBe("blue");
  expect(window.getComputedStyle(box).color).toBe("rgb(0, 0, 255)");
  expect(window.getComputedStyle(box).border).toBe("1px solid rgb(255, 0, 0)");
});

it("invalidates cached computed styles after DOM and stylesheet mutations", () => {
  const window = new Window();
  const element = window.document.createElement("button");
  element.className = "primary";
  window.document.body.appendChild(element);
  const sheet = new window.CSSStyleSheet();
  window.document.adoptedStyleSheets = [sheet];

  sheet.replaceSync(".primary { color: red; }");
  const style = window.getComputedStyle(element);
  expect(style.color).toBe("rgb(255, 0, 0)");

  sheet.replaceSync(".primary { color: blue; }");
  expect(style.color).toBe("rgb(0, 0, 255)");

  element.setAttribute("hidden", "");
  expect(style.display).toBe("none");
});

it("keeps the legacy word-break: break-word, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const element = document.createElement("div");
  element.setAttribute("style", "word-break: break-word;");
  document.body.append(element);
  // wordBreak has no typed accessor; it comes from the generated property list.
  expect((element.style as unknown as Record<string, string>).wordBreak).toBe("break-word");
  element.style.whiteSpace = "pre-wrap";
  expect(element.getAttribute("style")).toBe("word-break: break-word; white-space: pre-wrap;");
  expect((window.getComputedStyle(element) as unknown as Record<string, string>).wordBreak).toBe(
    "break-word"
  );
  expect(window.CSS.supports("word-break", "break-word")).toBe(true);
});

it("resolves declared shorthands into the longhands they set, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const computed = (css: string, ...properties: string[]) => {
    const sheet = document.createElement("style");
    sheet.textContent = `#t { ${css} }`;
    document.head.append(sheet);
    const parent = document.createElement("div");
    parent.style.cssText = "margin-top: 6px; color: red";
    const target = document.createElement("div");
    target.id = "t";
    parent.append(target);
    document.body.append(parent);
    const style = window.getComputedStyle(target);
    const values = properties.map((property) => style.getPropertyValue(property));
    sheet.remove();
    parent.remove();
    return values;
  };
  const sides = ["top", "right", "bottom", "left"];

  expect(computed("margin: 3px", ...sides.map((side) => `margin-${side}`))).toEqual([
    "3px",
    "3px",
    "3px",
    "3px"
  ]);
  expect(computed("padding: 1px 2px 3px", ...sides.map((side) => `padding-${side}`))).toEqual([
    "1px",
    "2px",
    "3px",
    "2px"
  ]);
  // A longhand declared after the shorthand wins, and one before it loses.
  expect(computed("margin: 1px 2px 3px 4px; margin-left: 9px", "margin-left")).toEqual(["9px"]);
  expect(computed("margin-left: 9px; margin: 1px", "margin-left")).toEqual(["1px"]);
  expect(computed("margin: 3px !important; margin-top: 1px", "margin-top")).toEqual(["3px"]);
  expect(computed("inset: 5px auto", ...sides)).toEqual(["5px", "auto", "5px", "auto"]);
  expect(
    computed(
      "border: 2px solid red",
      "border-top-width",
      "border-left-style",
      "border-bottom-color"
    )
  ).toEqual(["2px", "solid", "rgb(255, 0, 0)"]);
  // A side without a border style has no width.
  expect(computed("border: 2px", "border-top-width", "border-top-style")).toEqual(["0px", "none"]);
  expect(computed("border-radius: 4px / 8px", "border-top-left-radius")).toEqual(["4px 8px"]);
  expect(computed("gap: 7px 8px", "row-gap", "column-gap")).toEqual(["7px", "8px"]);
  expect(computed("flex: 1", "flex-grow", "flex-shrink", "flex-basis")).toEqual(["1", "1", "0%"]);
  expect(computed("flex: none", "flex-grow", "flex-shrink", "flex-basis")).toEqual([
    "0",
    "0",
    "auto"
  ]);
  expect(computed("flex: 2 30px", "flex-grow", "flex-shrink", "flex-basis")).toEqual([
    "2",
    "1",
    "30px"
  ]);
  expect(computed("flex-flow: wrap", "flex-direction", "flex-wrap")).toEqual(["row", "wrap"]);
  expect(computed("overflow: hidden auto", "overflow-x", "overflow-y")).toEqual(["hidden", "auto"]);
  expect(
    computed("background-position: right top", "background-position-x", "background-position-y")
  ).toEqual(["100%", "0%"]);
  expect(computed("place-content: center", "align-content", "justify-content")).toEqual([
    "center",
    "center"
  ]);
  expect(computed("--m: 4px; margin: var(--m)", "margin-top")).toEqual(["4px"]);
  // CSS-wide keywords, on shorthands and longhands.
  expect(computed("margin: inherit", "margin-top")).toEqual(["6px"]);
  expect(computed("color: inherit; display: initial", "color", "display")).toEqual([
    "rgb(255, 0, 0)",
    "inline"
  ]);
});

it("keeps computed styles across attribute changes that no selector reads", () => {
  const window = new Window();
  const document = window.document;
  const sheet = document.createElement("style");
  sheet.textContent = [
    ".box { width: 10px; }",
    "[data-state='open'] { width: 30px; }",
    "[data-flag] + .box { height: 7px; }",
    ".card:has([data-selected]) .box { padding-left: 3px; }",
    ".box:not([aria-hidden]) { color: blue; }",
    "[data-theme='dark'] .box { background-color: black; }",
    ".box:disabled, input:disabled { color: gray; }"
  ].join("\n");
  document.head.appendChild(sheet);
  document.body.innerHTML =
    '<div class="card"><span id="sibling"></span><div class="box" id="box"></div>' +
    '<i id="marker"></i></div><input id="field">';
  const card = document.querySelector(".card") as HTMLElement;
  const box = document.getElementById("box") as HTMLElement;
  const sibling = document.getElementById("sibling") as HTMLElement;
  const marker = document.getElementById("marker") as HTMLElement;
  const field = document.getElementById("field") as HTMLElement;
  const style = () => window.getComputedStyle(box);
  // Used pixel sizes; an element without a style (detached) or with auto reads 0.
  const px = (element: Element, property: string) =>
    Number.parseFloat(window.getComputedStyle(element).getPropertyValue(property)) || 0;
  expect(style().width).toBe("10px");
  expect(px(box, "width")).toBe(10);

  // Unread attributes leave the cached style in place.
  box.setAttribute("aria-label", "x");
  box.setAttribute("data-other", "1");
  box.setAttribute("title", "t");
  expect(px(box, "width")).toBe(10);
  // Class changes in a detached tree cannot affect the document either.
  const detached = document.createElement("div");
  detached.className = "box";
  detached.setAttribute("style", "height: 2px");
  expect(px(box, "width")).toBe(10);
  box.setAttribute("data-state", "open");
  expect(px(box, "width")).toBe(30);

  // As in Chromium, a detached element has no computed style and no box.
  expect(px(detached, "height")).toBe(0);
  detached.setAttribute("style", "height: 4px");
  expect(px(detached, "height")).toBe(0);
  detached.style.height = "6px";
  expect(px(detached, "height")).toBe(0);
  document.body.appendChild(detached);
  expect(px(detached, "width")).toBe(10);
  expect(px(detached, "height")).toBe(6);
  detached.className = "";
  expect(px(detached, "width")).toBe(0);
  detached.remove();
  detached.style.height = "8px";
  expect(px(detached, "height")).toBe(0);

  // Shadow trees count as rendered: their attribute changes still apply.
  const host = document.createElement("div");
  document.body.appendChild(host);
  const shadowRoot = host.attachShadow({ mode: "open" });
  shadowRoot.innerHTML = '<style>.wide { width: 50px; }</style><div id="inner"></div>';
  const inner = shadowRoot.getElementById("inner") as HTMLElement;
  expect(px(inner, "width")).toBe(0);
  inner.className = "wide";
  expect(px(inner, "width")).toBe(50);

  // Attributes that selectors read, on the element, a sibling, a :has()
  // subject, or an ancestor whose effect is inherited.
  box.removeAttribute("data-state");
  expect(style().width).toBe("10px");
  sibling.setAttribute("data-flag", "");
  expect(style().height).toBe("7px");
  sibling.removeAttribute("data-flag");
  expect(style().height).not.toBe("7px");
  marker.setAttribute("data-selected", "");
  expect(style().getPropertyValue("padding-left")).toBe("3px");
  expect(style().color).toBe("rgb(0, 0, 255)");
  box.setAttribute("aria-hidden", "true");
  expect(style().color).not.toBe("rgb(0, 0, 255)");
  box.removeAttribute("aria-hidden");
  card.setAttribute("data-theme", "dark");
  expect(style().backgroundColor).toBe("rgb(0, 0, 0)");
  field.setAttribute("disabled", "");
  expect(window.getComputedStyle(field).color).toBe("rgb(128, 128, 128)");

  // A rule added later that reads an attribute changed earlier applies too.
  box.setAttribute("data-late", "1");
  expect(style().getPropertyValue("margin-top")).not.toBe("4px");
  const late = document.createElement("style");
  late.textContent = "[data-late] { margin-top: 4px; }";
  document.head.appendChild(late);
  expect(style().getPropertyValue("margin-top")).toBe("4px");
  box.setAttribute("data-late", "2");
  box.removeAttribute("data-late");
  expect(style().getPropertyValue("margin-top")).not.toBe("4px");
});

it("serializes the outline shorthand as Chromium does", () => {
  // Expected values recorded from Chromium.
  const cases: Array<[(style: CSSStyleDeclaration) => void, string, string[]]> = [
    [(style) => (style.outline = "none"), "outline: none;", ["none", "initial", "initial"]],
    [(style) => (style.outline = "0"), "outline: 0px;", ["initial", "0px", "initial"]],
    [
      (style) => (style.outline = "1px solid red"),
      "outline: red solid 1px;",
      ["solid", "1px", "red"]
    ],
    [
      (style) => (style.outline = "2px dotted"),
      "outline: dotted 2px;",
      ["dotted", "2px", "initial"]
    ],
    [(style) => (style.outline = "none 0"), "outline: none 0px;", ["none", "0px", "initial"]],
    [
      (style) => style.setProperty("outline", "none", "important"),
      "outline: none !important;",
      ["none", "initial", "initial"]
    ],
    [(style) => (style.outlineColor = "red"), "outline-color: red;", ["", "", "red"]],
    [
      (style) => {
        style.outlineStyle = "solid";
        style.outlineWidth = "2px";
        style.outlineColor = "red";
      },
      "outline: red solid 2px;",
      ["solid", "2px", "red"]
    ],
    [
      (style) => {
        style.outline = "none";
        style.outlineWidth = "3px";
      },
      "outline: none 3px;",
      ["none", "3px", "initial"]
    ],
    [
      (style) => {
        style.outline = "none";
        style.removeProperty("outline-style");
      },
      "outline-color: initial; outline-width: initial;",
      ["", "initial", "initial"]
    ],
    [
      (style) => {
        style.outline = "none";
        style.removeProperty("outline");
      },
      "",
      ["", "", ""]
    ]
  ];
  const window = new Window();
  for (const [apply, cssText, [outlineStyle, outlineWidth, outlineColor]] of cases) {
    const style = window.document.createElement("div").style;
    apply(style);
    expect(style.cssText).toBe(cssText);
    expect([style.outlineStyle, style.outlineWidth, style.outlineColor]).toEqual([
      outlineStyle,
      outlineWidth,
      outlineColor
    ]);
  }
  const element = window.document.createElement("div");
  element.setAttribute("style", "color: red; outline: none; top: 0");
  expect(element.style.cssText).toBe("color: red; outline: none; top: 0px;");
  expect(element.style.length).toBe(5);
  expect(element.style.getPropertyPriority("outline-style")).toBe("");
});

it("keeps declaration indexes in sync with property updates", () => {
  const element = new Window().document.createElement("div");
  element.setAttribute("style", "color: red; padding: 1px;");
  const style = element.style as CSSStyleDeclaration & Record<number, string | undefined>;
  const names = () => Array.from({ length: style.length }, (_, index) => style[index]);
  const padding = ["padding-top", "padding-right", "padding-bottom", "padding-left"];

  expect(names()).toEqual(["color", ...padding]);
  style.setProperty("color", "blue");
  expect(names()).toEqual(["color", ...padding]);
  style.setProperty("opacity", "0");
  expect(names()).toEqual(["color", ...padding, "opacity"]);
  expect(style.item(5)).toBe("opacity");
  style.removeProperty("color");
  expect(names()).toEqual([...padding, "opacity"]);
  style.setProperty("opacity", "");
  expect(names()).toEqual(padding);
  style.outline = "none";
  expect(names()).toEqual([...padding, "outline-color", "outline-style", "outline-width"]);
  style.setProperty("outline-color", "red");
  expect(names()).toEqual([...padding, "outline-color", "outline-style", "outline-width"]);
  expect(style.cssText).toContain("outline: red none;");
  style.cssText = "display: block";
  expect(names()).toEqual(["display"]);
  expect(style[1]).toBeUndefined();
  expect("0" in style).toBe(true);
  expect("1" in style).toBe(false);
});

it("keeps CSSStyleDeclaration's methods on its prototype, as Chromium", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  const style = element.style;
  const proto = window.CSSStyleDeclaration.prototype;
  for (const name of [
    "item",
    "getPropertyValue",
    "getPropertyPriority",
    "setProperty",
    "removeProperty"
  ] as const) {
    expect(Object.hasOwn(style, name)).toBe(false);
    expect(style[name]).toBe(proto[name]);
  }
  // A spy on the prototype sees calls made on a declaration (Preact's tests install one).
  const setProperty = vi.spyOn(proto, "setProperty");
  const removeProperty = vi.spyOn(proto, "removeProperty");
  try {
    style.setProperty("--gap", "4px");
    expect(setProperty).toHaveBeenCalledTimes(1);
    expect(setProperty.mock.contexts[0]).toBe(style);
    expect(style.getPropertyValue("--gap")).toBe("4px");
    // An empty value removes the declaration without calling removeProperty.
    style.setProperty("--gap", "");
    expect(removeProperty).not.toHaveBeenCalled();
    expect(element.getAttribute("style")).toBe("");
  } finally {
    setProperty.mockRestore();
    removeProperty.mockRestore();
  }
  // So does a spy on the declaration itself, which reads back as the spy.
  const ownSpy = vi.spyOn(style, "setProperty").mockImplementation(() => {});
  style.setProperty("color", "red");
  expect(style.setProperty).toBe(ownSpy);
  expect(ownSpy).toHaveBeenCalledWith("color", "red");
  expect(style.color).toBe("");
  ownSpy.mockRestore();
  // Called on another object, the methods throw, as Chromium's do.
  expect(() => proto.getPropertyValue.call({}, "color")).toThrow(TypeError);
  expect(proto.getPropertyValue.call(style, "color")).toBe("");
});

it("computes pseudo-element styles for getComputedStyle's pseudoElt", () => {
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style");
  style.textContent =
    "input::placeholder { color: rgb(4, 5, 6) } div::before { content: 'x'; color: rgb(1, 2, 3) }";
  document.head.append(style);
  document.body.innerHTML = "<div style='color: rgb(9, 9, 9)'></div><input placeholder=p>";
  const div = document.querySelector("div")!;
  const input = document.querySelector("input")!;

  expect(window.getComputedStyle(input, "::placeholder").color).toBe("rgb(4, 5, 6)");
  expect(window.getComputedStyle(div, "::before").content).toBe('"x"');
  expect(window.getComputedStyle(div, ":before").color).toBe("rgb(1, 2, 3)");
  expect(window.getComputedStyle(div, "::after").color).toBe("rgb(9, 9, 9)");
  expect(window.getComputedStyle(div, "").color).toBe("rgb(9, 9, 9)");
  expect(window.getComputedStyle(div, "::unknown")).toHaveLength(0);
});

it("parses and computes content's alternative text as Chromium does", () => {
  // Expected values measured in Chromium 158.
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style");
  style.textContent =
    '#a::after { content: "x" / "" } #b::before { content: "\\ea50" / "Arrow" }' +
    ' @supports (content: "x" / "") { #c::after { content: "y" / "" } }';
  document.head.append(style);
  document.body.innerHTML = "<p id=a></p><p id=b></p><p id=c></p>";
  const content = (id: string, pseudo: string) =>
    window.getComputedStyle(document.getElementById(id)!, pseudo).content;

  expect(content("a", "::after")).toBe('"x" / ""');
  expect(content("b", "::before")).toBe('"\uea50" / "Arrow"');
  expect(content("c", "::after")).toBe('"y" / ""');
  expect(window.CSS.supports('content: "x" / ""')).toBe(true);
  // Alternative text needs an item after the slash.
  expect(window.CSS.supports('content: "x" /')).toBe(false);
  const element = document.createElement("div");
  element.style.content = '"x"/"y"';
  expect(element.style.content).toBe('"x" / "y"');
});

it("parses getComputedStyle's pseudoElt as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style");
  style.textContent =
    "div { color: rgb(9, 9, 9) } div::before { content: 'x'; color: rgb(1, 2, 3) } li::marker { color: rgb(0, 128, 0) }";
  document.head.append(style);
  document.body.innerHTML = "<div></div><ul><li>Item</li></ul>";
  const div = document.querySelector("div")!;
  const li = document.querySelector("li")!;

  // Chromium, unlike the CSSOM spec: without a leading colon, one ident naming a legacy
  // pseudo-element is that pseudo-element. Another ASCII ident, or another first
  // token, is the element; a non-ASCII ident or an ident with anything after it, none.
  for (const pseudo of ["before", "BEFORE", "bef\\oRE", "\\62 efore", "before/**/"]) {
    expect(window.getComputedStyle(div, pseudo).color, pseudo).toBe("rgb(1, 2, 3)");
  }
  for (const pseudo of ["totallynotapseudo", "marker", " before", "before(", "1", "-", "#x"]) {
    expect(window.getComputedStyle(div, pseudo).color, pseudo).toBe("rgb(9, 9, 9)");
  }
  for (const pseudo of ["before ", "before\t", "x y", "before,after", "é", "\\", "beforé"]) {
    expect(window.getComputedStyle(div, pseudo), pseudo).toHaveLength(0);
  }
  // CSS syntax, including escapes.
  expect(window.getComputedStyle(div, ":bef\\oRE").color).toBe("rgb(1, 2, 3)");
  expect(window.getComputedStyle(div, "::\\000062efore").color).toBe("rgb(1, 2, 3)");
  // Trailing tokens, and one colon for a pseudo-element that isn't legacy, name none.
  for (const pseudo of ["::before ", "::before,::after", ":before0", ":marker"]) {
    expect(window.getComputedStyle(div, pseudo), pseudo).toHaveLength(0);
  }
  expect(window.getComputedStyle(li, "::marker").color).toBe("rgb(0, 128, 0)");
});

it("makes getComputedStyle's declarations read-only", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div></div>";
  const div = document.querySelector("div")!;

  for (const pseudo of [undefined, "::before", "::totallynotapseudo"]) {
    const computed = window.getComputedStyle(div, pseudo);
    for (const write of [
      () => (computed.color = "red"),
      () => computed.setProperty("margin", "1px"),
      () => computed.removeProperty("color"),
      () => (computed.cssText = "color: red")
    ]) {
      expect(write, String(pseudo)).toThrow(
        expect.objectContaining({ name: "NoModificationAllowedError" })
      );
    }
  }
  expect(window.getComputedStyle(div).color).toBe("rgb(0, 0, 0)");
});

it("has CSS-name and Webkit attributes next to the camelCase ones, as Chromium", () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = "<style>#a { background-color: #fff; margin-top: 0 }</style>";
  document.body.innerHTML = "<div id=a style='color: blue; margin-top: 3px'></div><div id=b></div>";
  const a = document.getElementById("a")!;
  const style = a.style as unknown as Record<string, unknown>;
  expect([style["margin-top"], "margin-top" in style, "background-color" in style]).toEqual([
    "3px",
    true,
    true
  ]);
  const b = document.getElementById("b")!.style as unknown as Record<string, unknown>;
  b["background-color"] = "red";
  b["font-size"] = "12px";
  b["-webkit-user-select"] = "none";
  b.WebkitTransition = "opacity 1s";
  b.WebkitBoxShadow = "0 0 1px red";
  expect(document.getElementById("b")!.getAttribute("style")).toBe(
    "background-color: red; font-size: 12px; user-select: none; transition: opacity 1s; box-shadow: red 0px 0px 1px;"
  );
  expect([b.backgroundColor, b.webkitTransition, b.WebkitTransition, b.userSelect]).toEqual([
    "red",
    "opacity 1s",
    "opacity 1s",
    "none"
  ]);
  // Prototype accessors, so declarations don't grow: one getter and setter per property.
  const proto = window.CSSStyleDeclaration.prototype;
  const camel = Object.getOwnPropertyDescriptor(proto, "webkitBoxShadow")!;
  for (const name of ["-webkit-box-shadow", "WebkitBoxShadow"]) {
    expect(Object.getOwnPropertyDescriptor(proto, name)!.get).toBe(camel.get);
  }
  expect(Object.hasOwn(b, "background-color")).toBe(false);
  // Chromium has no Moz, ms or O attributes.
  for (const name of ["MozTransform", "msTransform", "OTransform"]) {
    expect(name in b, name).toBe(false);
  }
  // Computed styles have them too. jest-dom's toHaveStyle normalizes the expected value
  // through a style's CSS-name attribute and compares it with the computed one.
  const computed = window.getComputedStyle(a) as unknown as Record<string, unknown>;
  expect([computed["background-color"], computed["margin-top"]]).toEqual([
    "rgb(255, 255, 255)",
    "3px"
  ]);
  const copy = document.createElement("div").style as unknown as Record<string, unknown>;
  copy["background-color"] = "#fff";
  expect(copy["background-color"]).toBe(computed["background-color"]);
});

it("removes a property set to null and ignores undefined and blank values, as Chromium", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  const style = element.style as unknown as Record<string, unknown>;
  element.style.cssText = "margin-left: 1px; padding-top: 2px; color: red; z-index: 2";
  style.marginLeft = null;
  style["padding-top"] = null;
  expect(element.getAttribute("style")).toBe("color: red; z-index: 2;");
  style.color = undefined;
  style.zIndex = " ";
  style.color = "\n";
  element.style.setProperty("color", " ");
  element.style.setProperty("color", undefined as unknown as string);
  expect(element.getAttribute("style")).toBe("color: red; z-index: 2;");
  element.style.setProperty("color", null);
  expect(element.getAttribute("style")).toBe("z-index: 2;");
  // A blank custom property value is a value.
  element.style.setProperty("--space", " ");
  expect(element.style.cssText).toBe("z-index: 2; --space: ;");
});

it("takes CSS property names in its methods, ASCII case-insensitively, as Chromium", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  const { style } = element;
  style.setProperty("COLOR", "red");
  style.setProperty("Background-Color", "blue");
  expect(element.getAttribute("style")).toBe("color: red; background-color: blue;");
  expect([style.getPropertyValue("COLOR"), style.getPropertyPriority("Color")]).toEqual([
    "red",
    ""
  ]);
  // camelCase names and untrimmed names aren't property names.
  style.setProperty("marginTop", "1px");
  expect(style.getPropertyValue("backgroundColor")).toBe("");
  expect(style.removeProperty("backgroundColor")).toBe("");
  expect(style.getPropertyValue(" color ")).toBe("");
  expect(element.getAttribute("style")).toBe("color: red; background-color: blue;");
  // Custom property names stay case-sensitive.
  style.setProperty("--Gap", "1px");
  expect([style.getPropertyValue("--Gap"), style.getPropertyValue("--gap")]).toEqual(["1px", ""]);
  // A null priority is "" and the priority is case-insensitive.
  style.setProperty("color", "green", null);
  expect(style.getPropertyPriority("color")).toBe("");
  style.setProperty("color", "pink", "IMPORTANT");
  expect(style.getPropertyPriority("color")).toBe("important");
  // WebIDL conversions: missing arguments throw, others become strings or indexes.
  const loose = style as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const call of [
    () => loose.getPropertyValue!(),
    () => loose.setProperty!("color"),
    () => loose.removeProperty!(),
    () => loose.item!()
  ]) {
    expect(call).toThrow(TypeError);
  }
  expect([
    style.getPropertyValue(undefined as unknown as string),
    style.getPropertyPriority(null as unknown as string)
  ]).toEqual(["", ""]);
  expect([
    loose.item!("1"),
    loose.item!(-1),
    loose.item!(1.7),
    loose.item!(4294967296),
    loose.item!(null)
  ]).toEqual(["background-color", "", "background-color", "color", "color"]);
});

it("iterates a declaration's property names", () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = "<style>#a { margin: 1px }</style>";
  document.body.innerHTML = "<div id=a style='color: blue; margin-top: 3px'></div>";
  const element = document.getElementById("a")!;
  expect(window.CSSStyleDeclaration.prototype[Symbol.iterator]).toBe(Array.prototype.values);
  expect([...element.style]).toEqual(["color", "margin-top"]);
  const computed = window.getComputedStyle(element);
  const names = [...computed];
  expect(names.length).toBe(computed.length);
  expect(names).toContain("margin-top");
  const rule = (document.styleSheets[0]!.cssRules[0] as unknown as { style: CSSStyleDeclaration })
    .style;
  expect([...rule]).toEqual(["margin-top", "margin-right", "margin-bottom", "margin-left"]);
});

it("computes styles from the document's sheets when a test replaces document.styleSheets", () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = "<style>body { display: flex }</style>";
  // Element Web's theme tests replace the getter with plain objects.
  Object.defineProperty(document, "styleSheets", {
    configurable: true,
    get: () => [{ href: "x", title: "light", disabled: false }]
  });
  expect(window.getComputedStyle(document.body).display).toBe("flex");
});

it("brand-checks computed declarations' methods as Chromium does", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  element.style.setProperty("display", "inline-block");
  window.document.body.append(element);
  const computed = window.getComputedStyle(element);
  const { getPropertyValue } = window.CSSStyleDeclaration.prototype;

  expect(getPropertyValue.call(computed, "display")).toBe("inline-block");
  expect(computed.getPropertyValue("display")).toBe("inline-block");
  expect(computed.item(0)).toBe((computed as unknown as Record<number, string>)[0]);
  expect(() => computed.setProperty("color", "red")).toThrow(window.DOMException);
  // Neither an object inheriting from one nor a Proxy around one is a declaration.
  expect(() => getPropertyValue.call(Object.create(computed), "display")).toThrow(TypeError);
  expect(() => getPropertyValue.call(new Proxy(computed, {}), "display")).toThrow(TypeError);
  expect(() => getPropertyValue.call(new Proxy(element.style, {}), "display")).toThrow(TypeError);
  expect(() => getPropertyValue.call({}, "display")).toThrow(TypeError);
  const revocable = Proxy.revocable(computed, {});
  revocable.revoke();
  expect(() => getPropertyValue.call(revocable.proxy, "display")).toThrow("Illegal invocation");
});

it("flushes deferred inline styles accurately across attributes, serialization, cloning, adoption, selectors, and overwrites", () => {
  const window = new Window();
  const { document } = window;

  // Isolated (pending-init) element: sequential writes + removeProperty.
  const isolated = document.createElement("div");
  isolated.style.setProperty("--x", "10px");
  isolated.style.color = "red";
  isolated.style.backgroundColor = "blue";
  expect(isolated.style.removeProperty("background-color")).toBe("blue");
  expect(isolated.getAttribute("style")).toBe("--x: 10px; color: red;");

  // Detached parent with children: verify each observation path independently on a fresh tree.
  const makeDetachedBox = () => {
    const container = document.createElement("section");
    const box = document.createElement("div");
    const child = document.createElement("span");
    box.appendChild(child);
    box.style.left = "12px";
    box.style.top = "24px";
    container.insertBefore(box, null);
    return { container, box, child };
  };
  {
    const { box } = makeDetachedBox();
    expect(box.matches('[style*="left: 12px"]')).toBe(true);
  }
  {
    const { child } = makeDetachedBox();
    expect(child.matches('[style*="left: 12px"] span')).toBe(true);
  }
  {
    const { container, box } = makeDetachedBox();
    expect(container.querySelector('[style*="top: 24px"]')).toBe(box);
  }
  {
    const { box, child } = makeDetachedBox();
    expect(child.closest('[style*="left: 12px"]')).toBe(box);
  }
  {
    const { container } = makeDetachedBox();
    expect(container.innerHTML).toBe('<div style="left: 12px; top: 24px;"><span></span></div>');
  }

  // Connected element: deferred sequential writes, cloneNode, adoptNode, cssText & setAttribute overwrite.
  const { container, box } = makeDetachedBox();
  document.body.appendChild(container);
  box.style.position = "fixed";
  box.style.zIndex = "5";
  const clone = box.cloneNode(true) as HTMLElement;
  expect(clone.getAttribute("style")).toContain("position: fixed");
  expect(clone.getAttribute("style")).toContain("z-index: 5");

  box.style.opacity = "0.5";
  const otherDoc = document.implementation.createHTMLDocument("other");
  const adopted = otherDoc.adoptNode(box);
  expect(adopted.getAttribute("style")).toContain("opacity: 0.5");

  const live = document.createElement("div");
  document.body.appendChild(live);
  live.style.color = "green";
  live.style.cssText = "margin-top: 4px;";
  expect(live.getAttribute("style")).toBe("margin-top: 4px;");
  live.style.setProperty("padding-top", "8px");
  live.setAttribute("style", "");
  expect(live.getAttribute("style")).toBe("");
  expect(live.style.getPropertyValue("padding-top")).toBe("");
  live.style.color = "purple";
  live.removeAttribute("style");
  expect(live.getAttribute("style")).toBeNull();
  expect(live.style.color).toBe("");
});

it("delivers MutationObserver records with and without attributeOldValue", async () => {
  const window = new Window();
  const { document } = window;
  const el = document.createElement("div");
  document.body.appendChild(el);

  const noOld: Array<{ attributeName: string | null; oldValue: string | null }> = [];
  const obs1 = new window.MutationObserver((list) => {
    for (const r of list) {
      noOld.push({ attributeName: r.attributeName, oldValue: r.oldValue });
    }
  });
  obs1.observe(document.body, { attributes: true, subtree: true });
  el.style.color = "red";
  el.style.top = "10px";
  await Promise.resolve();
  expect(noOld).toEqual([
    { attributeName: "style", oldValue: null },
    { attributeName: "style", oldValue: null }
  ]);
  expect(el.getAttribute("style")).toBe("color: red; top: 10px;");
  obs1.disconnect();

  const withOld: Array<{ attributeName: string | null; oldValue: string | null }> = [];
  const obs2 = new window.MutationObserver((list) => {
    for (const r of list) {
      withOld.push({ attributeName: r.attributeName, oldValue: r.oldValue });
    }
  });
  obs2.observe(el, { attributes: true, attributeOldValue: true });
  el.style.left = "20px";
  el.style.removeProperty("top");
  await Promise.resolve();
  expect(withOld).toEqual([
    { attributeName: "style", oldValue: "color: red; top: 10px;" },
    { attributeName: "style", oldValue: "color: red; top: 10px; left: 20px;" }
  ]);
  obs2.disconnect();

  // Pending-init deferred style followed by observe({ attributeOldValue: true }) preserves oldValue.
  const isolated = document.createElement("div");
  isolated.style.color = "red";
  expect(isolated.style.cssText).toBe("color: red;");
  const obs3 = new window.MutationObserver(() => {});
  obs3.observe(isolated, { attributes: true, attributeOldValue: true });
  isolated.style.color = "red";
  expect(obs3.takeRecords().length).toBe(0);
  isolated.style.color = "blue";
  isolated.style.removeProperty("color");
  expect(obs3.takeRecords().map((r) => r.oldValue)).toEqual(["color: red;", "color: blue;"]);
  obs3.disconnect();
});

it("preserves deferred inline styles across unrelated attributes, batch insertion, pending-init transitions, and escaped selectors", () => {
  // 1. Unrelated attribute writes/removals must not erase deferred style capability flags.
  {
    const window = new Window();
    const { document } = window;
    const el = document.createElement("div");
    document.body.append(el);
    el.style.display = "none";
    el.dir = "rtl";
    expect(window.getComputedStyle(el).display).toBe("none");

    const el2 = document.createElement("div");
    el2.id = "tmp";
    document.body.append(el2);
    el2.style.opacity = "0.25";
    el2.removeAttribute("id");
    expect(window.getComputedStyle(el2).opacity).toBe("0.25");

    const el3 = document.createElement("div");
    document.body.append(el3);
    el3.style.display = "none";
    el3.setAttribute("style", "");
    expect(window.getComputedStyle(el3).display).toBe("block");
  }

  // 2. Batch insertion (append / replaceChildren) preserves dirty detached roots.
  {
    const window = new Window();
    const { document } = window;
    const el = document.createElement("div");
    el.append(document.createElement("span"));
    el.style.color = "red";
    document.body.append(el);
    expect(document.body.innerHTML).toBe('<div style="color: red;"><span></span></div>');
    expect(window.getComputedStyle(el).color).toBe("rgb(255, 0, 0)");

    const el2 = document.createElement("div");
    el2.append(document.createElement("span"));
    el2.style.color = "blue";
    document.body.replaceChildren(el2);
    expect((document.body.cloneNode(true) as HTMLElement).innerHTML).toBe(
      '<div style="color: blue;"><span></span></div>'
    );
  }

  // 3. Pending init on a cloned/detached element must not hide existing native inline styles.
  {
    const window = new Window();
    const { document } = window;
    const src = document.createElement("div");
    src.setAttribute("style", "color:red");
    const copy = src.cloneNode() as HTMLElement;
    copy.id = "x";
    expect(copy.style.color).toBe("red");
    copy.style.top = "1px";
    expect(copy.outerHTML).toBe('<div style="color: red; top: 1px;" id="x"></div>');
  }

  // 4. Transitioning a native-backed dirty element back into pending init must not discard CSS.
  {
    const window = new Window();
    const { document } = window;
    const el = document.createElement("div");
    const child = document.createElement("span");
    el.append(child);
    el.style.color = "red";
    child.remove();
    el.id = "x";
    expect(el.getAttribute("style")).toBe("color: red;");
    expect(el.outerHTML).toBe('<div style="color: red;" id="x"></div>');
  }

  // 5. Escaped [style] selectors and descendant matches() against detached dirty ancestors flush first.
  {
    const window = new Window();
    const { document } = window;
    const el = document.createElement("div");
    document.body.append(el);
    el.style.color = "red";
    expect(document.querySelector(String.raw`[st\79 le*=red]`)).toBe(el);

    const parent = document.createElement("div");
    const child = document.createElement("span");
    parent.append(child);
    parent.style.color = "red";
    expect(child.matches("[style*=red] span")).toBe(true);
  }

  // 6. cssFloat and float share the same accessor identity on CSSStyleDeclaration.prototype.
  {
    const window = new Window();
    const proto = window.CSSStyleDeclaration.prototype;
    const cssFloatDesc = Object.getOwnPropertyDescriptor(proto, "cssFloat");
    const floatDesc = Object.getOwnPropertyDescriptor(proto, "float");
    expect(cssFloatDesc?.get).toBe(floatDesc?.get);
    expect(cssFloatDesc?.set).toBe(floatDesc?.set);
  }
});

it("serializes numbers, hsl() and flex alignment like Chromium 158", () => {
  const window = new Window();
  const { document } = window;
  const element = document.body.appendChild(document.createElement("div"));
  const { style } = element;
  const computed = window.getComputedStyle(element);
  // `%.6g` of the double Chromium parses: ties to even, an exponent below 1e-4 or
  // from 1e6 up.
  for (const [value, expected] of [
    ["88.28125%", "88.2812%"],
    ["12.34565%", "12.3456%"],
    ["50.00005%", "50.0001%"],
    ["0.000015%", "1.5e-05%"],
    ["1234567%", "1.23457e+06%"],
    ["88.28125px", "88.2812px"],
    ["1.234375px", "1.23438px"]
  ]) {
    style.width = value;
    expect(style.width, value).toBe(expected);
  }
  style.cssText = "transition-duration: 0.0000015s; flex-grow: 1234567";
  expect(style.cssText).toBe("transition-duration: 1.5e-06s; flex-grow: 1.23457e+06;");
  // No transition for the colors below.
  style.cssText = "";
  // Chromium converts hsl() and hwb() in double precision: red is exactly 229.5 here.
  for (const [value, expected] of [
    ["hsl(60,75%,60%)", "rgb(230, 230, 77)"],
    ["hsl(180 75% 60%)", "rgb(77, 230, 230)"],
    ["hsl(300,75%,60%,0.5)", "rgba(230, 77, 230, 0.5)"],
    ["hsl(-30, 0%, 70%)", "rgb(179, 179, 179)"],
    ["hwb(330 10% 10%)", "rgb(230, 26, 128)"]
  ]) {
    style.color = value;
    expect(style.color, value).toBe(expected);
    expect(computed.color, value).toBe(expected);
  }
  // Color-function components and alpha use another format: the float value, ties away
  // from zero, fixed notation from 1e-6 up to below 1e6, and an exponent that keeps its zeros.
  for (const [value, expected] of [
    ["color(srgb 0.000015 0 0)", "color(srgb 0.000015 0 0)"],
    ["color(srgb 0.8828125 -0.8828125 0)", "color(srgb 0.882813 -0.882813 0)"],
    ["color(srgb 0.1234565 0 0)", "color(srgb 0.123457 0 0)"],
    ["color(srgb 1e-7 0.00000099 0.000001)", "color(srgb 1.00000e-7 9.90000e-7 0.000001)"],
    ["color(srgb 1234567 999999.5 123456.5)", "color(srgb 1.23457e+6 1.00000e+6 123457)"],
    ["color(srgb -0 0 0 / 0.8828125)", "color(srgb 0 0 0 / 0.882813)"],
    ["color(display-p3 0 0 0 / 1e-7)", "color(display-p3 0 0 0 / 1.00000e-7)"],
    ["lab(0.000015 0 0)", "lab(0.000015 0 0)"],
    ["lch(50.0000015 0.000015 359.8828125)", "lch(50 0.000015 359.883)"],
    ["oklab(0.8828125 -0.8828125 0.000001)", "oklab(0.882813 -0.882813 0.000001)"],
    ["oklch(0.5 0.000015 0)", "oklch(0.5 0.000015 0)"],
    ["oklch(0.5 1234567 0)", "oklch(0.5 1.23457e+6 0)"],
    ["color(srgb 100000 120000 0)", "color(srgb 100000 120000 0)"],
    ["hsl(120.8828125 none 50.8828125% / 0.8828125)", "hsl(120.883 none 50.8828% / 0.882813)"],
    ["hwb(none 10.8828125% 0.000015% / 1e-7)", "hwb(none 10.8828% 0.000015% / 1.00000e-7)"]
  ]) {
    style.color = value;
    expect(style.color, value).toBe(expected);
    expect(computed.color, value).toBe(expected);
  }
  // Computed `flex-start` and `flex-end` read `flow-start` and `flow-end`; specified
  // values keep them.
  style.cssText =
    "justify-content: flex-start; align-items: safe flex-end; align-content: flex-end; " +
    "justify-items: flex-start; align-self: unsafe flex-start; justify-self: flex-end";
  expect(style.getPropertyValue("align-items")).toBe("safe flex-end");
  const read = (...names: string[]) => names.map((name) => computed.getPropertyValue(name));
  expect(
    read(
      "justify-content",
      "align-items",
      "align-content",
      "justify-items",
      "align-self",
      "justify-self"
    )
  ).toEqual([
    "flow-start",
    "safe flow-end",
    "flow-end",
    "flow-start",
    "unsafe flow-start",
    "flow-end"
  ]);
  style.cssText = "place-content: flex-start flex-end; place-items: flex-end";
  expect(read("place-content", "place-items")).toEqual(["flow-start flow-end", "flow-end"]);
  // Chromium parses `flow-start` and `flow-end` too, and keeps them in specified values.
  style.cssText =
    "align-items: flow-end; justify-content: safe flow-start; justify-self: flow-start";
  expect(style.cssText).toBe(
    "align-items: flow-end; justify-content: safe flow-start; justify-self: flow-start;"
  );
  expect(read("align-items", "justify-content", "justify-self")).toEqual([
    "flow-end",
    "safe flow-start",
    "flow-start"
  ]);
  window.close();
});

// An inline style written while the element is detached reaches the store at insertion
// from its parsed block (native-core writes the text, Stylo takes the block): every read
// must match an element given the same text through setAttribute, which Stylo parses.
it("inserts an inline style written while detached as its text would style it", () => {
  type Write = [name: string, value: string, priority?: string];
  const corpus: Write[][] = [
    [
      ["position", "absolute"],
      ["transform", "translate(3px, 2px)"],
      ["width", "10px"],
      ["--x", "3"]
    ],
    [
      ["color", "red", "important"],
      ["margin", "1px 2px"],
      ["margin-top", "5px"],
      ["color", "blue"]
    ],
    [
      ["width", "bogus"],
      ["height", "5px"],
      ["float", "left"],
      ["nonsense-property", "1"]
    ],
    [
      ["background", "url(a.png) center / cover no-repeat"],
      ["cursor", "url(c.cur), auto"]
    ],
    [
      ["--y", "url(x.png)"],
      ["background-image", "var(--y)"]
    ],
    [
      ["pointer-events", "visiblePainted"],
      ["stroke-width", "2"],
      ["stroke-dasharray", "1 2"]
    ],
    [
      ["animation", "spin 1s infinite"],
      ["transition", "opacity 2s"],
      ["opacity", "0.5"]
    ],
    [
      ["transform", "scale(2, 2) skew(10deg)"],
      ["transform-origin", "1px 2px"]
    ],
    [
      ["font", "italic bold 12px/30px Georgia, serif"],
      ["text-decoration", "underline red"]
    ],
    [
      ["outline", "1px solid"],
      ["content-visibility", "auto"],
      ["scrollbar-gutter", "stable"],
      ["list-style", "square inside"]
    ],
    [
      ["display", "none"],
      ["z-index", "3"]
    ],
    [
      ["inset", "1px"],
      ["border", "2px dashed blue", "important"],
      ["border-left-color", "green"]
    ],
    [
      ["display", "grid"],
      ["grid-template-areas", '"a b" "c d"'],
      ["grid-template-columns", "repeat(2, 1fr)"]
    ],
    [["--a", "1"], ["--b", " { foo } "], ["width", "calc(var(--a) * 10px)"]]
  ];
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = "<style>div { color: green; }</style>";
  const write = (element: HTMLElement, writes: Write[]) => {
    for (const [name, value, priority = ""] of writes) {
      element.style.setProperty(name, value, priority);
    }
  };
  for (const [index, writes] of corpus.entries()) {
    // The text the detached block serializes to, read from a twin.
    const twin = document.createElement("div");
    write(twin, writes);
    const text = twin.style.cssText;

    const element = document.createElement("div");
    write(element, writes);
    if (index % 2 === 0) {
      document.body.append(element);
    } else {
      document.body.insertBefore(element, document.body.firstChild);
    }
    const parsed = document.createElement("div");
    parsed.setAttribute("style", text);
    document.body.append(parsed);

    const computed = window.getComputedStyle(element);
    const expected = window.getComputedStyle(parsed);
    for (let i = 0; i < expected.length; i++) {
      const property = expected.item(i);
      expect([index, property, computed.getPropertyValue(property)]).toEqual([
        index,
        property,
        expected.getPropertyValue(property)
      ]);
    }
    for (const property of ["--x", "--y", "--a", "--b"]) {
      expect(computed.getPropertyValue(property)).toBe(expected.getPropertyValue(property));
    }
    expect(element.getAttribute("style")).toBe(text);
    expect(element.style.cssText).toBe(text);
    expect(element.outerHTML).toBe(parsed.outerHTML);
    expect((element.cloneNode() as HTMLElement).outerHTML).toBe(parsed.outerHTML);
  }

  // Writes after insertion, and the records they queue.
  const element = document.createElement("div");
  element.style.width = "10px";
  element.style.setProperty("--x", "1");
  document.body.append(element);
  expect(window.getComputedStyle(element).width).toBe("10px");
  const records: [string | null, string | null][] = [];
  const observer = new window.MutationObserver((list) => {
    for (const record of list) {
      records.push([record.attributeName, record.oldValue]);
    }
  });
  observer.observe(element, { attributes: true, attributeOldValue: true });
  element.style.width = "20px";
  expect(window.getComputedStyle(element).width).toBe("20px");
  element.style.removeProperty("--x");
  expect(window.getComputedStyle(element).getPropertyValue("--x")).toBe("");
  observer.takeRecords().forEach((record) => records.push([record.attributeName, record.oldValue]));
  expect(records).toEqual([
    ["style", "width: 10px; --x: 1;"],
    ["style", "width: 20px; --x: 1;"]
  ]);
  expect(element.getAttribute("style")).toBe("width: 20px;");
  observer.disconnect();

  // The attribute set or removed after insertion and before a style flush wins.
  const replaced = document.createElement("div");
  replaced.style.height = "7px";
  document.body.append(replaced);
  replaced.setAttribute("style", "height: 9px");
  expect(window.getComputedStyle(replaced).height).toBe("9px");
  const removed = document.createElement("div");
  removed.style.height = "7px";
  document.body.append(removed);
  removed.removeAttribute("style");
  expect(window.getComputedStyle(removed).height).toBe("auto");
  expect(removed.outerHTML).toBe("<div></div>");

  // The style attribute written by an inline style stays last until read, as in Chromium.
  const ordered = document.createElement("div");
  ordered.style.color = "red";
  ordered.id = "o";
  document.body.append(ordered);
  ordered.className = "c";
  expect(ordered.outerHTML).toBe('<div id="o" class="c" style="color: red;"></div>');
});
