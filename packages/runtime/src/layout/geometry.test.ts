import { expect, it } from "vite-plus/test";
import {
  DOMMatrix,
  DOMMatrixReadOnly,
  DOMPoint,
  DOMPointReadOnly,
  DOMRect,
  DOMRectList,
  HTMLElement,
  Window
} from "../index.js";

// Layout off: all geometry is zero, as in jsdom (docs/design/defaults.md). Chromium gives
// the first box [8, 8, 120, 40] (body margin, padding); that needs layout: true.
it("keeps element geometry zero without layout", () => {
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style");
  style.textContent =
    ".sized { position: absolute; left: 9px; top: 13px; width: 144px; height: 55px; }";
  document.head.appendChild(style);
  document.body.innerHTML = `
      <div id="static" style="width:100px;height:20px;left:5px;top:7px;padding:10px">x</div>
      <div id="absolute" style="position:absolute;width:100px;height:20px;left:5px;top:7px;padding:10px;border:2px solid">x</div>
      <div id="sheet" class="sized" style="overflow:auto">x</div>`;

  for (const id of ["static", "absolute", "sheet"]) {
    const element = document.getElementById(id)! as HTMLElement;
    expect(element.getBoundingClientRect().toJSON()).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      right: 0,
      bottom: 0,
      left: 0
    });
    const rects = element.getClientRects();
    expect(rects).toBeInstanceOf(window.DOMRectList);
    expect(rects).toHaveLength(1);
    expect(rects.item(0)!.toJSON()).toEqual(element.getBoundingClientRect().toJSON());
    expect([
      element.offsetWidth,
      element.offsetHeight,
      element.offsetLeft,
      element.offsetTop,
      element.clientWidth,
      element.clientHeight,
      element.clientLeft,
      element.clientTop,
      element.scrollWidth,
      element.scrollHeight
    ]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  }
  // The root element's client area is still the viewport.
  expect(document.documentElement.clientWidth).toBe(window.innerWidth);
});

it("supports DOM geometry value objects", () => {
  const window = new Window();
  const point = new DOMPoint(1, 2, 3, 4);
  const defaultPoint = DOMPointReadOnly.fromPoint({ x: 5 });
  const matrix = new DOMMatrixReadOnly("matrix(1, 2, 3, 4, 5, 6)");
  // An object that isn't a sequence is converted to a string, its serialization.
  const mutableMatrix = new DOMMatrix(String(matrix));
  const rect = new DOMRect(null as unknown as number, null as unknown as number, 3, 4);
  const rectList = new DOMRectList(Symbol.for("illegalConstructor"), [rect]);

  expect(point).toBeInstanceOf(DOMPointReadOnly);
  expect(point.toJSON()).toEqual({ x: 1, y: 2, z: 3, w: 4 });
  point.x = 10;
  expect(point.x).toBe(10);
  expect(defaultPoint.toJSON()).toEqual({ x: 5, y: 0, z: 0, w: 1 });
  // The values are prototype accessors (no own properties), so compare their JSON.
  expect(matrix.transformPoint({ x: 10, y: 20 }).toJSON()).toEqual({ x: 75, y: 106, z: 0, w: 1 });
  expect(new DOMPoint(10, 20).matrixTransform(matrix).toJSON()).toEqual({
    x: 75,
    y: 106,
    z: 0,
    w: 1
  });
  expect(new DOMPointReadOnly(1, 1).matrixTransform({ a: 2, d: 3, e: 1 }).toJSON()).toEqual({
    x: 3,
    y: 3,
    z: 0,
    w: 1
  });
  expect(new DOMPoint(1, 2).matrixTransform().toJSON()).toEqual({ x: 1, y: 2, z: 0, w: 1 });
  expect(matrix.translate(10, 20).toString()).toBe("matrix(1, 2, 3, 4, 75, 106)");
  mutableMatrix.a = 10;
  expect(mutableMatrix.m11).toBe(10);
  expect(mutableMatrix.multiplySelf(new DOMMatrix([1, 0, 0, 1, 1, 2]))).toBe(mutableMatrix);
  expect(rect.toJSON()).toEqual({
    x: 0,
    y: 0,
    width: 3,
    height: 4,
    top: 0,
    right: 3,
    bottom: 4,
    left: 0
  });
  rect.width = 7;
  expect(rect.right).toBe(7);
  expect(Array.isArray(rectList)).toBe(false);
  expect(rectList).toBeInstanceOf(DOMRectList);
  expect([rectList.length, rectList[0], [...rectList]]).toEqual([1, rect, [rect]]);
  expect(rectList.item(0)).toBe(rect);
  expect(rectList.item(1)).toBeNull();
  expect(() => new DOMRectList()).toThrow(TypeError);
  expect(window.DOMPoint).toBe(DOMPoint);
  expect(window.DOMPointReadOnly).toBe(DOMPointReadOnly);
  expect(window.DOMMatrix).toBe(DOMMatrix);
  expect(window.DOMMatrixReadOnly).toBe(DOMMatrixReadOnly);
  expect(window.DOMRectList).toBe(DOMRectList);
});

