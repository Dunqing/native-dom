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

it("exposes SVG attributes as accessors and methods as writable properties", () => {
  const window = new Window();
  try {
    const rect = window.SVGRectElement.prototype;
    expect(Object.getOwnPropertyDescriptor(rect, "x")).toEqual({
      configurable: true,
      enumerable: true,
      get: expect.any(Function),
      set: undefined
    });
    expect(Object.getOwnPropertyDescriptor(window.SVGGraphicsElement.prototype, "getBBox")).toEqual(
      {
        configurable: true,
        enumerable: true,
        writable: true,
        value: expect.any(Function)
      }
    );
  } finally {
    window.close();
  }
});

it("exposes the same read-only SVG constants on the interface and its prototype", () => {
  const window = new Window();
  try {
    const blend = window.SVGFEBlendElement;
    for (const target of [blend, blend.prototype]) {
      expect(Object.getOwnPropertyDescriptor(target, "SVG_FEBLEND_MODE_NORMAL")).toEqual({
        configurable: false,
        enumerable: true,
        writable: false,
        value: 1
      });
    }
  } finally {
    window.close();
  }
});
