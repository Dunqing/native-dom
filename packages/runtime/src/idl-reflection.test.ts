import { expect, it } from "vite-plus/test";
import { HTMLCanvasElement, HTMLInputElement, Window } from "./index.js";

it("reflects IDL attributes without the overridable attribute methods", () => {
  const window = new Window();
  const { document } = window;
  // As node-canvas stand-ins do, remove the methods from the instance.
  const canvas = document.createElement("canvas") as unknown as HTMLCanvasElement;
  Object.defineProperty(canvas, "setAttribute", { value: undefined });
  Object.defineProperty(canvas, "getAttribute", { value: undefined });
  canvas.width = 40;
  canvas.height = 20;
  expect([canvas.width, canvas.height]).toEqual([40, 20]);

  // A spy on setAttribute does not see reflected writes, as in browsers.
  const input = document.createElement("input") as unknown as HTMLInputElement;
  const calls: string[] = [];
  const setAttribute = input.setAttribute.bind(input);
  input.setAttribute = (name: string, value: string) => {
    calls.push(name);
    setAttribute(name, value);
  };
  input.id = "field";
  input.disabled = true;
  input.placeholder = "Name";
  expect(calls).toEqual([]);
  expect(input.outerHTML).toBe('<input id="field" disabled="" placeholder="Name">');
});

it("reflects the hidden until-found keyword without rewriting the content attribute", () => {
  const { document } = new Window();
  const box = document.createElement("div");
  expect(box.hidden).toBe(false);
  box.setAttribute("hidden", "UNTIL-found");
  expect(box.hidden).toBe("until-found");
  expect(box.getAttribute("hidden")).toBe("UNTIL-found");
  box.hidden = "Until-Found";
  expect(box.outerHTML).toBe('<div hidden="until-found"></div>');
  for (const value of ["", "false", " until-found", "until-found "]) {
    box.setAttribute("hidden", value);
    expect(box.hidden).toBe(true);
  }
});

it("converts the hidden property before mutating the attribute", () => {
  const { document } = new Window();
  const box = document.createElement("div");
  for (const value of [true, -1, Infinity, "false", "0", " until-found"]) {
    box.hidden = value;
    expect(box.getAttribute("hidden")).toBe("");
  }
  for (const value of [false, 0, NaN, null, undefined, ""]) {
    box.hidden = "until-found";
    box.hidden = value;
    expect(box.hasAttribute("hidden")).toBe(false);
  }
  Reflect.set(box, "hidden", { toString: () => "UNTIL-FOUND" });
  expect(() => Reflect.set(box, "hidden", Symbol())).toThrow(TypeError);
  expect(box.getAttribute("hidden")).toBe("until-found");
});