// Values checked against Chromium 158.
it("follows Chromium's geometry interfaces", () => {
  const window = new Window();
  const { DOMQuad, DOMRectReadOnly } = window;
  // Edges allow for negative sizes, and the values are prototype accessors.
  const rect = new DOMRect(10, 20, -5, -8);
  expect([rect.left, rect.right, rect.top, rect.bottom]).toEqual([5, 10, 12, 20]);
  expect(Object.keys(rect)).toEqual([]);
  expect(typeof Object.getOwnPropertyDescriptor(DOMRectReadOnly.prototype, "x")?.set).toBe(
    "undefined"
  );
  const readOnly = new DOMRectReadOnly(1, 2, 3, 4);
  expect(() => {
    "use strict";
    (readOnly as { x: number }).x = 5;
  }).toThrow(TypeError);
  expect(() => DOMRect.fromRect(5 as never)).toThrow(TypeError);
  const quad = new DOMQuad({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 });
  expect(quad.getBounds().toJSON()).toMatchObject({ x: 0, y: 0, width: 10, height: 5 });
  expect(DOMQuad.fromRect({ x: 1, y: 2, width: 3, height: 4 }).p3.toJSON()).toEqual({
    x: 4,
    y: 6,
    z: 0,
    w: 1
  });

  // DOMMatrix: exact quarter turns, no rounding, a single skew(), both scale() factors.
  expect(new DOMMatrix().rotate(90).toString()).toBe("matrix(0, 1, -1, 0, 0, 0)");
  expect(new DOMMatrix().rotate(30).a).toBe(Math.cos(Math.PI / 6));
  expect(new DOMMatrix("skew(10deg, 20deg)").toString()).toBe(
    "matrix(1, 0.36397023426620234, 0.17632698070846498, 1, 0, 0)"
  );
  expect(new DOMMatrix("scale(1, 3)").toString()).toBe("matrix(1, 0, 0, 3, 0, 0)");
  expect(new DOMMatrix("translate(1cm, 1in)").e).toBe(Math.fround(96 / 2.54));
  expect(new DOMMatrix("translate(calc(1px + 2px))").e).toBe(3);
  for (const bad of ["translate(1em)", "foo(1)", "translate(10, 20)", "translate(1px 2px)"]) {
    expect(() => new DOMMatrix(bad)).toThrow(window.DOMException);
  }
  // is2D is stored, not derived from the values.
  expect(new DOMMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]).is2D).toBe(false);
  expect(new DOMMatrix("translateZ(0)").is2D).toBe(false);
  const matrix = new DOMMatrix();
  matrix.m33 = 2;
  matrix.m33 = 1;
  expect(matrix.is2D).toBe(false);
  expect(new DOMMatrix().scale(1, 1, 1, 0, 0, 5).is2D).toBe(false);
  expect(new DOMMatrix().rotateAxisAngle(1, 0, 0, 0).is2D).toBe(false);
  expect(DOMMatrix.fromMatrix({ is2D: false }).is2D).toBe(false);
  expect(() => DOMMatrix.fromMatrix({ a: 1, m11: 2 })).toThrow(TypeError);
  expect(() => DOMMatrix.fromMatrix({ m13: 1, is2D: true })).toThrow(TypeError);
  expect(() => new DOMPoint().matrixTransform({ a: 1, m11: 2 })).toThrow(TypeError);
  expect(() => new DOMMatrix([1, 0, 0, 1, 0, Number.NaN]).toString()).toThrow(window.DOMException);
  expect(new DOMMatrixReadOnly().translate(1)).toBeInstanceOf(DOMMatrix);
  expect(new DOMMatrix([1, 2, 3, 4, 5, 6]).multiply().toString()).toBe("matrix(1, 2, 3, 4, 5, 6)");
  expect(new DOMMatrix([1, 2, 3, 4, 5, 6]).preMultiplySelf({ a: 2 }).toString()).toBe(
    "matrix(2, 2, 6, 4, 10, 6)"
  );
  expect(Object.keys(new DOMMatrix().toJSON()).slice(0, 7)).toEqual([
    "a",
    "b",
    "c",
    "d",
    "e",
    "f",
    "m11"
  ]);
  expect(Object.getOwnPropertySymbols(new DOMMatrix())).toEqual([]);
  expect((window as unknown as { WebKitCSSMatrix: unknown }).WebKitCSSMatrix).toBe(DOMMatrix);
});

it("sizes the root element's client area to the viewport", () => {
  const window = new Window();
  const root = window.document.documentElement;
  // Chromium reports the viewport for the root and keeps the visual viewport equal.
  expect([root.clientWidth, root.clientHeight]).toEqual([window.innerWidth, window.innerHeight]);
  window.resizeTo(640, 480);
  expect([root.clientWidth, root.clientHeight]).toEqual([640, 480]);
  expect([window.visualViewport.width, window.visualViewport.height]).toEqual([640, 480]);
});
