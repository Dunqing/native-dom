import { htmlElementState } from "./html-state.js";
import { HTMLElement, Node } from "./index.js";

export function documentTitleTextContent(title: Node): string {
  const text = directTextNodeContent(title);
  if (
    title instanceof HTMLElement &&
    !htmlElementState.get(title)?.titleRawTextContent &&
    title.childNodes.length === 1 &&
    /<\/?[A-Za-z]/.test(text)
  ) {
    return stripElementMarkupContent(text) ?? text;
  }
  return text;
}

export function titleTextContent(title: Node): string {
  return directTextNodeContent(title);
}

function directTextNodeContent(node: Node): string {
  return [...node.childNodes]
    .filter((child) => child.nodeType === Node.TEXT_NODE)
    .map((child) => child.textContent)
    .join("");
}

const RAW_TEXT_VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

function stripElementMarkupContent(value: string): string | null {
  let output = "";
  let depth = 0;
  let sawElementMarkup = false;
  let index = 0;

  while (index < value.length) {
    if (value[index] !== "<") {
      if (depth === 0) {
        output += value[index];
      }
      index++;
      continue;
    }

    const end = value.indexOf(">", index + 1);
    if (end === -1) {
      if (depth === 0) {
        output += value[index];
      }
      index++;
      continue;
    }

    const markup = value.slice(index, end + 1);
    const closing = /^<\s*\/\s*([A-Za-z][\w:-]*)[^>]*>$/.exec(markup);
    if (closing) {
      sawElementMarkup = true;
      depth = Math.max(0, depth - 1);
      index = end + 1;
      continue;
    }

    const opening = /^<\s*([A-Za-z][\w:-]*)\b[^>]*>$/.exec(markup);
    if (opening) {
      sawElementMarkup = true;
      const tagName = opening[1].toLowerCase();
      if (!/\/\s*>$/.test(markup) && !RAW_TEXT_VOID_TAGS.has(tagName)) {
        depth++;
      }
      index = end + 1;
      continue;
    }

    if (depth === 0) {
      output += markup;
    }
    index = end + 1;
  }

  return sawElementMarkup ? output : null;
}
