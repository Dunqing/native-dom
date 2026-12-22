import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import {
  type HTMLImageElement,
  type HTMLInputElement,
  type HTMLTemplateElement,
  Window
} from "../index.js";
import { imageLoadingOption, type WindowOptions } from "../window-options.js";
import { abortImageLoads } from "./image-loading.js";
import { imageSize, needMoreBytes } from "./image-size.js";

// A window that loads images, as browser mode creates.
function loadingWindow(options: WindowOptions = {}): Window {
  return new Window({ ...options, [imageLoadingOption]: true } as WindowOptions);
}

// 1x1 PNG
const png1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function pngBytes(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

function events(image: HTMLImageElement): Promise<string> {
  return new Promise((resolve) => {
    image.addEventListener("load", () => resolve("load"));
    image.addEventListener("error", () => resolve("error"));
  });
}

let server: Server;
let origin = "";
let requests = 0;

beforeAll(async () => {
  server = createServer((request, response) => {
    requests++;
    const path = request.url?.split("?")[0];
    if (path === "/wide.png") {
      response.writeHead(200, { "content-type": "image/png" });
      // A large body: the read stops after the header.
      response.write(pngBytes(40, 30));
      response.end(Buffer.alloc(1 << 20));
      return;
    }
    if (path === "/missing.png") {
      response.writeHead(404, { "content-type": "image/png" });
      response.end(pngBytes(1, 1));
      return;
    }
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("not an image");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
});

it("completes an img without a source and fires nothing (Chromium)", async () => {
  const window = loadingWindow();
  window.document.body.innerHTML = "<img>";
  const image = window.document.querySelector("img") as HTMLImageElement;
  expect([image.complete, image.naturalWidth, image.currentSrc]).toEqual([true, 0, ""]);
  await expect(image.decode()).rejects.toMatchObject({ name: "EncodingError" });
  window.close();
});

it("loads a data: URL in a task, as Chromium does", async () => {
  const window = loadingWindow();
  const image = window.document.createElement("img") as HTMLImageElement;
  const log: unknown[] = [image.complete];
  const event = events(image);
  image.src = png1;
  log.push(image.complete, image.naturalWidth);
  expect(log).toEqual([true, false, 0]);
  expect(await event).toBe("load");
  expect([image.complete, image.naturalWidth, image.naturalHeight, image.currentSrc]).toEqual([
    true,
    1,
    1,
    png1
  ]);
  // Without width and height attributes, width and height are the natural size.
  expect([image.width, image.height]).toEqual([1, 1]);
  window.close();
});

it("resolves decode() of new Image() with the natural size", async () => {
  const window = loadingWindow();
  const image = new window.Image();
  image.src = png1;
  await image.decode();
  expect(image.naturalWidth).toBe(1);
  window.close();
});

it("makes a loaded URL available at once to later images", async () => {
  const window = loadingWindow();
  const first = new window.Image();
  first.src = png1;
  expect(await events(first)).toBe("load");
  const second = new window.Image();
  second.src = png1;
  // The list of available images: complete before the load event, which still follows.
  expect([second.complete, second.naturalWidth]).toEqual([true, 1]);
  expect(await events(second)).toBe("load");
  window.close();
});

it("fires error for an empty src, an unreachable host and an undecodable body", async () => {
  const window = loadingWindow();
  const invalid = new window.Image();
  const invalidEvent = events(invalid);
  invalid.src = "data:image/png;base64,base64data";
  expect(await invalidEvent).toBe("error");

  const empty = new window.Image();
  const emptyEvent = events(empty);
  empty.src = "";
  expect(await emptyEvent).toBe("error");
  expect(empty.complete).toBe(true);

  const unreachable = new window.Image();
  const unreachableEvent = events(unreachable);
  unreachable.src = "http://127.0.0.1:9/x.png";
  expect(await unreachableEvent).toBe("error");
  expect([unreachable.complete, unreachable.naturalWidth]).toEqual([true, 0]);

  const text = new window.Image();
  const textEvent = events(text);
  text.src = `${origin}/text`;
  const decoded = text.decode();
  expect(await textEvent).toBe("error");
  await expect(decoded).rejects.toMatchObject({ name: "EncodingError" });
  window.close();
});

it("loads http images through the window's fetch, reading only the header", async () => {
  const window = loadingWindow({ url: `${origin}/page.html` });
  const image = new window.Image();
  const event = events(image);
  image.src = "/wide.png";
  expect(await event).toBe("load");
  expect([image.naturalWidth, image.naturalHeight, image.currentSrc]).toEqual([
    40,
    30,
    `${origin}/wide.png`
  ]);

  // An HTTP error status is an error, whatever the body (Chromium).
  const missing = new window.Image();
  const missingEvent = events(missing);
  missing.src = "/missing.png";
  expect(await missingEvent).toBe("error");
  window.close();
});

it("loads only the last of several source changes in one script", async () => {
  const window = loadingWindow({ url: `${origin}/page.html` });
  const before = requests;
  const image = new window.Image();
  const event = events(image);
  image.src = "/text";
  image.srcset = "/wide.png 2x";
  image.src = "/wide.png?1x";
  expect(await event).toBe("load");
  expect(requests - before).toBe(1);
  // devicePixelRatio 1: the 1x src wins over the 2x candidate.
  expect(image.currentSrc).toBe(`${origin}/wide.png?1x`);
  window.close();
});

it("divides the natural size by the selected srcset density", async () => {
  const window = loadingWindow({ url: `${origin}/page.html` });
  const image = new window.Image();
  const event = events(image);
  image.srcset = "/wide.png 2x";
  expect(await event).toBe("load");
  expect([image.naturalWidth, image.naturalHeight]).toEqual([20, 15]);
  window.close();
});

it("loads images the parser creates, and none in documents without a browsing context", async () => {
  const window = loadingWindow();
  const container = window.document.createElement("div");
  const loaded = new Promise<string>((resolve) => {
    container.addEventListener("load", () => resolve("load"), true);
  });
  container.innerHTML = `<img src="${png1}">`;
  expect(await loaded).toBe("load");

  const template = window.document.createElement("template") as HTMLTemplateElement;
  template.innerHTML = `<img src="${png1}">`;
  const inert = template.content.querySelector("img") as HTMLImageElement;
  expect([inert.complete, inert.currentSrc]).toEqual([false, ""]);
  window.close();
});

it("loads images that insertAdjacentHTML and outerHTML parse", async () => {
  const window = loadingWindow();
  const container = window.document.createElement("div");
  window.document.body.append(container);
  const events: string[] = [];
  container.addEventListener("load", () => events.push("load"), true);
  container.insertAdjacentHTML("beforeend", `<img src="${png1}">`);
  const span = window.document.createElement("span");
  container.append(span);
  span.outerHTML = `<img src="${png1}">`;
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(events).toEqual(["load", "load"]);
  window.close();
});

it("loads file: images into file: documents only", async () => {
  const directory = mkdtempSync(join(tmpdir(), "native-dom-img-"));
  const path = join(directory, "a.png");
  writeFileSync(path, pngBytes(7, 9));
  const fileWindow = loadingWindow({ url: pathToFileURL(join(directory, "page.html")).href });
  const image = new fileWindow.Image();
  const event = events(image);
  image.src = "a.png";
  expect(await event).toBe("load");
  expect([image.naturalWidth, image.naturalHeight]).toEqual([7, 9]);
  fileWindow.close();

  const httpWindow = loadingWindow({ url: `${origin}/page.html` });
  const blocked = new httpWindow.Image();
  const blockedEvent = events(blocked);
  blocked.src = pathToFileURL(path).href;
  expect(await blockedEvent).toBe("error");
  httpWindow.close();
});

it("fires no events after the window closes", async () => {
  const window = loadingWindow();
  const image = new window.Image();
  let fired = false;
  image.addEventListener("load", () => {
    fired = true;
  });
  image.src = png1;
  window.close();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fired).toBe(false);
});

it("loads data: and blob: sources without the switch, as Chromium does", async () => {
  const window = new Window("", "http://localhost/");
  const image = new window.Image();
  const event = events(image);
  image.src = png1;
  expect([image.complete, image.naturalWidth]).toEqual([false, 0]);
  expect(await event).toBe("load");
  expect([image.complete, image.naturalWidth, image.naturalHeight]).toEqual([true, 1, 1]);

  // An undecodable data: URL fires error and rejects decode() (Chromium 158).
  const broken = new window.Image();
  const brokenEvent = events(broken);
  broken.src = "data:image/png;base64,AAAA";
  const decoded = broken.decode();
  expect(await brokenEvent).toBe("error");
  await expect(decoded).rejects.toMatchObject({ name: "EncodingError" });
  expect([broken.complete, broken.naturalWidth]).toEqual([true, 0]);

  // An uploaded File shown through an object URL.
  const file = new window.File([pngBytes(4, 3)], "a.png", { type: "image/png" });
  const uploaded = window.document.createElement("img") as HTMLImageElement;
  const uploadedEvent = events(uploaded);
  uploaded.src = window.URL.createObjectURL(file);
  expect(await uploadedEvent).toBe("load");
  expect([uploaded.naturalWidth, uploaded.naturalHeight]).toEqual([4, 3]);

  // Revoking the URL once loaded, as upload previews do, keeps the image.
  const preview = new window.Image();
  const previewUrl = window.URL.createObjectURL(file);
  preview.addEventListener("load", () => window.URL.revokeObjectURL(previewUrl));
  const previewEvent = events(preview);
  preview.src = previewUrl;
  expect(await previewEvent).toBe("load");
  expect([preview.complete, preview.naturalWidth]).toEqual([true, 4]);
  preview.crossOrigin = "anonymous";
  expect([preview.complete, preview.naturalWidth]).toEqual([true, 4]);

  // The object is resolved when src is set: revoking the URL at once still loads (Chromium).
  const early = new window.Image();
  const earlyEvent = events(early);
  early.src = window.URL.createObjectURL(file);
  window.URL.revokeObjectURL(early.src);
  expect(await earlyEvent).toBe("load");

  // Images the parser creates.
  window.document.body.innerHTML = `<img src="${png1}">`;
  const parsed = window.document.querySelector("img") as HTMLImageElement;
  expect(await events(parsed)).toBe("load");
  window.close();
});

it("reads blob: URLs in process, and a revoked one is an error (Chromium)", async () => {
  const window = loadingWindow();
  const file = new window.File([pngBytes(2, 5)], "a.png", { type: "image/png" });
  const image = new window.Image();
  const event = events(image);
  image.src = window.URL.createObjectURL(file);
  expect(await event).toBe("load");
  expect([image.naturalWidth, image.naturalHeight]).toEqual([2, 5]);
  const revoked = window.URL.createObjectURL(file);
  window.URL.revokeObjectURL(revoked);
  const missing = new window.Image();
  const missingEvent = events(missing);
  missing.src = revoked;
  expect(await missingEvent).toBe("error");
  window.close();
});

it("fires nothing for loads in flight when the window is reset", async () => {
  const window = new Window("", "http://localhost/");
  const image = new window.Image();
  let fired = false;
  image.addEventListener("load", () => {
    fired = true;
  });
  image.src = png1;
  await Promise.resolve();
  abortImageLoads(window.document);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fired).toBe(false);
  window.close();
});

it("keeps other sources inert without the switch, as jsdom and happy-dom", async () => {
  const window = new Window("", "http://localhost/");
  const before = requests;
  const image = new window.Image();
  let fired = false;
  image.addEventListener("load", () => {
    fired = true;
  });
  image.addEventListener("error", () => {
    fired = true;
  });
  image.src = "";
  image.src = `${origin}/a.png`;
  expect([image.complete, image.naturalWidth, image.currentSrc]).toEqual([
    false,
    0,
    `${origin}/a.png`
  ]);
  await image.decode();
  // A data: load in flight ends when the source becomes inert.
  image.src = png1;
  const decoded = image.decode();
  image.src = "/b.png";
  await expect(decoded).rejects.toMatchObject({ name: "EncodingError" });
  image.src = png1;
  image.srcset = `${png1} 1x`;
  // A blob: URL the host doesn't know (a mocked URL.createObjectURL, as jsdom suites use,
  // or a revoked URL) stays inert rather than firing error.
  const mocked = new window.Image();
  mocked.addEventListener("error", () => {
    fired = true;
  });
  mocked.src = "blob:mock-url";
  const revoked = window.URL.createObjectURL(new window.Blob([]));
  window.URL.revokeObjectURL(revoked);
  mocked.src = revoked;
  expect([mocked.complete, mocked.naturalWidth, mocked.currentSrc]).toEqual([false, 0, revoked]);
  await mocked.decode();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect([fired, requests - before, image.complete]).toEqual([false, 0, false]);
  window.close();
});

it("reads natural sizes from image headers", () => {
  const bytes = (values: number[]) => Uint8Array.from(values);
  // GIF89a 3x5
  expect(imageSize(bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 3, 0, 5, 0, 0, 0]), true)).toEqual({
    width: 3,
    height: 5
  });
  // JPEG: SOI, an APP0 segment, then SOF0 with 8x6 (height first).
  const jpeg = bytes([
    0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 6, 0, 8, 1, 1, 0x11, 0
  ]);
  expect(imageSize(jpeg, true)).toEqual({ width: 8, height: 6 });
  expect(imageSize(jpeg.subarray(0, 12), false)).toBe(needMoreBytes);
  // WebP VP8X: 24-bit sizes minus one.
  const webp = new Uint8Array(30);
  webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58]);
  webp.set([99, 0, 0, 49, 0, 0], 24);
  expect(imageSize(webp, true)).toEqual({ width: 100, height: 50 });
  const svg = new TextEncoder().encode(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="2in" viewBox="0 0 4 2">'
  );
  expect(imageSize(svg, true)).toEqual({
    width: 192,
    height: 96,
    svg: { width: 192, height: 96, ratio: 2 }
  });
  expect(imageSize(new TextEncoder().encode("hello world, not an image"), true)).toBeNull();
  expect(imageSize(pngBytes(1, 1).subarray(0, 20), true)).toBeNull();
});

