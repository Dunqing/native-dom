// Loading img elements: the HTML Standard's "update the image data", as Chromium runs it.
// Attributes are read through attribute-access.ts, not methods pages can replace
// (docs/design/internal-state.md).
//
// Only the natural size is read, from the image's header (image-size.ts): no pixels are
// decoded or kept, and a network or file read stops once the header has arrived. An
// element's state is created when it first loads and is freed with it; a document keeps
// the sizes of the images it loaded (its list of available images) until it is closed.
import { getAttributeOf, hasAttributeOf } from "../attribute-access.js";
import { resolveElementUrl } from "../dom-utils.js";
import { DOMException } from "../errors.js";
import { Event } from "../events/event.js";
import { require } from "../dom/node-helpers.js";
import { hostQueueMicrotask, hostScheduleTask } from "../window/host-timers.js";
import { percentDecode } from "./resource-loading.js";
import { imageSize, needMoreBytes, type ImageSize } from "./image-size.js";
import type { Document } from "../dom/document.js";
import type { NodeId } from "../node-id.js";
import type { Element } from "../dom/element.js";
import type { HTMLImageElement } from "./embedded.js";
import { NODE_ID } from "../internal-symbols.js";

const unavailable = 0;
const completelyAvailable = 1;
const broken = 2;

/** An image request: its state, URL and natural size. */
export class ImageRequest {
  state = unavailable;
  url = "";
  width = 0;
  height = 0;
  /** The density the URL was selected for (srcset); natural sizes divide by it. */
  density = 1;
  /** decode() calls waiting for this request to settle. */
  waiters: { resolve: () => void; reject: (error: unknown) => void }[] | null = null;
  abort: AbortController | null = null;
  /** A loading=lazy image whose fetch waits until it is connected and visible. */
  deferred = false;
  /** The crossorigin and referrerpolicy states the request started with. */
  cors = "";
  referrerPolicy = "";
}

/** What a document keeps for its images: the sizes it loaded and the loads in flight. */
export class DocumentImages {
  /** The list of available images: natural sizes by URL, in insertion order. */
  available = new Map<string, ImageSize>();
  loads = new Set<AbortController>();
}

// Enough for the images of a test file; the oldest is forgotten first.
const availableImageLimit = 512;
// URLs longer than this (large data: URLs) aren't remembered, to keep the list small.
const availableImageUrlLimit = 8192;
// A header past this many bytes is treated as missing (the image doesn't decode).
const headerByteLimit = 4 << 20;

type ImageElement = HTMLImageElement & { _imageRequest: ImageRequest | null };

// The element's document when images load in it: one with a browsing context, and not in a
// template's contents, whose document is inert in browsers.
function browsingContextDocument(element: Element): Document | null {
  const document = element.ownerDocument;
  return document !== null &&
    document.defaultView !== null &&
    !document._withoutBrowsingContext &&
    !document._native.isInTemplateContents((element as unknown as { [NODE_ID]: NodeId })[NODE_ID])
    ? document
    : null;
}

/**
 * Whether the element's window loads images: browser mode turns it on; off, img elements
 * behave as in jsdom and happy-dom (window-options.ts, imageLoadingOption).
 */
function loadsImages(node: { ownerDocument: Document | null }): boolean {
  return node.ownerDocument?._associatedWindow?._loadsImages === true;
}

function documentImages(document: Document): DocumentImages {
  return (document._images ??= new DocumentImages());
}

/**
 * Runs when src, srcset, sizes, crossorigin, referrerpolicy or loading is set or removed.
 * The HTML Standard's relevant mutations restart the element's image request: any change
 * to src, srcset or sizes, and a change of the crossorigin or referrerpolicy state. A
 * loading change can let a deferred lazy image load.
 */
export function imageSourceChanged(element: HTMLImageElement, name: string): void {
  if (!loadsImages(element)) {
    return;
  }
  const image = element as ImageElement;
  const request = image._imageRequest;
  if (name === "loading") {
    if (request?.deferred) {
      ensureImageRequest(element);
    }
    return;
  }
  if (name === "crossorigin" && (request?.cors ?? "") === corsState(element)) {
    return;
  }
  if (
    name === "referrerpolicy" &&
    (request?.referrerPolicy ?? "") === referrerPolicyState(element)
  ) {
    return;
  }
  updateImageData(image);
}

