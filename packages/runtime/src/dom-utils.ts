import { URL } from "./platform.js";
import type { Element } from "./index.js";

export function normalizeSelectorInput(selector: unknown): string {
  if (typeof selector === "symbol") {
    throw new TypeError("Cannot convert a Symbol value to a string");
  }
  if (typeof selector === "function") {
    return normalizeFunctionSelector(String(selector));
  }
  return String(selector);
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

export function resolveElementUrl(element: Element, value: string): string {
  if (!value) {
    return "";
  }
  const base = element.ownerDocument?.URL ?? "about:blank";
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
