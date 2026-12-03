import { setAttributeOf } from "./attribute-access.js";
import { notifyCustomElementAdopted } from "./custom-element-lifecycle.js";
import { captureLiveRanges, restoreLiveRanges } from "./range.js";
import { adoptMutationRegistrations } from "./mutation.js";
import { syncSelectorFormState } from "./html-state.js";
import {
  DocumentType,
  Element,
  HTMLElement,
  HTMLTemplateElement,
  Node,
  type Document,
  type ProcessingInstruction
} from "./index.js";
import type { NodeId } from "./node-id.js";

const elementIsValueSymbol = Symbol.for("isValue");

/**
 * Copies `node` into `document`. Custom elements in the copy are created
 * un-upgraded, as cloning does, so their constructors run after the
 * attributes and children are in place: importNode() upgrades the copy, and
 * an adopted node is upgraded once it is inserted.
 */
export function importNodeIntoDocument(document: Document, node: Node, deep: boolean): Node {
  document._customElementConstructionSuppressed++;
  try {
    return importNodeTree(document, node, deep);
  } finally {
    document._customElementConstructionSuppressed--;
  }
}

function importNodeTree(document: Document, node: Node, deep: boolean): Node {
  switch (node.nodeType) {
    case Node.ELEMENT_NODE: {
      const element = node as Element;
      // The copy keeps the source's is value, so customized built-ins upgrade.
      const isValue = (element as unknown as Record<symbol, unknown>)[elementIsValueSymbol];
      const clone = document._createElementNSUnchecked(
        element.namespaceURI,
        element.prefix,
        element.localName,
        isValue === undefined ? undefined : { is: String(isValue) }
      );
      for (const attribute of element.attributes) {
        if (attribute.namespaceURI === null) {
          setAttributeOf(clone, attribute.name, attribute.value ?? "");
        } else {
          clone.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value ?? "");
        }
      }
      if (deep) {
        appendImportedChildren(document, clone, element);
        // A template's cloning steps copy its content into the clone's content.
        if (element instanceof HTMLTemplateElement && clone instanceof HTMLTemplateElement) {
          appendImportedChildren(document, clone.content, element.content);
        }
      }
      return clone;
    }
    case Node.TEXT_NODE:
      return document.createTextNode(node.nodeValue ?? "");
    // CDATA sections stay CDATA sections, even in an HTML document, where
    // createCDATASection() itself is not allowed.
    case Node.CDATA_SECTION_NODE:
      return document._wrap(document._native.createCDATASection(node.nodeValue ?? ""));
    case Node.PROCESSING_INSTRUCTION_NODE: {
      const instruction = node as ProcessingInstruction;
      return document.createProcessingInstruction(instruction.target, instruction.data);
    }
    case Node.COMMENT_NODE:
      return document.createComment(node.nodeValue ?? "");
    case Node.DOCUMENT_TYPE_NODE: {
      const documentType = node as DocumentType;
      return document.implementation.createDocumentType(
        documentType.name,
        documentType.publicId,
        documentType.systemId
      );
    }
    case Node.DOCUMENT_FRAGMENT_NODE: {
      const fragment = document.createDocumentFragment();
      if (deep) {
        appendImportedChildren(document, fragment, node);
      }
      return fragment;
    }
    default: {
      const fragment = document.createDocumentFragment();
      if (deep) {
        appendImportedChildren(document, fragment, node);
      }
      return fragment;
    }
  }
}

export function adoptNodeIntoDocument<T extends Node>(document: Document, node: T): T {
  node.parentNode?._removeChild(node);
  const oldDocument = node.ownerDocument;
  // Live ranges in the subtree move with it to the new document's store.
  const ranges = captureLiveRanges(node);
  const adopted = importNodeIntoDocument(document, node, true);
  adoptWrapperIdentity(document, node, adopted);
  restoreLiveRanges(ranges);
  if (oldDocument?._mayRunCustomElementReactions()) {
    document._hasAdoptedCustomElements = true;
    notifyCustomElementAdopted(node, oldDocument, document);
  }
  return node;
}

function appendImportedChildren(document: Document, clone: Node, source: Node): void {
  for (const child of source.childNodes) {
    clone._appendChild(importNodeTree(document, child, true));
  }
}

export function adoptWrapperIdentity(document: Document, source: Node, adopted: Node): void {
  const sourceChildren = [...source.childNodes];
  const adoptedChildren = [...adopted.childNodes];
  const mutableSource = source as unknown as { _document: Document; _id: NodeId };
  // Mutation versions are scoped to a document, so a cache from the old document cannot carry over.
  source._clearEventPathCache();
  mutableSource._document._wrapperAdoptedAway(source);
  adoptMutationRegistrations(source, mutableSource._document, document, adopted._nativeId);
  mutableSource._document = document;
  mutableSource._id = adopted._nativeId;
  document._storeWrapper(adopted._nativeId, source);
  if (source instanceof HTMLElement) {
    syncSelectorFormState(source);
  }
  if (source instanceof HTMLTemplateElement && adopted instanceof HTMLTemplateElement) {
    adoptWrapperIdentity(document, source.content, adopted.content);
  }
  for (let index = 0; index < sourceChildren.length; index++) {
    const sourceChild = sourceChildren[index];
    const adoptedChild = adoptedChildren[index];
    if (sourceChild && adoptedChild) {
      adoptWrapperIdentity(document, sourceChild, adoptedChild);
    }
  }
}
