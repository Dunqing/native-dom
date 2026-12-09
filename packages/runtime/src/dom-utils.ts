import { URL } from "./platform/platform.js";
import { ShadowRoot, type Element, type Node } from "./index.js";

export function normalizeSelectorInput(selector: unknown): string {
  if (typeof selector === "symbol") {
    throw new TypeError("Cannot convert a Symbol value to a string");
  }
  if (typeof selector === "function") {
    return normalizeFunctionSelector(String(selector));
  }
  return String(selector);
}

/**
 * Closes what CSS Syntax closes at the end of input without an error: an
 * unterminated string, then open `[` and `(` blocks. Browsers accept
 * `[data-type="page"` and `:is(a` this way.
 */
export function closeUnterminatedSelector(selector: string): string {
  if (!/[[("']/.test(selector)) {
    return selector;
  }
  const closers: string[] = [];
  let quote: string | null = null;
  for (let index = 0; index < selector.length; index++) {
    const character = selector[index];
    if (character === "\\") {
      index++;
    } else if (quote) {
      if (character === quote) {
        quote = null;
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "[") {
      closers.push("]");
    } else if (character === "(") {
      closers.push(")");
    } else if ((character === "]" || character === ")") && closers.at(-1) === character) {
      closers.pop();
    }
  }
  if (!quote && closers.length === 0) {
    return selector;
  }
  return `${selector}${quote ?? ""}${closers.reverse().join("")}`;
}

function normalizeFunctionSelector(value: string): string {
  return value === "() => {}" || value === "()=>{}" ? "() => {\n      }" : value;
}

export function parseNonNegativeInteger(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function serializeNonNegativeNumber(value: unknown, fallback = 0): string {
  const number = Number(value);
  return String(Number.isFinite(number) && number >= 0 ? number : fallback);
}

/**
 * A reflected URL attribute: `value`, the content attribute, resolved against the
 * document's base URL, or "" when the attribute is missing (an empty one resolves to the
 * base URL, as in the HTML Standard and Chromium).
 */
export function resolveElementUrl(element: Element, value: string | null): string {
  if (value === null) {
    return "";
  }
  return resolveUrlAgainst(value, element.ownerDocument?.baseURI ?? "about:blank");
}

/** Parses `value` against `base`, or returns it as it is when that fails. */
export function resolveUrlAgainst(value: string, base: string): string {
  if (base.startsWith("about:") || base.startsWith("data:")) {
    try {
      return new URL(value).href;
    } catch {
      // Relative URLs cannot be resolved against about:blank or data: URLs.
    }
    return value;
  }
  try {
    return new URL(value, base).href;
  } catch {
    return value;
  }
}

export function isShadowIncludingInclusiveAncestor(ancestor: Node, node: Node): boolean {
  for (let current: Node | null = node; current;) {
    if (current === ancestor) {
      return true;
    }
    current = current instanceof ShadowRoot ? current.host : current.parentNode;
  }
  return false;
}
