import { expect, it } from "vite-plus/test";
import { DocumentType, Window } from "../index.js";

it("preserves document type nodes", () => {
  const window = new Window("<!DOCTYPE html><html><body><p>Hello</p></body></html>");
  const doctype = window.document.doctype;
  const created = window.document.implementation.createDocumentType("html", "pub", "sys");

  expect(doctype).toBeInstanceOf(DocumentType);
  expect(doctype?.nodeType).toBe(window.Node.DOCUMENT_TYPE_NODE);
  expect(doctype?.nodeName).toBe("html");
  expect(doctype?.name).toBe("html");
  expect(doctype?.publicId).toBe("");
  expect(doctype?.systemId).toBe("");
  expect(doctype?.nodeValue).toBeNull();
  expect(doctype?.textContent).toBeNull();
  expect(doctype?.outerHTML).toBe("<!DOCTYPE html>");
  expect([...window.document.childNodes].map((node) => node.nodeName)).toEqual(["html", "HTML"]);
  expect(created).toBeInstanceOf(DocumentType);
  expect(created.ownerDocument).toBe(window.document);
  expect(created.publicId).toBe("pub");
  expect(created.systemId).toBe("sys");
});
