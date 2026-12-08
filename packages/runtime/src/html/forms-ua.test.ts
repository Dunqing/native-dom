import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import {
  type Element,
  type HTMLElement,
  type HTMLInputElement,
  type HTMLSelectElement,
  Window
} from "../index.js";
import { PSEUDOS, probeFormStates, pseudoHtml, validityHtml } from "./forms-ua.fixture.js";

// Chromium 158's answers to probeFormStates, per probe list: [pseudo-classes, properties].
const chromium = JSON.parse(
  readFileSync(new URL("./forms-ua.chromium.json", import.meta.url), "utf8")
) as Record<"pseudo" | "validity", Record<string, [string, string]>>;

// Rows that differ from Chromium for a recorded reason: of two parsed `<option selected>`
// Chromium selects the most recently inserted (the second); native-dom, without the
// insertion steps, the first (select-options.ts, selectedIndexOfSingleSelect).
const KNOWN_DIFFERENCES = new Set([
  "select>option[selected] 1",
  "select>option[selected] 2",
  "<select required><option value='' selected>p</option><option selected value=a>q</option></select>",
  "<select required><option selected value=a>q</option><option value='' selected>p</option></select>"
]);

// The three places that answer a form state (the stylesheet's element state, matches()
// and the runtime's properties) agree with each other and with Chromium 158, for the t251
// audit's 481 elements and 341 controls.
describe.each(["pseudo", "validity"] as const)("form states of the %s probe list", (list) => {
  it("match Chromium 158 in the stylesheet, matches() and the runtime properties", () => {
    const window = new Window({
      html: list === "pseudo" ? pseudoHtml : validityHtml,
      url: "http://localhost:3000/"
    });
    const native = probeFormStates(window.document, window, PSEUDOS);
    const differences: string[] = [];
    for (const [key, [pseudos, properties]] of Object.entries(chromium[list])) {
      if (KNOWN_DIFFERENCES.has(key)) {
        continue;
      }
      const found = native[key];
      if (!found) {
        differences.push(`${key}: missing`);
        continue;
      }
      if (found.s !== pseudos) differences.push(`${key} stylesheet: ${found.s} | ${pseudos}`);
      if (found.m !== pseudos) differences.push(`${key} matches(): ${found.m} | ${pseudos}`);
      if (found.p !== properties) differences.push(`${key} properties: ${found.p} | ${properties}`);
    }
    window.close();
    expect(differences).toEqual([]);
  });
});

function styled(window: Window, rule: string, root?: { append(node: unknown): void }) {
  const style = window.document.createElement("style");
  style.textContent = `${rule} { --hit: 1 }`;
  // A document's sheets don't reach a shadow tree: its own sheet goes in it.
  (root ?? window.document.head).append(style);
  return (element: Element) =>
    window.getComputedStyle(element).getPropertyValue("--hit").trim() === "1";
}

describe("stylesheet :target", () => {
  it("follows fragment changes, as matches() does", () => {
    const window = new Window({
      html: `<div id=a></div><div id=b></div>`,
      url: "http://localhost:3000/"
    });
    const { document } = window;
    const target = styled(window, ":target");
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    expect(target(a)).toBe(false);
    window.location.hash = "#a";
    expect([target(a), a.matches(":target"), target(b)]).toEqual([true, true, false]);
    window.location.hash = "#b";
    expect([target(a), target(b), b.matches(":target")]).toEqual([false, true, true]);
    window.close();
  });
});