/**
 * The element's request, started if the parser created the element and nothing has yet,
 * and fetched if it is a deferred lazy image that may load now.
 */
export function ensureImageRequest(element: HTMLImageElement): ImageRequest | null {
  if (!loadsImages(element)) {
    return null;
  }
  const image = element as ImageElement;
  const request = image._imageRequest;
  if (request === null) {
    if (hasAttributeOf(element, "src") || hasAttributeOf(element, "srcset")) {
      updateImageData(image);
    }
  } else if (request.deferred && !defersLazyLoad(element)) {
    request.deferred = false;
    const document = browsingContextDocument(element);
    if (document !== null) {
      fetchImage(image, request, document);
    }
  }
  return image._imageRequest;
}

// The crossorigin attribute's state: none, anonymous (also for invalid values) or
// use-credentials.
function corsState(element: Element): string {
  const value = getAttributeOf(element, "crossorigin");
  return value === null
    ? ""
    : value.toLowerCase() === "use-credentials"
      ? "use-credentials"
      : "anonymous";
}

const referrerPolicies = new Set([
  "no-referrer",
  "no-referrer-when-downgrade",
  "same-origin",
  "origin",
  "strict-origin",
  "origin-when-cross-origin",
  "strict-origin-when-cross-origin",
  "unsafe-url"
]);

function referrerPolicyState(element: Element): string {
  const value = getAttributeOf(element, "referrerpolicy")?.toLowerCase() ?? "";
  return referrerPolicies.has(value) ? value : "";
}

// Chromium defers a loading=lazy image until it nears the viewport. Without a viewport
// test, it waits while the image is disconnected or not rendered (display: none on it or
// an ancestor), and loads once a script reads it after that changes.
function defersLazyLoad(element: Element): boolean {
  return (
    getAttributeOf(element, "loading")?.toLowerCase() === "lazy" &&
    (!element.isConnected || !element.checkVisibility())
  );
}

/** Starts the img elements that parsing `html` into `root` created. */
export function loadParsedImages(root: object, markup: unknown): void {
  // Asked first: without image loading (the Node environments) parsing pays nothing more.
  const parent = root as Partial<ParentNodeLike> & { ownerDocument?: Document | null };
  const document = parent.ownerDocument ?? (root as Document);
  if (document._associatedWindow?._loadsImages !== true) {
    return;
  }
  // Callers pass the value scripts set, which may be null or not a string.
  const html = typeof markup === "string" ? markup : String(markup ?? "");
  if (!/<img/i.test(html) || typeof parent.querySelectorAll !== "function") {
    return;
  }
  for (const element of parent.querySelectorAll("img")) {
    const image = element as ImageElement;
    if (image._imageRequest === null) {
      ensureImageRequest(image);
    }
  }
}

interface ParentNodeLike {
  querySelectorAll(selectors: string): Iterable<Element>;
}

/** Aborts a closing document's loads; their events are no longer fired. */
export function abortImageLoads(document: Document): void {
  const images = document._images;
  if (!images) {
    return;
  }
  for (const controller of images.loads) {
    controller.abort();
  }
  images.loads.clear();
  images.available.clear();
}

/** Whether `complete` is true: no source, or the request is done (available or broken). */
export function imageComplete(element: HTMLImageElement): boolean {
  if (!loadsImages(element)) {
    return false;
  }
  const src = getAttributeOf(element, "src");
  const srcset = getAttributeOf(element, "srcset");
  if (srcset === null && (src === null || src === "")) {
    return true;
  }
  const request = ensureImageRequest(element);
  return request !== null && request.state !== unavailable;
}

/** The natural width and height in CSS pixels, 0 until the image is available. */
export function naturalImageWidth(element: HTMLImageElement): number {
  const request = ensureImageRequest(element);
  return request?.state === completelyAvailable ? Math.round(request.width / request.density) : 0;
}

export function naturalImageHeight(element: HTMLImageElement): number {
  const request = ensureImageRequest(element);
  return request?.state === completelyAvailable ? Math.round(request.height / request.density) : 0;
}

export function imageCurrentSrc(element: HTMLImageElement): string {
  if (!loadsImages(element)) {
    return resolveElementUrl(element, getAttributeOf(element, "src") ?? "");
  }
  return ensureImageRequest(element)?.url ?? "";
}

