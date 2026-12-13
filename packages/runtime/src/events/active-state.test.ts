import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

// :active from the user-input hook the browser-mode input layer calls; each case's
// result was recorded with Playwright's mouse and keyboard in Chromium 158.
function setup(html: string) {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = html;
  const input = (value: object) =>
    (window as unknown as Record<symbol, (input: object) => any>)[
      Symbol.for("nativeDom.userInput")
    ](value);
  const active = () =>
    [...document.querySelectorAll("*")]
      // A type selector: quirks mode's :active quirk leaves a bare :active unmatched.
      .filter((element) => element.matches(`${element.localName}:active`))
      .map((element) => element.id || element.localName);
  const $ = (id: string) => document.getElementById(id)!;
  return { window, document, input, active, $ };
}

it("makes a pressed element, its ancestors and a label's control active until release", () => {
  const { input, active, $, document } = setup(
    "<div id=wrap><button id=b>B</button><button id=c>C</button><label id=l for=c>L</label></div>"
  );
  expect(active()).toEqual([]);
  input({ type: "pointerActive", target: $("b") });
  expect(active()).toEqual(["html", "body", "wrap", "b"]);
  expect(document.querySelector("button:active")).toBe($("b"));
  input({ type: "pointerActive", target: $("l") });
  expect(active()).toEqual(["html", "body", "wrap", "c", "l"]);
  input({ type: "pointerActive", target: null });
  expect(active()).toEqual([]);
});

it("follows the flat tree through a shadow host", () => {
  const { input, active, $ } = setup("<div id=host><span id=light>x</span></div>");
  const root = $("host").attachShadow({ mode: "open" });
  root.innerHTML = "<p id=inner><slot id=s></slot></p>";
  input({ type: "pointerActive", target: $("light") });
  expect(active()).toEqual(["html", "body", "host", "light"]);
  expect(
    [...root.querySelectorAll("*")]
      .filter((e) => e.matches(`${e.localName}:active`))
      .map((e) => e.id)
  ).toEqual(["inner", "s"]);
});

it("drops a removed or moved active element, keeping its old ancestors", () => {
  const html =
    "<div id=outer><div id=wrap><span id=in><button id=b>B</button></span></div></div><div id=far></div>";
  // Chromium 158, with the change made in a pointerdown listener (remove, appendChild and
  // innerHTML recorded; replaceChild follows the same rule).
  for (const [change, expected] of [
    [($: any) => $("b").remove(), ["html", "body", "outer", "wrap", "in"]],
    [($: any) => $("in").remove(), ["html", "body", "outer", "wrap"]],
    [($: any) => $("far").appendChild($("b")), ["html", "body", "outer", "wrap", "in"]],
    [($: any) => ($("wrap").innerHTML = "x"), ["html", "body", "outer", "wrap"]],
    [($: any) => $("wrap").replaceChild($("far"), $("in")), ["html", "body", "outer", "wrap"]]
  ] as const) {
    const { input, active, $ } = setup(html);
    input({ type: "pointerActive", target: $("b") });
    change($);
    expect(active()).toEqual(expected);
    expect($("b")?.matches("button:active") ?? false).toBe(false);
    input({ type: "pointerActive", target: null });
    expect(active()).toEqual([]);
  }
});

it("drops a pressed element when its shadow root's innerHTML replaces it", () => {
  const { input, active, $ } = setup("<div id=host></div>");
  const root = $("host").attachShadow({ mode: "closed" });
  root.innerHTML = "<button id=inner>x</button>";
  input({ type: "pointerActive", target: root.getElementById("inner")! });
  expect(active()).toEqual(["html", "body", "host"]);
  const inner = root.getElementById("inner")!;
  root.innerHTML = "y";
  expect(inner.matches("button:active")).toBe(false);
  expect(active()).toEqual(["html", "body", "host"]);
});

it("goes through a closed shadow root's slot", () => {
  const { input, $ } = setup("<div id=host><span id=light>x</span></div>");
  const root = $("host").attachShadow({ mode: "closed" });
  root.innerHTML = "<p id=inner><slot></slot></p>";
  input({ type: "pointerActive", target: $("light") });
  expect(root.getElementById("inner")!.matches("p:active")).toBe(true);
});

it("ends a press on a blurred button alone, keeping its ancestors", () => {
  // Chromium 158: a mousedown listener blurring the pressed button.
  const { input, active, $ } = setup("<div id=wrap><button id=b>B</button></div>");
  $("b").focus();
  input({ type: "pointerActive", target: $("b") });
  $("b").blur();
  expect(active()).toEqual(["html", "body", "wrap"]);
});

