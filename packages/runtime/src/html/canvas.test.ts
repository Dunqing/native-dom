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
  expect(context?.measureText("abc").width).toBe(30);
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
  expect(canvas.toDataURL()).toBe("data:image/png;base64,");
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

  const blobs: Blob[] = [];
  canvas.toBlob((value) => {
    if (value) {
      blobs.push(value);
    }
  }, "image/jpeg");
  expect(blobs[0]).toBeInstanceOf(window.Blob);
  expect(blobs[0].type).toBe("image/jpeg");

  canvas.toBlob((value) => {
    if (value) {
      blobs.push(value);
    }
  }, "text/plain");
  expect(blobs[1].type).toBe("image/png");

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
