export interface NativeDocument {
  documentNode(): number;
  documentElement(): number;
  head(): number;
  body(): number;
  nodeName(nodeId: number): string;
  serializeChildren(nodeId: number): string;
  textContent(nodeId: number): string;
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
