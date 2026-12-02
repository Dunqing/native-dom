// matchMedia's media query evaluation.
import { happyDOMApiOf } from "../internal-symbols.js";
import type { Window } from "./window.js";

/** Evaluates a query that normalizeMediaQuery already normalized. */
export function evaluateMediaQuery(normalized: string, window: Window): boolean {
  return (
    Boolean(normalized) &&
    normalized.split(",").some((part) => evaluateMediaQueryPart(part, window))
  );
}

export function normalizeMediaQuery(query: string): string {
  let normalized = String(query)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s*:\s*/g, ": ")
    .replace(/\s*(<=|>=|<|>)\s*/g, " $1 ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) {
    return "";
  }
  if (
    !normalized.includes("(") &&
    /^[a-z-]+$/.test(normalized) &&
    !["all", "print", "screen"].includes(normalized)
  ) {
    return "";
  }
  const open = normalized.split("(").length - 1;
  const close = normalized.split(")").length - 1;
  if (open > close) {
    if (!normalized.includes(" and (")) {
      return "not all";
    }
    normalized += ")".repeat(open - close);
  } else if (close > open) {
    return "not all";
  }
  return normalized;
}

function evaluateMediaQueryPart(query: string, window: Window): boolean {
  let normalized = query.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (normalized.startsWith("not ")) {
    return !evaluateMediaQueryPart(normalized.slice(4), window);
  }
  const mediaType = normalized.match(/^(only\s+)?([a-z-]+)(\s+and\s+)?/);
  if (mediaType && !mediaType[0].startsWith("(")) {
    if (!mediaTypeMatches(mediaType[2], window)) {
      return false;
    }
    normalized = normalized.slice(mediaType[0].length);
  }
  if (!normalized) {
    return true;
  }
  const conditions = [...normalized.matchAll(/\(([^)]+)\)/g)].map((match) => match[1]);
  if (conditions.length === 0) {
    return false;
  }
  return conditions.every((condition) => evaluateMediaCondition(condition.trim(), window));
}

function evaluateMediaCondition(condition: string, window: Window): boolean {
  const rangeResult = evaluateMediaRangeCondition(condition, window);
  if (rangeResult !== null) {
    return rangeResult;
  }
  const [rawFeature, rawValue = ""] = condition.split(":");
  const feature = rawFeature.trim();
  const value = rawValue.trim();
  switch (feature) {
    case "min-width":
      return !value || window._viewportWidth >= parseMediaLength(value, window, "width");
    case "max-width":
      return !value || window._viewportWidth <= parseMediaLength(value, window, "width");
    case "width":
      return !value || window._viewportWidth === parseMediaLength(value, window, "width");
    case "min-height":
      return !value || window._viewportHeight >= parseMediaLength(value, window, "height");
    case "max-height":
      return !value || window._viewportHeight <= parseMediaLength(value, window, "height");
    case "height":
      return !value || window._viewportHeight === parseMediaLength(value, window, "height");
    case "orientation":
      return (
        !value ||
        value === (window._viewportWidth >= window._viewportHeight ? "landscape" : "portrait")
      );
    case "prefers-color-scheme":
      return !value || value === mediaDeviceSetting(window, "prefersColorScheme", "light");
    case "forced-colors": {
      const forcedColors = mediaDeviceSetting(window, "forcedColors", "none");
      return value ? value === forcedColors : forcedColors !== "none";
    }
    case "prefers-reduced-motion": {
      const reducedMotion = mediaDeviceSetting(window, "prefersReducedMotion", "no-preference");
      return value ? value === reducedMotion : reducedMotion === "reduce";
    }
    case "hover":
      return value ? value === mediaDeviceSetting(window, "hover", "hover") : true;
    case "pointer":
    case "any-pointer":
      return value ? value === mediaDeviceSetting(window, feature, "fine") : true;
    case "display-mode":
      return value ? value === mediaDeviceSetting(window, "displayMode", "browser") : true;
    case "min-aspect-ratio":
      return !value || mediaAspectRatio(window) >= parseMediaRatio(value);
    case "max-aspect-ratio":
      return !value || mediaAspectRatio(window) <= parseMediaRatio(value);
    case "aspect-ratio":
      return !value || mediaAspectRatio(window) === parseMediaRatio(value);
    default:
      return false;
  }
}

