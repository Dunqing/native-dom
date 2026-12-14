import { expect, it } from "vite-plus/test";
import { HTMLCanvasElement, Window } from "../index.js";

it("creates canvas elements with patchable drawing methods", async () => {
  const window = new Window();
  const canvas = window.document.createElement("canvas") as HTMLCanvasElement;

  canvas.width = 640;
  canvas.height = 480;

  expect(canvas).toBeInstanceOf(HTMLCanvasElement);
  expect(canvas.width).toBe(640);
  expect(canvas.height).toBe(480);
  const context = canvas.getContext("2d");
  expect(context).toBeInstanceOf(window.CanvasRenderingContext2D);
  expect(context?.canvas).toBe(canvas);
  expect(canvas.getContext("2d")).toBe(context);
  expect(canvas.getContext("webgl")).toBeNull();
  expect(context?.measureText("abc")).toBeInstanceOf(window.TextMetrics);
  expect(context?.measureText("abc").width).toBeGreaterThan(0);
  expect(context?.getLineDash()).toEqual([]);
  context?.setLineDash([4, 2]);
  expect(context?.getLineDash()).toEqual([4, 2]);
  context?.setLineDash([5]);
  expect(context?.getLineDash()).toEqual([5, 5]);
  context?.setLineDash([1, -1]);
  expect(context?.getLineDash()).toEqual([5, 5]);
  const imageData = context?.createImageData(2, 3);
  expect(imageData).toBeInstanceOf(window.ImageData);
  expect(imageData?.data).toHaveLength(24);
  expect(context?.getImageData(0, 0, 1, 2).height).toBe(2);
  expect(context?.createLinearGradient(0, 0, 1, 1)).toBeInstanceOf(window.CanvasGradient);
  expect(context?.createPattern(canvas, "repeat")).toBeInstanceOf(window.CanvasPattern);
  expect(canvas.toDataURL()).toMatch(/^data:image\/png;base64,iVBOR/);
  expect(canvas.captureStream().getVideoTracks()).toHaveLength(1);
  expect(Object.getOwnPropertyNames(window.HTMLCanvasElement.prototype)).toContain("oncontextlost");
  const contextEvents: string[] = [];
  canvas.oncontextlost = (event) => contextEvents.push(event.type);
  canvas.setAttribute("oncontextrestored", "this.dataset.restored = event.type");
  canvas.dispatchEvent(new window.Event("contextlost"));
  canvas.dispatchEvent(new window.Event("contextrestored"));
  expect(contextEvents).toEqual(["contextlost"]);
  expect(canvas.dataset.restored).toBe("contextrestored");

  canvas.setAttribute("width", "bad");
  canvas.setAttribute("height", "-1");
  expect(canvas.width).toBe(300);
  expect(canvas.height).toBe(150);

  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type));
  const jpeg = await encode("image/jpeg");
  expect(jpeg).toBeInstanceOf(window.Blob);
  expect(jpeg?.type).toBe("image/jpeg");
  expect(jpeg?.size).toBeGreaterThan(0);
  expect((await encode("text/plain"))?.type).toBe("image/png");

  canvas.width = 320.8;
  canvas.height = 240.2;
  const offscreen = canvas.transferControlToOffscreen();
  expect(offscreen).toBeInstanceOf(window.OffscreenCanvas);
  expect(offscreen.width).toBe(320);
  expect(offscreen.height).toBe(240);
  expect(offscreen.getContext("2d")).toBeInstanceOf(window.CanvasRenderingContext2D);
  expect(offscreen.getContext("webgl")).toBeNull();
  expect((await offscreen.convertToBlob({ type: "image/webp" })).type).toBe("image/webp");
  expect((await offscreen.convertToBlob({ type: "application/json" })).type).toBe("image/png");
  const imageBitmap = offscreen.transferToImageBitmap();
  expect(imageBitmap).toBeInstanceOf(window.ImageBitmap);
  expect(imageBitmap.width).toBe(320);
  expect(imageBitmap.height).toBe(240);
});

it("paints CSS colors, returns independent pixels, and clips readback at the canvas edge", () => {
  const window = new Window();
  const canvas = window.document.createElement("canvas") as HTMLCanvasElement;
  const context = canvas.getContext("2d")!;
  canvas.width = canvas.height = 1;
  context.fillStyle = "rgb(17, 34, 51)";
  context.fillRect(0, 0, 1, 1);
  const pixels = context.getImageData(1, 1, -1, -1);
  expect(pixels).toBeInstanceOf(window.ImageData);
  expect([...pixels.data]).toEqual([17, 34, 51, 255]);
  pixels.data[0] = 255;
  expect([...context.getImageData(-1, 0, 2, 1).data]).toEqual([0, 0, 0, 0, 17, 34, 51, 255]);
  context.clearRect(0, 0, 1, 1);
  expect([...context.getImageData(0, 0, 1, 1).data]).toEqual([0, 0, 0, 0]);
  context.putImageData(pixels, 0, 0);
  expect([...context.getImageData(0, 0, 1, 1).data]).toEqual([255, 34, 51, 255]);
  expect(() => context.getImageData(0, 0, 0, 1)).toThrow(
    expect.objectContaining({ name: "IndexSizeError" })
  );
  window.close();
});

