import { cachedCollection, HTMLCollection } from "./collections.js";
import { DOMException } from "./errors.js";
import type { Document, Element } from "./index.js";
import type { NodeId } from "./node-id.js";
import { NODE_DOCUMENT } from "./internal-symbols.js";

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

/**
 * The live list of `owner`'s table parts (rows, tBodies, cells) that `selectors` match, one
 * selector list after another, same object on every read (`table.rows === table.rows`). The
 * list depends on the tree only, so its ids are read again only after the tree changes, from
 * the document's version-tagged selector cache, without wrapping a node.
 */
/** An element's document, which `Node` keeps protected; adoption changes it. */
function ownerDocument(element: Element): Document {
  return (element as unknown as { readonly [NODE_DOCUMENT]: Document })[NODE_DOCUMENT];
}

export function tablePartCollection<T extends Element>(
  owner: Element,
  key: string,
  selectors: readonly string[]
): HTMLCollection<T> {
  return cachedCollection(
    owner,
    key,
    () =>
      new HTMLCollection<T>(
        ownerDocument(owner),
        () => {
          const document = ownerDocument(owner);
          const ids: NodeId[] = [];
          for (const selector of selectors) {
            for (const id of document._querySelectorAll(owner._nativeId, selector)) {
              // Table parts are HTML elements; an SVG element named tr isn't a row.
              if (document._namespaceFor(id) === HTML_NAMESPACE) {
                ids.push(id);
              }
            }
          }
          return ids;
        },
        undefined,
        { treeOnly: true, owner }
      )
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