/** decode(): settles once the current request does; rejects when it is broken. */
export function decodeImage(element: HTMLImageElement): Promise<void> {
  if (!loadsImages(element)) {
    return Promise.resolve();
  }
  const request = ensureImageRequest(element);
  if (request === null || request.state === broken || browsingContextDocument(element) === null) {
    return Promise.reject(encodingError());
  }
  if (request.state === completelyAvailable) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    (request.waiters ??= []).push({ resolve, reject });
  });
}

function encodingError(): DOMException {
  return new DOMException("The source image cannot be decoded.", "EncodingError");
}

// The HTML Standard's "update the image data", for an img without a picture parent.
function updateImageData(element: ImageElement): void {
  const document = browsingContextDocument(element);
  const previous = element._imageRequest;
  if (previous?.abort) {
    previous.abort.abort();
    document?._images?.loads.delete(previous.abort);
  }
  if (previous?.waiters) {
    // A new request rejects decode() calls waiting on the old one (Chromium).
    settleWaiters(previous, false);
  }
  // Without a browsing context (a template's contents, DOMParser) nothing loads.
  if (document === null) {
    element._imageRequest = null;
    return;
  }
  const request = new ImageRequest();
  request.cors = corsState(element);
  request.referrerPolicy = referrerPolicyState(element);
  element._imageRequest = request;
  const srcset = getAttributeOf(element, "srcset");
  const src = getAttributeOf(element, "src");
  if (srcset === null) {
    if (src === null) {
      request.state = broken;
      return;
    }
    if (src === "") {
      request.state = broken;
      queueImageEvent(element, request, "error");
      return;
    }
    // An image in the list of available images is available at once, and its load event
    // follows in a task.
    const url = parseImageUrl(src, document);
    const size = url === null ? undefined : document._images?.available.get(url);
    if (size !== undefined) {
      request.url = url!;
      request.state = completelyAvailable;
      request.width = size.width;
      request.height = size.height;
      queueImageEvent(element, request, "load");
      return;
    }
  }
  // The rest waits for a stable state, so the source is selected once after a script's
  // changes to src, srcset and sizes.
  hostQueueMicrotask(() => {
    if (element._imageRequest === request) {
      selectAndFetch(element, request, document);
    }
  });
}

function selectAndFetch(element: ImageElement, request: ImageRequest, document: Document): void {
  const selected = selectImageSource(element, document);
  if (selected === null) {
    request.state = broken;
    // An empty srcset without src fires nothing (Chromium).
    if (hasAttributeOf(element, "src") || getAttributeOf(element, "srcset")) {
      queueImageEvent(element, request, "error");
    }
    return;
  }
  const url = parseImageUrl(selected.url, document);
  if (url === null) {
    // currentSrc is the source as written.
    request.url = selected.url;
    request.state = broken;
    queueImageEvent(element, request, "error");
    return;
  }
  request.url = url;
  request.density = selected.density;
  const available = document._images?.available.get(url);
  if (available !== undefined) {
    finishRequest(element, request, document, available);
    return;
  }
  if (defersLazyLoad(element)) {
    request.deferred = true;
    return;
  }
  fetchImage(element, request, document);
}

function fetchImage(element: ImageElement, request: ImageRequest, document: Document): void {
  const url = request.url;
  if (url.startsWith("data:")) {
    hostScheduleTask(() => {
      if (element._imageRequest === request) {
        finishRequest(element, request, document, dataUrlImageSize(url));
      }
    });
    return;
  }
  const controller = new AbortController();
  request.abort = controller;
  const images = documentImages(document);
  images.loads.add(controller);
  const load = (
    url.startsWith("file:")
      ? readFileImageSize(url, document)
      : fetchImageSize(url, document, controller)
  ).then(
    (size) => size,
    () => null
  );
  document._associatedWindow._trackAsyncTask(
    load.then((size) => {
      images.loads.delete(controller);
      if (element._imageRequest === request && !controller.signal.aborted) {
        request.abort = null;
        finishRequest(element, request, document, size);
      }
    })
  );
}

