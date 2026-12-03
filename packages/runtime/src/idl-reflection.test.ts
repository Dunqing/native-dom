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