function mediaTypeMatches(type: string, window: Window): boolean {
  return type === "all" || type === mediaDeviceSetting(window, "mediaType", "screen");
}

function mediaDeviceSetting(window: Window, key: string, fallback: string): string {
  const device = happyDOMApiOf(window)!.settings.device;
  if (device && typeof device === "object" && key in device) {
    return String((device as Record<string, unknown>)[key]).toLowerCase();
  }
  return fallback;
}

const leftMediaRange = /^(.+?)\s*(<=|<|>=|>)\s*(width|height)(?:\s*(<=|<|>=|>)\s*(.+))?$/;
const rightMediaRange = /^(width|height)\s*(<=|<|>=|>)\s*(.+)$/;

function evaluateMediaRangeCondition(condition: string, window: Window): boolean | null {
  const leftFeature = condition.match(leftMediaRange);
  if (leftFeature) {
    const feature = leftFeature[3] as "width" | "height";
    const actual = mediaFeatureSize(window, feature);
    const left = parseMediaLength(leftFeature[1], window, feature);
    if (!Number.isFinite(left)) {
      return false;
    }
    let matches = compareMediaRange(left, leftFeature[2], actual);
    if (leftFeature[4] && leftFeature[5]) {
      const right = parseMediaLength(leftFeature[5], window, feature);
      matches =
        matches && Number.isFinite(right) && compareMediaRange(actual, leftFeature[4], right);
    }
    return matches;
  }
  const rightFeature = condition.match(rightMediaRange);
  if (rightFeature) {
    const feature = rightFeature[1] as "width" | "height";
    const actual = mediaFeatureSize(window, feature);
    const right = parseMediaLength(rightFeature[3], window, feature);
    return Number.isFinite(right) && compareMediaRange(actual, rightFeature[2], right);
  }
  return null;
}

function compareMediaRange(left: number, operator: string, right: number): boolean {
  switch (operator) {
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    default:
      return false;
  }
}

function mediaFeatureSize(window: Window, feature: "height" | "width"): number {
  return feature === "width" ? window._viewportWidth : window._viewportHeight;
}

function parseMediaLength(value: string, window: Window, viewportAxis: "height" | "width"): number {
  const match = value.trim().match(/^(-?(?:\d+|\d*\.\d+))(px|rem|em|vw|vh|vmin|vmax)$/);
  if (!match) {
    return Number.NaN;
  }
  const numeric = Number(match[1]);
  switch (match[2]) {
    case "px":
      return numeric;
    case "rem":
    case "em":
      return numeric * mediaRootFontSize(window);
    case "vw":
      return (numeric * window._viewportWidth) / 100;
    case "vh":
      return (numeric * window._viewportHeight) / 100;
    case "vmin":
      return (numeric * Math.min(window._viewportWidth, window._viewportHeight)) / 100;
    case "vmax":
      return (numeric * Math.max(window._viewportWidth, window._viewportHeight)) / 100;
    default:
      return viewportAxis === "width" ? window._viewportWidth : window._viewportHeight;
  }
}

function mediaRootFontSize(window: Window): number {
  if (happyDOMApiOf(window)!.settings.disableComputedStyleRendering) {
    return 16;
  }
  const fontSize = window.document.documentElement.style.fontSize;
  const parsed = fontSize.match(/^(-?(?:\d+|\d*\.\d+))px$/);
  return parsed ? Number(parsed[1]) : 16;
}

function mediaAspectRatio(window: Window): number {
  return window._viewportWidth / window._viewportHeight;
}

function parseMediaRatio(value: string): number {
  const match = value.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (!match) {
    return Number.NaN;
  }
  return Number(match[1]) / Number(match[2]);
}