it("resets the bitmap and drawing stack on dimension writes, preserving the context", () => {
  const window = new Window();
  const canvas = window.document.createElement("canvas") as HTMLCanvasElement;
  canvas.width = canvas.height = 2;
  const context = canvas.getContext("2d")!;
  for (const resize of [
    () => {
      canvas.width = 2;
    },
    () => canvas.setAttribute("height", "2"),
    () => canvas.removeAttribute("height"),
    () => canvas.setAttributeNS(null, "width", "4"),
    () => context.reset()
  ]) {
    context.fillStyle = "red";
    context.fillRect(0, 0, 1, 1);
    expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(255);
    context.translate(1, 1);
    context.save();
    resize();
    context.restore();
    expect(canvas.getContext("2d")).toBe(context);
    expect(context.getTransform().isIdentity).toBe(true);
    expect(context.fillStyle).toBe("#000000");
    expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(0);
  }
  canvas.width = 0;
  expect(canvas.toDataURL()).toBe("data:,");
  window.close();
});

it("strokes a transformed, dashed SVG path and preserves native-dom prototypes", () => {
  const window = new Window();
  const canvas = new window.OffscreenCanvas(50, 20);
  const context = canvas.getContext("2d")!;
  context.save();
  context.translate(0, 10);
  const matrix = context.getTransform();
  expect(matrix).toBeInstanceOf(window.DOMMatrix);
  expect(matrix.f).toBe(10);
  context.lineWidth = 2;
  context.setLineDash([20, 100]);
  const path = new window.Path2D("M 0 0 L 50 0");
  expect(Object.prototype.toString.call(path)).toBe("[object Path2D]");
  context.stroke(new window.Path2D(path));
  context.restore();
  expect(context.getTransform().f).toBe(0);
  expect(context.getImageData(18, 10, 1, 1).data[3]).toBe(255);
  expect(context.getImageData(21, 10, 1, 1).data[3]).toBe(0);
  canvas.height = 20;
  expect(context.getImageData(18, 10, 1, 1).data[3]).toBe(0);
  window.close();
});

it("keeps paints and drawing state local to each canvas", () => {
  const window = new Window();
  const canvas = new window.OffscreenCanvas(8, 8);
  const context = canvas.getContext("2d")!;
  const gradient = context.createLinearGradient(0, 0, 8, 8);
  gradient.addColorStop(0, "red");
  gradient.addColorStop(1, "red");
  context.fillStyle = gradient;
  context.save();
  context.fillStyle = "blue";
  context.restore();
  expect(context.fillStyle).toBe(gradient);
  const path = new window.Path2D();
  path.rect(0, 0, 8, 8);
  context.fill(path);
  const copy = new window.OffscreenCanvas(8, 8).getContext("2d")!;
  copy.drawImage(canvas, 0, 0);
  context.clearRect(0, 0, 8, 8);
  expect([...copy.getImageData(4, 4, 1, 1).data]).toEqual([255, 0, 0, 255]);
  expect(copy.fillStyle).toBe("#000000");
  window.close();
});

it("keeps the first alpha setting across bitmap replacement and bounds oversized reads", () => {
  const window = new Window();
  const canvas = window.document.createElement("canvas") as HTMLCanvasElement;
  const context = canvas.getContext("2d", { alpha: false })!;
  expect(canvas.getContext("2d", { alpha: true })).toBe(context);
  expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(255);
  canvas.width = 65536;
  expect(canvas.toDataURL()).toBe("data:,");
  expect(() => context.getImageData(0, 0, 65536, 1)).toThrow(RangeError);
  canvas.width = 1;
  expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(255);
  window.close();
});

it("leaves the first context options to the caller after reading blank sources", async () => {
  const window = new Window();
  const canvas = window.document.createElement("canvas") as HTMLCanvasElement;
  const offscreen = new window.OffscreenCanvas(4, 4);
  const target = new window.OffscreenCanvas(4, 4).getContext("2d")!;
  expect(canvas.toDataURL()).toMatch(/^data:image\/png;base64,iVBOR/);
  await expect(new Promise((resolve) => canvas.toBlob(resolve))).resolves.toBeInstanceOf(
    window.Blob
  );
  await expect(offscreen.convertToBlob()).rejects.toMatchObject({ name: "InvalidStateError" });
  for (const source of [canvas, offscreen]) {
    target.drawImage(source, 0, 0);
    target.createPattern(source, "repeat");
    const context = source.getContext("2d", { alpha: false })!;
    context.clearRect(0, 0, 1, 1);
    expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(255);
  }
  window.close();
});

it("validates encoding callbacks synchronously and rejects incomplete dirty rectangles", async () => {
  const window = new Window();
  const canvas = window.document.createElement("canvas") as HTMLCanvasElement;
  expect(() => Reflect.apply(canvas.toBlob, canvas, [null])).toThrow(TypeError);
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(1, 1);
  image.data.fill(255);
  expect(() => context.putImageData(image, 0, 0, 0, 0)).toThrow(TypeError);
  expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(0);
  canvas.width = 0;
  await expect(new Promise((resolve) => canvas.toBlob(resolve))).resolves.toBeNull();
  window.close();
});
