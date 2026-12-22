import { createRequire } from "node:module";
import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

// This file runs in a fresh worker. Importing the public entry in a fixture
// before the first draw would hide an eager system-font scan.
it("creates empty paths without loading skia", () => {
  const require = createRequire(import.meta.url);
  const binding = require.resolve("@napi-rs/canvas/js-binding.js");
  const window = new Window();
  try {
    // @rc-component/qrcode's feature check at import.
    const empty = new window.Path2D();
    empty.addPath(new window.Path2D());
    const copy = new window.Path2D(empty);
    const { addPath } = window.Path2D.prototype;
    expect(() => addPath.call({}, new window.Path2D())).toThrow(TypeError);
    expect(() => empty.addPath({} as never)).toThrow(TypeError);
    expect(require.cache[binding]).toBeUndefined();

    copy.addPath(new window.Path2D("M 0 0 h 4 v 4 h -4 z"));
    const context = new window.OffscreenCanvas(8, 8).getContext("2d")!;
    context.fill(copy);
    context.fill(empty);
    expect([...context.getImageData(2, 2, 1, 1).data]).toEqual([0, 0, 0, 255]);
    expect([...context.getImageData(6, 6, 1, 1).data]).toEqual([0, 0, 0, 0]);
  } finally {
    window.close();
  }
});

it("draws paths before loading fonts and keeps the bitmap when text loads the public entry", () => {
  const require = createRequire(import.meta.url);
  const entry = require.resolve("@napi-rs/canvas");
  const window = new Window();
  try {
    const canvas = new window.OffscreenCanvas(64, 32);
    const context = canvas.getContext("2d")!;
    const path = new window.Path2D("M 0 0 h 5 v 5 h -5 z");
    context.fillStyle = "red";
    context.translate(1, 1);
    context.fill(path);
    context.save();
    context.fillStyle = "blue";
    expect([...context.getImageData(2, 2, 1, 1).data]).toEqual([255, 0, 0, 255]);
    const checkOverloads = () => {
      const source = new window.OffscreenCanvas(1, 1);
      const gradient = context.createLinearGradient(0, 0, 1, 1);
      expect(() => Reflect.apply(context.drawImage, context, [source, 0, undefined])).not.toThrow();
      expect(() => Reflect.apply(context.createPattern, context, [source, undefined])).toThrow(
        expect.objectContaining({ name: "SyntaxError" })
      );
      expect(() => Reflect.apply(gradient.addColorStop, gradient, [0, undefined])).toThrow(
        expect.objectContaining({ name: "SyntaxError" })
      );
    };
    checkOverloads();
    expect(require.cache[entry]).toBeUndefined();

    expect(context.measureText("hello").width).toBeGreaterThan(0);
    expect(require.cache[entry]?.loaded).toBe(true);
    checkOverloads();
    expect(canvas.getContext("2d")).toBe(context);
    expect(context.getTransform().e).toBe(1);
    expect([...context.getImageData(2, 2, 1, 1).data]).toEqual([255, 0, 0, 255]);
    context.translate(8, 0);
    context.fill(path);
    expect([...context.getImageData(10, 2, 1, 1).data]).toEqual([0, 0, 255, 255]);
    context.restore();
    expect(context.fillStyle).toBe("#ff0000");
    context.fillText("hello", 10, 22);
    expect(context.getImageData(10, 10, 52, 20).data.some((value) => value > 0)).toBe(true);
  } finally {
    window.close();
  }
});
