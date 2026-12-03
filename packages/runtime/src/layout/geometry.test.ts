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
  const mutableMatrix = new DOMMatrix(matrix);
  const rect = new DOMRect(null as unknown as number, null as unknown as number, 3, 4);
  const rectList = new DOMRectList(Symbol.for("illegalConstructor"), [rect]);

  expect(point).toBeInstanceOf(DOMPointReadOnly);
  expect(point.toJSON()).toEqual({ x: 1, y: 2, z: 3, w: 4 });
  point.x = 10;
  expect(point.x).toBe(10);
  expect(defaultPoint.toJSON()).toEqual({ x: 5, y: 0, z: 0, w: 1 });
  expect(matrix.transformPoint({ x: 10, y: 20 })).toEqual(new DOMPoint(75, 106, 0, 1));
  expect(new DOMPoint(10, 20).matrixTransform(matrix)).toEqual(new DOMPoint(75, 106, 0, 1));
  expect(new DOMPointReadOnly(1, 1).matrixTransform({ a: 2, d: 3, e: 1 })).toEqual(
    new DOMPoint(3, 3, 0, 1)
  );
  expect(new DOMPoint(1, 2).matrixTransform()).toEqual(new DOMPoint(1, 2, 0, 1));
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
  expect(rectList).toBeInstanceOf(Array);
  expect(rectList).toBeInstanceOf(DOMRectList);
  expect(rectList.item(0)).toBe(rect);
  expect(rectList.item(1)).toBeNull();
  expect(() => new DOMRectList()).toThrow(TypeError);
  expect(window.DOMPoint).toBe(DOMPoint);
  expect(window.DOMPointReadOnly).toBe(DOMPointReadOnly);
  expect(window.DOMMatrix).toBe(DOMMatrix);
  expect(window.DOMMatrixReadOnly).toBe(DOMMatrixReadOnly);
  expect(window.DOMRectList).toBe(DOMRectList);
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