function finishRequest(
  element: ImageElement,
  request: ImageRequest,
  document: Document,
  size: ImageSize | null
): void {
  if (size === null) {
    request.state = broken;
    queueImageEvent(element, request, "error");
    return;
  }
  request.state = completelyAvailable;
  request.width = size.width;
  request.height = size.height;
  if (request.url.length <= availableImageUrlLimit) {
    const available = documentImages(document).available;
    available.delete(request.url);
    if (available.size >= availableImageLimit) {
      available.delete(available.keys().next().value!);
    }
    available.set(request.url, size);
  }
  queueImageEvent(element, request, "load");
}

function queueImageEvent(
  element: ImageElement,
  request: ImageRequest,
  type: "load" | "error"
): void {
  hostScheduleTask(() => {
    const window = element.ownerDocument?._associatedWindow;
    if (element._imageRequest !== request || !window || window.closed) {
      return;
    }
    settleWaiters(request, type === "load");
    element.dispatchEvent(new Event(type));
  });
}

function settleWaiters(request: ImageRequest, loaded: boolean): void {
  const waiters = request.waiters;
  if (!waiters) {
    return;
  }
  request.waiters = null;
  for (const waiter of waiters) {
    if (loaded) {
      waiter.resolve();
    } else {
      waiter.reject(encodingError());
    }
  }
}

function parseImageUrl(value: string, document: Document): string | null {
  try {
    return new URL(value, document.baseURI).href;
  } catch {
    return null;
  }
}

interface SelectedSource {
  url: string;
  density: number;
}

// The image source to fetch: the srcset candidate for the device pixel ratio, as Chromium
// picks one (the smallest density at or above the ratio, else the largest), or src.
function selectImageSource(element: Element, document: Document): SelectedSource | null {
  const src = getAttributeOf(element, "src");
  const srcset = getAttributeOf(element, "srcset");
  const candidates = srcset === null ? [] : parseSrcset(srcset, element, document);
  if (src !== null && src !== "" && !candidates.some((candidate) => candidate.density === 1)) {
    candidates.push({ url: src, density: 1 });
  }
  if (candidates.length === 0) {
    return null;
  }
  const ratio = document._associatedWindow.devicePixelRatio || 1;
  candidates.sort((a, b) => a.density - b.density);
  return (
    candidates.find((candidate) => candidate.density >= ratio) ?? candidates[candidates.length - 1]
  );
}

// srcset's candidates with their densities: the HTML Standard's "parse a srcset attribute".
// A candidate with an invalid descriptor is dropped; w descriptors become densities
// through sizes.
function parseSrcset(srcset: string, element: Element, document: Document): SelectedSource[] {
  const candidates: SelectedSource[] = [];
  const length = srcset.length;
  let sourceSize: number | null = null;
  let position = 0;
  for (;;) {
    while (position < length && (isAsciiWhitespace(srcset[position]) || srcset[position] === ",")) {
      position++;
    }
    if (position >= length) {
      return candidates;
    }
    const urlStart = position;
    while (position < length && !isAsciiWhitespace(srcset[position])) {
      position++;
    }
    let url = srcset.slice(urlStart, position);
    const descriptors: string[] = [];
    if (url.endsWith(",")) {
      url = url.replace(/,+$/, "");
    } else {
      position = tokenizeDescriptors(srcset, position, descriptors);
    }
    const candidate = srcsetCandidate(url, descriptors);
    if (candidate === null) {
      continue;
    }
    if (candidate.width !== 0) {
      sourceSize ??= imageSourceSize(element, document);
      candidates.push({ url, density: candidate.width / sourceSize });
    } else {
      candidates.push({ url, density: candidate.density });
    }
  }
}

function isAsciiWhitespace(char: string): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\f" || char === "\r";
}

// Collects a candidate's descriptors, splitting on whitespace outside parentheses, up to
// the comma that ends it. Returns the position after it.
function tokenizeDescriptors(srcset: string, start: number, descriptors: string[]): number {
  let position = start;
  while (position < srcset.length && isAsciiWhitespace(srcset[position])) {
    position++;
  }
  let current = "";
  let state: "descriptor" | "parens" | "after" = "descriptor";
  for (; position < srcset.length; position++) {
    const char = srcset[position];
    if (state === "descriptor") {
      if (isAsciiWhitespace(char)) {
        if (current) {
          descriptors.push(current);
        }
        current = "";
        state = "after";
      } else if (char === ",") {
        if (current) {
          descriptors.push(current);
        }
        return position + 1;
      } else {
        current += char;
        if (char === "(") {
          state = "parens";
        }
      }
    } else if (state === "parens") {
      current += char;
      if (char === ")") {
        state = "descriptor";
      }
    } else if (!isAsciiWhitespace(char)) {
      state = "descriptor";
      position--;
    }
  }
  if (current) {
    descriptors.push(current);
  }
  return position;
}

