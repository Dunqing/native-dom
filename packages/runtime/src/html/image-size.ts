// The natural size of an image from its header, without decoding pixels.

/**
 * Width and height in image pixels, which naturalWidth and naturalHeight report; -1 when
 * the header needs more bytes. An SVG image also has `svg`, the natural size layout uses.
 */
export interface ImageSize {
  width: number;
  height: number;
  svg?: SvgNaturalSize;
}

/**
 * An SVG image's natural width and height, null where it has none (a missing or percentage
 * `width` or `height` without a viewBox to follow), and its viewBox's ratio, null without
 * one.
 */
export interface SvgNaturalSize {
  width: number | null;
  height: number | null;
  ratio: number | null;
}

/** Returned when the bytes so far end before the size. */
export const needMoreBytes: ImageSize = Object.freeze({ width: -1, height: -1 });

/**
 * The natural size of the image in `bytes`, read from its header: PNG, GIF, JPEG, WebP,
 * BMP, ICO, AVIF and SVG. `needMoreBytes` when the bytes end before the size, null when
 * they are no image Chromium decodes.
 */
export function imageSize(bytes: Uint8Array, complete: boolean): ImageSize | null {
  const size = headerSize(bytes);
  if (size === needMoreBytes && complete) {
    return null;
  }
  return size;
}

function headerSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 12) {
    return mayStartImage(bytes) ? needMoreBytes : null;
  }
  // PNG: the IHDR chunk follows the signature.
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return bytes.length < 24
      ? needMoreBytes
      : { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  // GIF87a / GIF89a: the logical screen size.
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { width: u16le(bytes, 6), height: u16le(bytes, 8) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return jpegSize(bytes);
  }
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) {
    return webpSize(bytes);
  }
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    if (bytes.length < 26) {
      return needMoreBytes;
    }
    const height = i32le(bytes, 22);
    return { width: Math.abs(i32le(bytes, 18)), height: Math.abs(height) };
  }
  // ICO and CUR: the first directory entry, where 0 means 256.
  if (bytes[0] === 0 && bytes[1] === 0 && (bytes[2] === 1 || bytes[2] === 2) && bytes[3] === 0) {
    return { width: bytes[6] || 256, height: bytes[7] || 256 };
  }
  if (ascii(bytes, 4, "ftyp")) {
    return avifSize(bytes);
  }
  return svgSize(bytes);
}

// The first bytes of PNG, GIF, JPEG, RIFF (WebP), BMP and ICO/CUR images.
const imageSignatures: readonly (readonly number[])[] = [
  [0x89, 0x50, 0x4e, 0x47],
  [0x47, 0x49, 0x46],
  [0xff, 0xd8],
  [0x52, 0x49, 0x46, 0x46],
  [0x42, 0x4d],
  [0x00, 0x00]
];

function mayStartImage(bytes: Uint8Array): boolean {
  for (const signature of imageSignatures) {
    let matches = true;
    for (let index = 0; index < Math.min(signature.length, bytes.length); index++) {
      if (bytes[index] !== signature[index]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return true;
    }
  }
  // SVG text, or an ISO media file whose ftyp box hasn't arrived.
  return bytes.length < 12;
}

function jpegSize(bytes: Uint8Array): ImageSize {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset++;
      continue;
    }
    // Markers without a length.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    // Start of frame, except DHT (c4), JPG (c8) and DAC (cc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: u16be(bytes, offset + 7), height: u16be(bytes, offset + 5) };
    }
    offset += 2 + u16be(bytes, offset + 2);
  }
  return needMoreBytes;
}

function webpSize(bytes: Uint8Array): ImageSize {
  if (bytes.length < 30) {
    return needMoreBytes;
  }
  if (ascii(bytes, 12, "VP8 ")) {
    return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
  }
  if (ascii(bytes, 12, "VP8L")) {
    const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(bytes, 12, "VP8X")) {
    return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
  }
  return needMoreBytes;
}

// AVIF and HEIF: the first ispe property in the meta box's iprp/ipco.
function avifSize(bytes: Uint8Array): ImageSize | null {
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (brand !== "avif" && brand !== "avis") {
    return null;
  }
  for (let offset = 12; offset + 20 <= bytes.length; offset++) {
    if (ascii(bytes, offset, "ispe")) {
      return { width: u32be(bytes, offset + 8), height: u32be(bytes, offset + 12) };
    }
  }
  return needMoreBytes;
}

const svgLengthUnits: Record<string, number> = {
  "": 1,
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  pt: 4 / 3,
  pc: 16,
  // The SVG document's default font size.
  em: 16
};

// An SVG image's size from the root element's width and height, and the viewBox's ratio for
// a missing one. naturalWidth and naturalHeight are Chromium's concrete object size: a
// dimension the image lacks is the default object size's (300x150), or follows the ratio,
// and with neither dimension the ratio fits inside 300x150.
const utf8Decoder = new TextDecoder();

function svgSize(bytes: Uint8Array): ImageSize | null {
  const text = utf8Decoder.decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const start = text.search(/<svg[\s>]/);
  if (start === -1) {
    // Text before the root element (an XML declaration, comments) may still be arriving.
    return /^\s*(<\?xml|<!--|<!DOCTYPE)/i.test(text) && bytes.length < 4096 ? needMoreBytes : null;
  }
  const end = text.indexOf(">", start);
  if (end === -1) {
    return needMoreBytes;
  }
  const tag = text.slice(start, end);
  let width = svgLength(svgAttribute(tag, "width"));
  let height = svgLength(svgAttribute(tag, "height"));
  const viewBox = svgAttribute(tag, "viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const ratio =
    viewBox && viewBox.length === 4 && viewBox[2] > 0 && viewBox[3] > 0
      ? viewBox[2] / viewBox[3]
      : null;
  // A dimension the ratio gives is capped too: Chromium 159 reports at most 33554432 for one.
  if (ratio !== null && (width === null) !== (height === null)) {
    width ??= Math.min(height! * ratio, 33554432);
    height ??= Math.min(width / ratio, 33554432);
  }
  const svg = { width, height, ratio };
  if (width === null && height === null && ratio !== null) {
    return ratio > 2
      ? { width: 300, height: 300 / ratio, svg }
      : { width: 150 * ratio, height: 150, svg };
  }
  return { width: width ?? 300, height: height ?? 150, svg };
}

function svgAttribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return match ? (match[1] ?? match[2]) : undefined;
}

function svgLength(value: string | undefined): number | null {
  const match =
    value === undefined
      ? null
      : /^\s*([-+]?(?:[0-9]*\.)?[0-9]+(?:e[-+]?[0-9]+)?)\s*([a-z]*)\s*$/i.exec(value);
  const scale = match ? svgLengthUnits[match[2].toLowerCase()] : undefined;
  const length = match && scale !== undefined ? Number(match[1]) * scale : null;
  // A negative length is 0, and a longer one than Chromium's layout holds is its maximum,
  // which Chromium 159 reports as 33554428 (also for hundreds of digits, past a double).
  return length === null ? null : Math.min(Math.max(0, length), 33554428);
}

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (bytes[offset + index] !== text.charCodeAt(index)) {
      return false;
    }
  }
  return true;
}

function u16be(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function u16le(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u24le(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3])
  );
}

function i32le(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)
  );
}
