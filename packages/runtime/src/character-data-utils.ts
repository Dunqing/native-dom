import { DOMException } from "./errors.js";
import { Document, Window } from "./index.js";

export function activeDocument(): Document {
  const candidate = (globalThis as { document?: unknown }).document;
  return candidate instanceof Document ? candidate : new Window().document;
}

export function isValidXmlName(value: string): boolean {
  return /^[A-Za-z_:][A-Za-z0-9_.:-]*$/.test(value);
}

export function normalizeCharacterDataOffset(data: string, offset: number): number {
  const normalized = Math.trunc(Number(offset));
  if (!Number.isFinite(normalized) || normalized < 0 || normalized > data.length) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  return normalized;
}

export function normalizeCharacterDataCount(count: number): number {
  const normalized = Math.trunc(Number(count));
  if (!Number.isFinite(normalized) || normalized < 0) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  return normalized;
}

export function substringCharacterData(data: string, offset: number, count: number): string {
  const start = normalizeCharacterDataOffset(data, offset);
  const normalizedCount = normalizeCharacterDataCount(count);
  return data.slice(start, start + normalizedCount);
}
