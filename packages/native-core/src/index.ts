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

export declare const NativeDocument: NativeDocumentConstructor;

export declare function parseHtmlDocumentNative(html: string): NativeDocument;