describe("option:checked", () => {
  // Measured in Chromium 158: the stylesheet, matches(), querySelector and the runtime's
  // selectedness name the same option.
  it.each([
    ["<option disabled>x<option>y", 1],
    ["<optgroup disabled><option>x</optgroup><option>y", 1],
    ["<option>x<option>y", 0]
  ])("one option for %s", (options, index) => {
    const window = new Window({ html: `<select>${options}</select>` });
    const { document } = window;
    const checked = styled(window, "option:checked");
    const select = document.querySelector("select") as HTMLSelectElement;
    const all = [...select.options!];
    expect(select.selectedIndex).toBe(index);
    expect(all.map((o) => o.selected)).toEqual(all.map((_, i) => i === index));
    expect(all.map((o) => o.matches(":checked"))).toEqual(all.map((_, i) => i === index));
    expect(all.map(checked)).toEqual(all.map((_, i) => i === index));
    expect(document.querySelector("option:checked")).toBe(all[index]);
    window.close();
  });

  it("checks the first option of a disabled select, and none of a list box", () => {
    const window = new Window({
      html: `<select id=d disabled><option>x<option>y</select><select id=l size=3><option>x</select>`
    });
    const { document } = window;
    const checked = styled(window, "option:checked");
    const [first, second, listed] = document.querySelectorAll("option");
    expect([checked(first!), first!.matches(":checked"), second!.matches(":checked")]).toEqual([
      true,
      true,
      false
    ]);
    expect([checked(listed!), listed!.matches(":checked")]).toEqual([false, false]);
    expect(document.querySelectorAll("option:checked").length).toBe(1);
    window.close();
  });

  it("follows the runtime when the selected option is removed", () => {
    const window = new Window({
      html: `<select><option value=x>x<option value=a>a</select>`
    });
    const { document } = window;
    const checked = styled(window, "option:checked");
    const select = document.querySelector("select") as HTMLSelectElement;
    select.value = "a";
    select.options![1]!.remove();
    const first = select.options![0]!;
    expect([first.selected, first.matches(":checked"), checked(first)]).toEqual([true, true, true]);
    window.close();
  });

  it("matches a lone, datalist or select > div option by its own selectedness", () => {
    const window = new Window({
      html: `<option id=lone selected></option><datalist><option id=dl selected></option></datalist><select><div><option id=div></option></div></select>`
    });
    const { document } = window;
    const checked = styled(window, ":checked");
    for (const id of ["lone", "dl", "div"]) {
      const option = document.getElementById(id)!;
      expect([id, checked(option), option.matches(":checked")]).toEqual([id, true, true]);
    }
    window.close();
  });
});

describe("constraint validation edge cases (Chromium 158)", () => {
  it("bars an image input and decides willValidate in native-core", () => {
    const window = new Window({
      html: `<input type=image id=i><input type=checkbox readonly required id=c>`
    });
    const { document } = window;
    const image = document.getElementById("i") as HTMLInputElement;
    const checkbox = document.getElementById("c") as HTMLInputElement;
    expect(image.willValidate).toBe(false);
    expect([checkbox.willValidate, checkbox.matches(":invalid")]).toEqual([false, false]);
    window.close();
  });

  it("resolves form=ID inside a shadow tree", () => {
    const window = new Window({ html: `<div id=host></div>` });
    const { document } = window;
    const root = document.getElementById("host")!.attachShadow({ mode: "open" });
    root.innerHTML = `<form id=f></form><input id=i form=f required><button id=b form=f></button>`;
    const invalid = styled(window, "form:invalid", root);
    const form = root.getElementById("f")!;
    expect([form.matches(":invalid"), invalid(form)]).toEqual([true, true]);
    expect(root.getElementById("b")!.matches(":default")).toBe(true);
    window.close();
  });

  it("makes a submit button before its form, by form=ID, the default button", () => {
    const window = new Window({
      html: `<button id=outer form=f></button><form id=f><button id=inner></button></form>`
    });
    const { document } = window;
    expect(document.getElementById("outer")!.matches(":default")).toBe(true);
    expect(document.getElementById("inner")!.matches(":default")).toBe(false);
    window.close();
  });
});

describe("designMode", () => {
  it("makes every element of the document editable", () => {
    const window = new Window({
      html: `<div contenteditable=false id=f><span id=s></span></div><select id=sel></select>`
    });
    const { document } = window;
    const readWrite = styled(window, ":read-write");
    const off = document.getElementById("f") as HTMLElement;
    expect(document.designMode).toBe("off");
    expect(document.getElementById("sel")!.matches(":read-write")).toBe(false);
    document.designMode = "On";
    expect(document.designMode).toBe("on");
    expect([off.isContentEditable, off.matches(":read-write"), readWrite(off)]).toEqual([
      true,
      true,
      true
    ]);
    expect(document.body.isContentEditable).toBe(true);
    expect(document.createElement("div").isContentEditable).toBe(false);
    document.designMode = "bogus";
    expect(document.designMode).toBe("on");
    document.designMode = "off";
    expect([off.isContentEditable, readWrite(off)]).toEqual([false, false]);
    window.close();
  });
});
