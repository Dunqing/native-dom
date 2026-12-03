import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

it("wraps parser-created SVG elements with SVG classes", () => {
  const window = new Window();

  window.document.body.innerHTML = `<svg><g><path></path><unknown></unknown></g></svg>`;

  const svg = window.document.querySelector("svg");
  const path = window.document.querySelector("path");
  const unknown = window.document.querySelector("unknown");

  expect(svg?.constructor.name).toBe("SVGSVGElement");
  expect(svg?.namespaceURI).toBe("http://www.w3.org/2000/svg");
  expect(path?.constructor.name).toBe("SVGPathElement");
  expect(unknown?.constructor.name).toBe("SVGElement");
});
