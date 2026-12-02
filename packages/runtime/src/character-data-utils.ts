import { DOMException } from "./errors.js";
import { Document, Window, type Node } from "./index.js";

export function activeDocument(): Document {
  const candidate = (globalThis as { document?: unknown }).document;
  return candidate instanceof Document ? candidate : new Window().document;
}

// XML 1.0's NameStartChar and NameChar productions.
const xmlNameStartChars =
  ":A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D" +
  "\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}";
const xmlNamePattern = new RegExp(
  `^[${xmlNameStartChars}][${xmlNameStartChars}\\-.0-9\u00B7\u0300-\u036F\u203F-\u2040]*$`,
  "u"
);

/** Whether `value` matches XML's Name production, as a processing instruction target must. */
export function isValidXmlName(value: string): boolean {
  return xmlNamePattern.test(value);
}

// WebIDL's conversion to unsigned long, which offsets and counts use.
export function toUnsignedLong(value: unknown): number {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) ? ((number % 2 ** 32) + 2 ** 32) % 2 ** 32 : 0;
}

export function normalizeCharacterDataOffset(data: string, offset: number): number {
  const normalized = toUnsignedLong(offset);
  if (normalized > data.length) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  return normalized;
}

export function normalizeCharacterDataCount(count: number): number {
  return toUnsignedLong(count);
}

export function substringCharacterData(data: string, offset: number, count: number): string {
  const start = normalizeCharacterDataOffset(data, offset);
  const normalizedCount = normalizeCharacterDataCount(count);
  return data.slice(start, start + normalizedCount);
}

// A Text node in the DOM Standard's sense, which includes CDATA sections (types 3 and 4).
export function isTextNode(node: Node): boolean {
  return node.nodeType === 3 || node.nodeType === 4;
}