const validInteger = /^[0-9]+$/;
const validFloat = /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$/;

// A candidate's width (0 without one) and density, or null when a descriptor is invalid.
function srcsetCandidate(
  url: string,
  descriptors: readonly string[]
): { width: number; density: number } | null {
  let width: number | undefined;
  let density: number | undefined;
  let height: number | undefined;
  for (const descriptor of descriptors) {
    const kind = descriptor[descriptor.length - 1];
    const value = descriptor.slice(0, -1);
    if (kind === "w" && validInteger.test(value) && width === undefined && density === undefined) {
      width = Number(value);
      if (width === 0) {
        return null;
      }
    } else if (
      kind === "x" &&
      validFloat.test(value) &&
      width === undefined &&
      density === undefined &&
      height === undefined
    ) {
      density = Number(value);
      if (density < 0) {
        return null;
      }
    } else if (
      kind === "h" &&
      validInteger.test(value) &&
      height === undefined &&
      density === undefined
    ) {
      height = Number(value);
      if (height === 0) {
        return null;
      }
    } else {
      return null;
    }
  }
  if (url === "" || (height !== undefined && width === undefined)) {
    return null;
  }
  return { width: width ?? 0, density: density ?? 1 };
}

// The sizes attribute's first length in CSS pixels, or 100vw.
function imageSourceSize(element: Element, document: Document): number {
  const viewport = document._associatedWindow.innerWidth || 1024;
  const sizes = getAttributeOf(element, "sizes")?.trim();
  const last = sizes?.split(",").pop()?.trim();
  const match = last ? /^([0-9.]+)(px|vw)$/i.exec(last) : null;
  if (!match) {
    return viewport;
  }
  const value = Number.parseFloat(match[1]);
  return match[2].toLowerCase() === "vw" ? (value * viewport) / 100 : value;
}

function dataUrlImageSize(url: string): ImageSize | null {
  const comma = url.indexOf(",");
  if (comma === -1) {
    return null;
  }
  const base64 = /;\s*base64\s*$/i.test(url.slice(5, comma));
  const body = url.slice(comma + 1);
  const bytes = base64
    ? Buffer.from(percentDecode(body).toString("latin1"), "base64")
    : percentDecode(body);
  return imageSize(bytes, true);
}

// Reads the response until the header has arrived, then cancels the rest. An HTTP error
// status is an error, as in Chromium, whatever the body.
async function fetchImageSize(
  url: string,
  document: Document,
  controller: AbortController
): Promise<ImageSize | null> {
  // The runtime's own window, whose fetch is the host's: a test environment's global (the
  // document's defaultView there) can replace fetch, which images don't load through.
  const response = await document._associatedWindow.fetch(url, { signal: controller.signal });
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {});
    return null;
  }
  const reader = response.body.getReader();
  let bytes: Uint8Array = new Uint8Array(0);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value) {
        bytes = concatBytes(bytes, value);
      }
      const size = imageSize(bytes, done || bytes.length >= headerByteLimit);
      if (size !== needMoreBytes) {
        return size;
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

// A file: image loads only into a file: document, as Chromium allows by default.
async function readFileImageSize(url: string, document: Document): Promise<ImageSize | null> {
  if (!document.URL.startsWith("file:")) {
    return null;
  }
  const fs = require("node:fs/promises") as typeof import("node:fs/promises");
  const file = await fs.open(new URL(url));
  try {
    let bytes: Uint8Array = new Uint8Array(0);
    for (;;) {
      const chunk = new Uint8Array(65536);
      const { bytesRead } = await file.read(chunk, 0, chunk.length, bytes.length);
      bytes = concatBytes(bytes, chunk.subarray(0, bytesRead));
      const size = imageSize(bytes, bytesRead === 0 || bytes.length >= headerByteLimit);
      if (size !== needMoreBytes) {
        return size;
      }
    }
  } finally {
    await file.close();
  }
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) {
    return b;
  }
  const bytes = new Uint8Array(a.length + b.length);
  bytes.set(a);
  bytes.set(b, a.length);
  return bytes;
}
