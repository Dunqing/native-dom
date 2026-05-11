export interface NativeDocument {
  documentNode(): number;
  documentElement(): number;
  documentType(): number | null;
  head(): number;
  body(): number;
  nodeName(nodeId: number): string;
  nodeType(nodeId: number): number;
  nodeValue(nodeId: number): string | null;
  setNodeValue(nodeId: number, value: string): void;
  parentNode(nodeId: number): number | null;
  firstChild(nodeId: number): number | null;
  lastChild(nodeId: number): number | null;
  nextSibling(nodeId: number): number | null;
  previousSibling(nodeId: number): number | null;
  childNodes(nodeId: number): number[];
  elementChildren(nodeId: number): number[];
  createElement(localName: string): number;
  createTextNode(value: string): number;
  createComment(value: string): number;
  createDocumentType(name: string, publicId: string, systemId: string): number;
  createDocumentFragment(): number;
  documentTypeName(nodeId: number): string;
  documentTypePublicId(nodeId: number): string;
  documentTypeSystemId(nodeId: number): string;
  templateContent(elementId: number): number | null;
  appendChild(parentId: number, childId: number): number;
  appendDocumentFragment(parentId: number, fragmentId: number): boolean;
  insertDocumentFragment(parentId: number, fragmentId: number, referenceId: number | null): boolean;
  insertBefore(parentId: number, childId: number, referenceId: number | null): number;
  removeChild(parentId: number, childId: number): number;
  replaceChild(parentId: number, newChildId: number, oldChildId: number): number;
  cloneNode(nodeId: number, deep: boolean): number;
  clearChildren(nodeId: number): void;
  setInnerHtml(nodeId: number, html: string): void;
  setAttribute(elementId: number, name: string, value: string): void;
  getAttribute(elementId: number, name: string): string | null;
  attributeNames(elementId: number): string[];
  removeAttribute(elementId: number, name: string): void;
  setTextContent(nodeId: number, value: string): void;
  serializeNode(nodeId: number): string;
  serializeChildren(nodeId: number): string;
  textContent(nodeId: number): string;
  elementsById(id: string): number[];
  querySelector(rootId: number, selector: string): number | null;
  querySelectorAll(rootId: number, selector: string): number[];
}

export interface NativeDocumentConstructor {
  new (): NativeDocument;
}

export interface NativeCoreBinding {
  NativeDocument: NativeDocumentConstructor;
  parseHtmlDocumentNative(html: string): NativeDocument;
}

const binding = require("../index.js") as NativeCoreBinding;

export const NativeDocument = binding.NativeDocument;
export const parseHtmlDocumentNative = binding.parseHtmlDocumentNative;