it("makes a button-like control alone active while Space is held", () => {
  const { input, active, $ } = setup(
    "<div id=wrap><button id=b>B</button><input id=t><input type=submit id=s>" +
      "<input type=checkbox id=c><details><summary id=sm>S</summary></details></div>"
  );
  expect(input({ type: "keyActive", target: $("t"), active: true })).toBe(false);
  expect(active()).toEqual([]);
  for (const id of ["b", "s", "c", "sm"]) {
    expect(input({ type: "keyActive", target: $(id), active: true })).toBe(true);
    expect(active()).toEqual([id]);
    input({ type: "keyActive", target: $(id), active: false });
    expect(active()).toEqual([]);
  }
});

it("ends Space's :active on blur for a button, checkbox or radio only", () => {
  const { input, active, $ } = setup(
    "<button id=b>B</button><input type=radio id=r><input type=submit id=s><summary id=sm tabindex=0>S</summary>"
  );
  for (const [id, kept] of [
    ["b", false],
    ["r", false],
    ["s", true],
    ["sm", true]
  ] as const) {
    $(id).focus();
    input({ type: "keyActive", target: $(id), active: true });
    $(id).blur();
    expect([id, active()]).toEqual([id, kept ? [id] : []]);
    input({ type: "keyActive", target: $(id), active: false });
  }
});

it("lets a press replace Space's :active, and a release clear both", () => {
  const { input, active, $ } = setup("<button id=b>B</button><div id=d>D</div>");
  input({ type: "keyActive", target: $("b"), active: true });
  input({ type: "pointerActive", target: $("d") });
  expect(active()).toEqual(["html", "body", "d"]);
  input({ type: "pointerActive", target: $("b") });
  input({ type: "keyActive", target: $("b"), active: true });
  expect(active()).toEqual(["html", "body", "b"]);
  input({ type: "pointerActive", target: null });
  expect(active()).toEqual([]);
});

it("keeps the hover chain independent of presses and script-dispatched events", () => {
  const { window, input, $, document } = setup(
    "<div id=wrap><label id=l for=c>L</label><button id=c>C</button></div>"
  );
  $("l").dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
  expect(document.querySelector("label:hover")).toBeNull();
  input({ type: "pointerHover", target: $("l") });
  expect(document.querySelector("div:hover > label:hover")).toBe($("l"));
  expect($("c").matches("button:hover")).toBe(true);
  input({ type: "pointerActive", target: $("c") });
  input({ type: "pointerHover", target: null });
  expect(document.querySelector("label:hover, button:hover, div:hover")).toBeNull();
  expect($("c").matches("button:active")).toBe(true);
  input({ type: "pointerActive", target: null });
});

it("follows a closed shadow root's slots and drops removed subtrees from :hover", () => {
  const { input, $ } = setup("<div id=host><span id=light>x</span></div>");
  const root = $("host").attachShadow({ mode: "closed" });
  root.innerHTML = "<p id=inner><slot></slot></p>";
  const inner = root.getElementById("inner")!;
  const light = $("light");
  input({ type: "pointerHover", target: light });
  expect(inner.matches("p:hover")).toBe(true);
  expect(light.matches("span:hover")).toBe(true);
  root.innerHTML = "";
  expect(inner.matches("p:hover")).toBe(false);
  expect($("host").matches("div:hover")).toBe(true);
  light.remove();
  expect(light.matches("span:hover")).toBe(false);
  input({ type: "pointerHover", target: null });
  expect($("host").matches("div:hover")).toBe(false);
});

it("removes a hovered label and its separate control independently", () => {
  // In Chromium 151 removing either element leaves the other hovered.
  for (const id of ["l", "c"]) {
    const { input, $ } = setup(
      "<div id=wrap><label id=l for=c>L</label></div><div id=other><button id=c>C</button></div>"
    );
    const label = $("l");
    const control = $("c");
    input({ type: "pointerHover", target: label });
    $(id).remove();
    expect(label.matches("label:hover")).toBe(id !== "l");
    expect(control.matches("button:hover")).toBe(id !== "c");
    if (id === "l") {
      input({ type: "pointerHover", target: control });
      expect($("other").matches("div:hover")).toBe(true);
      expect($("wrap").matches("div:hover")).toBe(false);
    }
    input({ type: "pointerHover", target: null });
  }
});
