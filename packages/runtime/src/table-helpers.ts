import { HTMLCollection } from "./collections.js";
import { DOMException } from "./errors.js";
import type { Document, Element } from "./index.js";

export function collectionFromElements<T extends Element>(
  document: Document,
  elements: readonly T[]
): HTMLCollection<T> {
  // The list holds the elements, so their wrappers stay with it (`keep`).
  return new HTMLCollection(
    document,
    elements.map((element) => element._nativeId),
    undefined,
    { keep: elements }
  );
}

export function normalizeTableIndex(
  index: number,
  length: number,
  allowAppend: boolean,
  options: {
    collection: string;
    context: string;
    deleteCollection: string;
    method: string;
  }
): number {
  const normalizedIndex = Number(index);
  if (!Number.isFinite(normalizedIndex)) {
    return allowAppend ? length : length - 1;
  }
  const integerIndex = Math.trunc(normalizedIndex);
  if (integerIndex === -1) {
    return allowAppend ? length : length - 1;
  }
  if (integerIndex < -1) {
    throw new DOMException(
      `Failed to execute '${options.method}' on '${options.context}': The index provided (${integerIndex}) is less than -1.`,
      "IndexSizeError"
    );
  }
  if (integerIndex > length || (!allowAppend && integerIndex === length)) {
    const collection = allowAppend ? options.collection : options.deleteCollection;
    throw new DOMException(
      `Failed to execute '${options.method}' on '${options.context}': The index provided (${integerIndex}) is greater than the number of ${collection} (${length}).`,
      "IndexSizeError"
    );
  }
  return integerIndex;
}