it("reports an SVG's natural size as Chromium does", () => {
  // naturalWidth and naturalHeight: a missing dimension is the default object size's
  // (300x150) or follows the viewBox; a viewBox alone fits inside 300x150 (Chromium 159).
  const size = (attributes: string) =>
    imageSize(
      new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>`),
      true
    );
  const cases: [string, number, number, (number | null)[]][] = [
    ['viewBox="0 0 20 10"', 300, 150, [null, null, 2]],
    ['viewBox="0 0 10 10"', 150, 150, [null, null, 1]],
    ['viewBox="0 0 10 20"', 75, 150, [null, null, 0.5]],
    ['viewBox="0 0 40 10"', 300, 75, [null, null, 4]],
    ['width="50"', 50, 150, [50, null, null]],
    ['height="40"', 300, 40, [null, 40, null]],
    ["", 300, 150, [null, null, null]],
    ['width="50" viewBox="0 0 10 20"', 50, 100, [50, 100, 0.5]],
    ['height="40" viewBox="0 0 20 10"', 80, 40, [80, 40, 2]],
    ['width="50" height="40" viewBox="0 0 10 10"', 50, 40, [50, 40, 1]],
    ['width="50%" viewBox="0 0 20 10"', 300, 150, [null, null, 2]],
    ['width="10em"', 160, 150, [160, null, null]],
    ['width="2e1"', 20, 150, [20, null, null]],
    ['width=" 30 "', 30, 150, [30, null, null]],
    ['width="-5" height="10"', 0, 10, [0, 10, null]],
    ['width="10" viewBox="0 0 0 1"', 10, 150, [10, null, null]],
    [`width="${"9".repeat(400)}" height="40"`, 33554428, 40, [33554428, 40, null]],
    // A dimension the viewBox gives is capped at 33554432.
    ['height="40" viewBox="0 0 100000000 1"', 33554432, 40, [33554432, 40, 100000000]],
    ['width="40" viewBox="0 0 1 100000000"', 40, 33554432, [40, 33554432, 1e-8]]
  ];
  for (const [attributes, width, height, [w, h, ratio]] of cases) {
    expect(size(attributes), attributes).toEqual({
      width,
      height,
      svg: { width: w, height: h, ratio }
    });
  }
});

it("lays out an SVG image at the natural size it has", async () => {
  // Chromium 159, in a 400px wide block: a missing dimension is the default object
  // size's, and a viewBox alone fills the width.
  const svg = (attributes: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}/>`)}`;
  const window = new Window({ width: 800, height: 600, layout: true });
  const cases: [string, string, number, number][] = [
    ['viewBox="0 0 20 10"', "", 400, 200],
    ['viewBox="0 0 20 10"', "height:80px", 160, 80],
    ['width="50"', "", 50, 150],
    ['width="50"', "height:80px", 50, 80],
    ['height="40"', "max-width:100px", 100, 40],
    ["", "", 300, 150],
    ["", "width:50%", 200, 150],
    ['width="50" viewBox="0 0 20 10"', "", 50, 25],
    ['width="500" height="100"', "max-width:100%", 400, 80],
    ['width="500"', "max-width:100%", 400, 150]
  ];
  window.document.body.innerHTML = cases
    .map(
      ([svgAttributes, style]) =>
        `<div style="width:400px"><img src='${svg(svgAttributes)}' style="${style}"></div>`
    )
    .join("");
  const images = [...window.document.querySelectorAll("img")] as unknown as HTMLImageElement[];
  await Promise.all(images.map((image) => image.decode()));
  cases.forEach(([svgAttributes, style, width, height], index) => {
    const rect = (images[index] as unknown as Element).getBoundingClientRect();
    expect([rect.width, rect.height], `${svgAttributes} ${style}`).toEqual([width, height]);
  });
  // A new request clears the size until its image is available.
  images[0].src = svg('width="20" height="20"');
  expect((images[0] as unknown as Element).getBoundingClientRect().width).toBe(0);
  await images[0].decode();
  expect((images[0] as unknown as Element).getBoundingClientRect().width).toBe(20);
  window.close();
});

function pngUrl(width: number, height: number): string {
  return `data:image/png;base64,${Buffer.from(pngBytes(width, height)).toString("base64")}`;
}

// The element's load or error event, or "none" if neither fires within a few tasks.
function settled(element: Element): Promise<string> {
  return new Promise((resolve) => {
    element.addEventListener("load", () => resolve("load"));
    element.addEventListener("error", () => resolve("error"));
    setTimeout(() => resolve("none"), 30);
  });
}

it("loads an image input's src, and a type change starts or ends it (Chromium)", async () => {
  // Chromium 159's events and width/height without a box.
  const window = new Window("", "http://localhost/");
  const document = window.document;
  const create = () => document.createElement("input") as unknown as HTMLInputElement & Element;
  const input = create();
  input.type = "image";
  const loaded = new Promise<Event>((resolve) => input.addEventListener("load", resolve));
  input.src = pngUrl(20, 10);
  const event = await loaded;
  expect([event.isTrusted, event.bubbles, event.cancelable]).toEqual([true, false, false]);
  expect([input.width, input.height]).toEqual([20, 10]);
  input.setAttribute("width", "33");
  expect([input.width, input.height]).toEqual([33, 10]);
  input.setAttribute("width", "-5");
  expect(input.width).toBe(20);
  input.setAttribute("width", "1e2");
  expect(input.width).toBe(1);
  input.removeAttribute("width");
  input.removeAttribute("src");
  expect([input.width, await settled(input)]).toEqual([0, "none"]);
  // An empty src stays inert without the switch (Where in docs/design/image-loading.md).
  input.src = "";
  expect(await settled(input)).toBe("none");

  // Only an image input loads, and leaving the type ends its request.
  const typed = create();
  typed.src = pngUrl(37, 23);
  typed.setAttribute("width", "50");
  document.body.append(typed);
  expect([await settled(typed), typed.width, typed.height]).toEqual(["none", 0, 0]);
  typed.type = "IMAGE";
  expect(await settled(typed)).toBe("load");
  typed.remove();
  expect([typed.width, typed.height]).toEqual([50, 23]);
  document.body.append(typed);
  typed.type = "text";
  expect([typed.width, typed.height]).toEqual([0, 0]);
  typed.setAttribute("type", "image");
  typed.removeAttribute("type");
  expect(await settled(typed)).toBe("none");
  typed.setAttribute("src", "data:image/png;base64,AAAA");
  typed.setAttributeNS(null, "type", "image");
  expect(await settled(typed)).toBe("error");

  // The setters write unsigned longs.
  const sized = create();
  sized.width = 12.7;
  sized.height = -3;
  expect([sized.getAttribute("width"), sized.getAttribute("height")]).toEqual(["12", "0"]);
  expect([sized.width, sized.height]).toEqual([0, 0]);
  sized.type = "image";
  expect([sized.width, sized.height]).toEqual([12, 0]);

  // Parsed image inputs load, with src before type too; inert documents' don't.
  const container = document.createElement("div");
  container.innerHTML = `<input src="${pngUrl(20, 10)}" type=image>`;
  const parsed = container.firstChild as unknown as HTMLInputElement & Element;
  expect([await settled(parsed), parsed.width]).toEqual(["load", 20]);
  const template = document.createElement("template") as HTMLTemplateElement;
  template.innerHTML = `<input type=image src="${pngUrl(20, 10)}">`;
  const inert = template.content.firstChild as unknown as HTMLInputElement & Element;
  expect([await settled(inert), inert.width]).toEqual(["none", 0]);

  // Without the switch an http: source stays inert, as an img's does.
  const before = requests;
  const remote = create();
  remote.type = "image";
  remote.src = `${origin}/wide.png`;
  expect([await settled(remote), remote.width, requests - before]).toEqual(["none", 0, 0]);
  window.close();
});

it("lays out a loaded image input and returns its content size (Chromium)", async () => {
  // Chromium 159 in a 1280px wide viewport: [input.width, input.height, rect width, height].
  const svg = (attributes: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}/>`)}`;
  const window = new Window({ width: 1280, height: 720, layout: true });
  const png = pngUrl(20, 10);
  const cases: [string, number, number, number, number][] = [
    [`src="${png}"`, 20, 10, 20, 10],
    [`src="${png}" width=50`, 50, 25, 50, 25],
    [`src="${png}" width=50 height=7`, 50, 7, 50, 7],
    [`src="${png}" height=40`, 80, 40, 80, 40],
    [`src="${png}" width=abc`, 20, 10, 20, 10],
    [`src="${png}" style="width:50.7px"`, 50, 25, 50.6875, 25.34375],
    [`src="${png}" style="width:50.7px;height:20.6px"`, 50, 20, 50.6875, 20.59375],
    [`src="${png}" style="padding:3px;border:2px solid"`, 20, 10, 30, 20],
    ['alt=x style="zoom:2;width:21px;height:11px"', 21, 11, 42, 22],
    ['alt=x style="zoom:1.5;width:21px;height:11px"', 21, 11, 31.5, 16.5],
    ['alt=x style="zoom:0.5;width:21px;height:11px"', 20, 10, 10.5, 5.5],
    ['alt=x style="width:21.99px;height:11.5px"', 21, 11, 21.984375, 11.5],
    [`src="${png}" style="display:none"`, 20, 10, 0, 0],
    [`src="${png}" width=44 style="display:none"`, 44, 10, 0, 0],
    [`src="${pngUrl(37, 23)}"`, 37, 23, 37, 23],
    [`src="${svg('viewBox="0 0 4 1"')}"`, 1280, 320, 1280, 320],
    [`src="${svg('width="40" height="30"')}"`, 40, 30, 40, 30]
  ];
  const body = window.document.body;
  body.style.margin = "0";
  body.innerHTML = cases
    .map(([attributes]) => `<div><input type=image ${attributes}></div>`)
    .join("");
  const inputs = [...body.querySelectorAll("input")] as unknown as (HTMLInputElement & Element)[];
  await Promise.all(inputs.map((input) => (input.hasAttribute("src") ? settled(input) : null)));
  cases.forEach(([attributes, width, height, rectWidth, rectHeight], index) => {
    const input = inputs[index];
    const rect = input.getBoundingClientRect();
    expect([input.width, input.height], attributes).toEqual([width, height]);
    // Layout doesn't round sizes to Chromium's 1/64px units.
    expect(rect.width, attributes).toBeCloseTo(rectWidth, 1);
    expect(rect.height, attributes).toBeCloseTo(rectHeight, 1);
  });
  // A new source lays out at its size; leaving the image type clears the natural size.
  const input = inputs[0];
  input.src = pngUrl(37, 23);
  expect(await settled(input)).toBe("load");
  expect([input.width, input.height]).toEqual([37, 23]);
  input.type = "text";
  expect([input.width, input.height]).toEqual([0, 0]);
  input.type = "image";
  expect(await settled(input)).toBe("load");
  expect([input.getBoundingClientRect().width, input.width]).toEqual([37, 37]);
  // A clone has no request until a script reads its size (Not done in image-loading.md), also
  // when its fallback box answers the read; Chromium loads it on insertion.
  const clone = input.cloneNode() as unknown as HTMLInputElement & Element;
  body.append(clone);
  const cloneLoaded = settled(clone);
  void clone.width;
  expect(await cloneLoaded).toBe("load");
  expect([clone.width, clone.height]).toEqual([37, 23]);
  window.close();
});
