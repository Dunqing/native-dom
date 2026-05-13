import {
  CSSMediaRule,
  CSSRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  CSSStyleSheet
} from "./css.js";
import { Element, SVGElement, type HTMLElement, type Node } from "./index.js";

export function inheritedVisibility(element: Element): string {
  let current: Element | null = element;
  while (current) {
    const visibility = new CSSStyleDeclaration(current.getAttribute("style") ?? "").visibility;
    if (visibility) {
      return visibility;
    }
    current = current.parentElement;
  }
  return "";
}

export function defaultDisplayFor(localName: string): string {
  switch (localName) {
    case "body":
    case "div":
    case "form":
    case "main":
    case "option":
    case "p":
    case "section":
      return "block";
    case "button":
    case "input":
    case "select":
    case "textarea":
      return "inline-block";
    case "table":
      return "table";
    case "tbody":
      return "table-row-group";
    case "tr":
      return "table-row";
    case "th":
    case "td":
      return "table-cell";
    default:
      return "";
  }
}

export function normalizeScrollValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function applyElementScroll(
  element: Element,
  functionName: "scroll" | "scrollBy" | "scrollTo",
  first: number | ScrollToOptions | undefined,
  second: number | undefined,
  relative: boolean,
  receiverName = "Element"
): void {
  const options = parseScrollArguments(functionName, first, second, receiverName);
  const commit = () => {
    if (options.left !== undefined) {
      element.scrollLeft = relative
        ? element.scrollLeft + normalizeScrollValue(options.left)
        : normalizeScrollValue(options.left);
    }
    if (options.top !== undefined) {
      element.scrollTop = relative
        ? element.scrollTop + normalizeScrollValue(options.top)
        : normalizeScrollValue(options.top);
    }
  };
  if (options.behavior === "smooth") {
    globalThis.setTimeout(commit, 0);
    return;
  }
  commit();
}

function parseScrollArguments(
  functionName: "scroll" | "scrollBy" | "scrollTo",
  first: number | ScrollToOptions | undefined,
  second: number | undefined,
  receiverName: string
): { behavior?: ScrollBehavior; left?: number; top?: number } {
  if (first === undefined) {
    return {};
  }
  if (typeof first === "object" && first !== null) {
    return {
      behavior: first.behavior,
      left: first.left,
      top: first.top
    };
  }
  if (second === undefined) {
    throw new TypeError(
      `Failed to execute '${functionName}' on '${receiverName}': The provided value is not of type 'ScrollToOptions'.`
    );
  }
  return {
    left: first,
    top: second
  };
}

export function elementBox(element: Element): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  if (elementDisplay(element) === "none") {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const style = inlineStyleFor(element);
  return {
    left: pixelValue(style.getPropertyValue("left")),
    top: pixelValue(style.getPropertyValue("top")),
    width: pixelValue(style.getPropertyValue("width")),
    height: pixelValue(style.getPropertyValue("height"))
  };
}

export function elementDisplay(element: Element): string {
  if (element.hasAttribute("hidden")) {
    return "none";
  }
  return computedStyleFor(element).display;
}

function inlineStyleFor(element: Element): CSSStyleDeclaration {
  return new CSSStyleDeclaration(element.getAttribute("style") ?? "");
}

export function computedStyleFor(element: Element): CSSStyleDeclaration {
  const style = new CSSStyleDeclaration();
  for (const sheet of element.ownerDocument?.styleSheets ?? []) {
    applyStyleSheetRules(style, sheet, element);
  }
  const inlineStyle = element.getAttribute("style");
  if (inlineStyle) {
    appendCssText(style, inlineStyle);
  }
  if (element.hasAttribute("hidden")) {
    style.display = "none";
  }
  if (!style.display) {
    style.display = defaultDisplayFor(element.localName);
  }
  if (!style.visibility) {
    style.visibility = inheritedVisibility(element);
  }
  return style;
}

function applyStyleSheetRules(
  target: CSSStyleDeclaration,
  sheet: CSSStyleSheet,
  element: Element
): void {
  for (const rule of sheet.cssRules) {
    if (rule instanceof CSSStyleRule) {
      try {
        if (element.matches(rule.selectorText)) {
          appendCssText(target, rule.style.cssText);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      applyStyleRules(target, rule.cssRules, element);
    }
  }
}

function applyStyleRules(
  target: CSSStyleDeclaration,
  rules: readonly CSSRule[],
  element: Element
): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      try {
        if (element.matches(rule.selectorText)) {
          appendCssText(target, rule.style.cssText);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      applyStyleRules(target, rule.cssRules, element);
    }
  }
}

export function renderedInnerText(element: HTMLElement): string {
  if (!element.isConnected) {
    return element.textContent;
  }
  if (element.localName === "script" || element.localName === "style") {
    return element.textContent;
  }
  const parts: string[] = [];
  collectRenderedInnerText(element, "", parts, true);
  return parts.join("").replace(/^\n+|\n+$/g, "");
}

function collectRenderedInnerText(
  node: Node,
  inheritedTextTransform: string,
  parts: string[],
  isRoot = false
): boolean {
  if (node.nodeType === 3) {
    const text = applyTextTransform(node.textContent, inheritedTextTransform);
    if (text === "") {
      return false;
    }
    parts.push(text);
    return true;
  }

  if (!(node instanceof Element)) {
    let produced = false;
    for (const child of node.childNodes) {
      produced = collectRenderedInnerText(child, inheritedTextTransform, parts) || produced;
    }
    return produced;
  }

  if (
    node.localName === "script" ||
    node.localName === "style" ||
    node.localName === "svg" ||
    node instanceof SVGElement
  ) {
    return false;
  }

  const style = computedStyleFor(node);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }

  const display = style.display || defaultDisplayFor(node.localName);
  const isBlock = !isRoot && isInnerTextBlockDisplay(display);
  const textTransform = style.getPropertyValue("text-transform") || inheritedTextTransform;
  if (isBlock && hasRenderedInnerText(parts)) {
    appendInnerTextLineBreak(parts);
  }

  let produced = false;
  for (const child of node.childNodes) {
    produced = collectRenderedInnerText(child, textTransform, parts) || produced;
  }

  if (isBlock && produced) {
    appendInnerTextLineBreak(parts);
  }
  return produced;
}

function hasRenderedInnerText(parts: readonly string[]): boolean {
  return parts.some((part) => part !== "\n" && part !== "");
}

function appendInnerTextLineBreak(parts: string[]): void {
  if (parts.length > 0 && !parts[parts.length - 1].endsWith("\n")) {
    parts.push("\n");
  }
}

function isInnerTextBlockDisplay(display: string): boolean {
  return (
    display === "block" ||
    display === "flex" ||
    display === "grid" ||
    display === "list-item" ||
    display === "table" ||
    display === "table-row" ||
    display === "table-cell"
  );
}

function applyTextTransform(text: string, transform: string): string {
  switch (transform) {
    case "uppercase":
      return text.toUpperCase();
    case "lowercase":
      return text.toLowerCase();
    case "capitalize":
      return text.replace(
        /(^|[\t\n\f\r ])([^\t\n\f\r ])/g,
        (_match, prefix: string, char: string) => `${prefix}${char.toUpperCase()}`
      );
    default:
      return text;
  }
}

function appendCssText(target: CSSStyleDeclaration, cssText: string): void {
  target.cssText = [target.cssText, cssText].filter(Boolean).join(" ");
}

function pixelValue(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
