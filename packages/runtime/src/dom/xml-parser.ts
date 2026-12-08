// The XML parser behind DOMParser and XMLHttpRequest's XML documents.
import { setAttributeOf } from "../attribute-access.js";
import { HTMLTemplateElement } from "../index.js";
import { splitQualifiedName, XML_NAMESPACE, XMLNS_NAMESPACE } from "./node-helpers.js";
import type { Node } from "./node.js";
import type { Document } from "./document.js";
import type { Element } from "./element.js";

export function parseXmlIntoDocument(document: Document, markup: string): Element | null {
  const stack: Element[] = [];
  const topLevel: Node[] = [];
  // Namespace declarations made by each open element: prefix ("" for the
  // default namespace) to namespace, null when a declaration undeclares it.
  const declarations = new Map<Element, Map<string, string | null>>();
  const lookupNamespace = (
    prefix: string,
    own: Map<string, string | null>
  ): string | null | undefined => {
    if (own.has(prefix)) {
      return own.get(prefix);
    }
    for (let index = stack.length - 1; index >= 0; index--) {
      const scope = declarations.get(stack[index]);
      if (scope?.has(prefix)) {
        return scope.get(prefix);
      }
    }
    return prefix === "xml" ? XML_NAMESPACE : prefix === "" ? null : undefined;
  };
  let root: Element | null = null;
  const tokens =
    String(markup).match(
      /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<\/[^>]+>|<[^>]+>|[^<]+/gi
    ) ?? [];
  const appendNode = (node: Node): void => {
    const parent = stack.at(-1);
    if (parent) {
      // As the HTML standard has XML parsers do, a template's children go in its content.
      (parent instanceof HTMLTemplateElement ? parent.content : parent)._appendChild(node);
    } else {
      topLevel.push(node);
    }
  };

  for (const token of tokens) {
    if (token.startsWith("<!--")) {
      appendNode(document.createComment(token.slice(4, -3)));
      continue;
    }
    if (token.startsWith("<![CDATA[")) {
      appendNode(document._wrap(document._native.createCDATASection(token.slice(9, -3))));
      continue;
    }
    if (token.startsWith("<?")) {
      // The XML declaration describes the document; it is not a node.
      if (!root && /^<\?xml\s/.test(token)) {
        continue;
      }
      // The target runs to the first whitespace; the data starts after the whitespace
      // that follows it and keeps trailing whitespace, as in Chromium.
      const content = token.slice(2, -2);
      const target = /^[^\s]*/.exec(content)![0];
      const data = content.slice(target.length).replace(/^\s+/, "");
      appendNode(document._wrap(document._native.createProcessingInstruction(target, data)));
      continue;
    }
    if (/^<!DOCTYPE/i.test(token)) {
      const doctype = parseXmlDoctype(token);
      if (doctype) {
        appendNode(
          document.implementation.createDocumentType(
            doctype.name,
            doctype.publicId,
            doctype.systemId
          )
        );
      }
      continue;
    }
    if (token.startsWith("</")) {
      const closingName = token.slice(2, -1).trim();
      while (stack.length > 0) {
        const current = stack.pop();
        if (current?.nodeName === closingName) {
          break;
        }
      }
      continue;
    }
    if (token.startsWith("<")) {
      const parsed = parseXmlStartTag(token);
      if (!parsed) {
        continue;
      }
      const own = new Map<string, string | null>();
      for (const attribute of parsed.attributes) {
        if (attribute.name === "xmlns" || attribute.name.startsWith("xmlns:")) {
          own.set(attribute.name.slice(6), decodeXmlEntities(attribute.value) || null);
        }
      }
      const [elementPrefix] = splitQualifiedName(parsed.name);
      const namespace = lookupNamespace(elementPrefix ?? "", own) ?? null;
      if (elementPrefix !== null && namespace === null) {
        return null;
      }
      const element = document.createElementNS(namespace, parsed.name);
      for (const attribute of parsed.attributes) {
        const value = decodeXmlEntities(attribute.value);
        const [prefix] = splitQualifiedName(attribute.name);
        if (attribute.name === "xmlns" || prefix === "xmlns") {
          element.setAttributeNS(XMLNS_NAMESPACE, attribute.name, value);
        } else if (prefix !== null) {
          const namespace = lookupNamespace(prefix, own);
          if (!namespace) {
            return null;
          }
          element.setAttributeNS(namespace, attribute.name, value);
        } else {
          setAttributeOf(element, attribute.name, value);
        }
      }
      appendNode(element);
      root ??= element;
      if (!parsed.selfClosing) {
        if (own.size > 0) {
          declarations.set(element, own);
        }
        stack.push(element);
      }
      continue;
    }
    if (stack.length > 0 && token !== "") {
      appendNode(document.createTextNode(decodeXmlEntities(token)));
    }
  }

  if (root) {
    for (const node of topLevel) {
      document._appendChild(node);
    }
  }
  return root;
}

function parseXmlDoctype(
  token: string
): { name: string; publicId: string; systemId: string } | null {
  const match = token.match(
    /^<!DOCTYPE\s+([^\s>]+)(?:\s+PUBLIC\s+"([^"]*)"\s+"([^"]*)"|\s+SYSTEM\s+"([^"]*)")?\s*>$/i
  );
  if (!match) {
    return null;
  }
  return {
    name: match[1],
    publicId: match[2] ?? "",
    systemId: match[3] ?? match[4] ?? ""
  };
}

function parseXmlStartTag(token: string): {
  name: string;
  attributes: Array<{ name: string; value: string }>;
  selfClosing: boolean;
} | null {
  let source = token.slice(1, -1).trim();
  const selfClosing = /\/\s*$/.test(source);
  if (selfClosing) {
    source = source.replace(/\/\s*$/, "").trim();
  }
  const nameMatch = source.match(/^([^\s/>]+)/);
  if (!nameMatch) {
    return null;
  }
  const attributes: Array<{ name: string; value: string }> = [];
  let index = nameMatch[0].length;
  while (index < source.length) {
    while (/\s/.test(source[index] ?? "")) {
      index++;
    }
    if (index >= source.length) {
      break;
    }
    const nameStart = index;
    while (index < source.length && !/[\s=]/.test(source[index])) {
      index++;
    }
    const name = source.slice(nameStart, index);
    while (/\s/.test(source[index] ?? "")) {
      index++;
    }
    let value = "";
    if (source[index] === "=") {
      index++;
      while (/\s/.test(source[index] ?? "")) {
        index++;
      }
      const quote = source[index];
      if (quote === '"' || quote === "'") {
        index++;
        const valueStart = index;
        while (index < source.length && source[index] !== quote) {
          index++;
        }
        value = source.slice(valueStart, index);
        if (source[index] === quote) {
          index++;
        }
      } else {
        const valueStart = index;
        while (index < source.length && !/\s/.test(source[index])) {
          index++;
        }
        value = source.slice(valueStart, index);
      }
    }
    if (name) {
      attributes.push({ name, value });
    }
  }
  return { name: nameMatch[1], attributes, selfClosing };
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, body: string) => {
    switch (body) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        if (body.toLowerCase().startsWith("#x")) {
          return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
        }
        if (body.startsWith("#")) {
          return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
        }
        return entity;
    }
  });
}
