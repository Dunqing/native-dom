import {
  CSSMediaRule,
  CSSRule,
  CSSScopeRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  CSSStyleSheet,
  cssMutationVersion
} from "./css.js";
import { Element, SVGElement, type HTMLElement, type Node } from "./index.js";

const computedStyleCache = new WeakMap<
  Element,
  { cssVersion: number; documentVersion: number; style: CSSStyleDeclaration }
>();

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
  const style = computedStyleFor(element);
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

export function computedStyleFor(element: Element): CSSStyleDeclaration {
  const documentVersion = element.ownerDocument?._mutationVersion() ?? -1;
  const cssVersion = cssMutationVersion();
  const cached = computedStyleCache.get(element);
  if (cached?.documentVersion === documentVersion && cached.cssVersion === cssVersion) {
    return cached.style;
  }

  const style = computeStyleFor(element);
  computedStyleCache.set(element, { cssVersion, documentVersion, style });
  return style;
}

function computeStyleFor(element: Element): CSSStyleDeclaration {
  const style = new CSSStyleDeclaration();
  const declarations = new Map<string, CascadedDeclaration>();
  seedInheritedDeclarations(declarations, element);
  seedImportantInheritedDeclarations(declarations, element);
  let order = 0;
  for (const sheet of styleSheetsFor(element)) {
    order = applyStyleSheetRules(declarations, sheet, element, order);
  }
  const inlineStyle = element.getAttribute("style");
  if (inlineStyle) {
    order = applyInlineDeclarations(declarations, inlineStyle, order);
  }
  for (const [name, declaration] of declarations) {
    style.setProperty(name, declaration.value);
  }
  if (element.hasAttribute("hidden")) {
    style.display = "none";
  }
  if (element.localName === "dialog" && !style.display) {
    style.display = element.hasAttribute("open") ? "block" : "none";
  }
  if (!style.display) {
    style.display = defaultDisplayFor(element.localName);
  }
  if (!style.direction) {
    style.direction = "ltr";
  }
  if (!style.fontSize && style.font) {
    style.fontSize = parseFontSize(style.font);
  }
  if (!style.fontSize) {
    style.fontSize = inheritedFontSize(element) || "16px";
  }
  if (!style.font) {
    style.font = `${style.fontSize} "Times New Roman"`;
  }
  if (!style.visibility) {
    style.visibility = inheritedVisibility(element);
  }
  normalizeComputedStyleValues(style, element);
  return style;
}

type CascadedDeclaration = {
  important: boolean;
  order: number;
  specificity: number;
  value: string;
};

function applyStyleSheetRules(
  target: Map<string, CascadedDeclaration>,
  sheet: CSSStyleSheet,
  element: Element,
  order: number
): number {
  for (const rule of sheet.cssRules) {
    if (rule instanceof CSSStyleRule) {
      try {
        const specificity = matchingSelectorSpecificity(element, rule.selectorText);
        if (specificity !== null) {
          order = applyRuleDeclarations(target, rule.style, specificity, order);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      if (mediaRuleMatches(rule, element)) {
        order = applyStyleRules(target, rule.cssRules, element, order);
      }
    } else if (rule instanceof CSSScopeRule) {
      order = applyScopeRules(target, rule, element, order);
    }
  }
  return order;
}

function applyStyleRules(
  target: Map<string, CascadedDeclaration>,
  rules: readonly CSSRule[],
  element: Element,
  order: number
): number {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      try {
        const specificity = matchingSelectorSpecificity(element, rule.selectorText);
        if (specificity !== null) {
          order = applyRuleDeclarations(target, rule.style, specificity, order);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      if (mediaRuleMatches(rule, element)) {
        order = applyStyleRules(target, rule.cssRules, element, order);
      }
    } else if (rule instanceof CSSScopeRule) {
      order = applyScopeRules(target, rule, element, order);
    }
  }
  return order;
}

function styleSheetsFor(element: Element): CSSStyleSheet[] {
  const document = element.ownerDocument;
  const root = element.getRootNode() as
    | (Node & {
        adoptedStyleSheets?: CSSStyleSheet[];
        querySelectorAll?: (selector: string) => Iterable<Element>;
      })
    | null;
  const sheets: CSSStyleSheet[] =
    root && root !== document ? [] : [...(document?.styleSheets ?? [])];
  const documentAdopted = (document as unknown as { adoptedStyleSheets?: CSSStyleSheet[] } | null)
    ?.adoptedStyleSheets;
  if (documentAdopted && (!root || root === document)) {
    sheets.push(...documentAdopted);
  }
  if (root && root !== document) {
    if (typeof root.querySelectorAll === "function") {
      for (const styleElement of root.querySelectorAll("style,link")) {
        const sheet = styleSheetForElement(styleElement);
        if (sheet) {
          sheets.push(sheet);
        }
      }
    }
    if (root.adoptedStyleSheets) {
      sheets.push(...root.adoptedStyleSheets);
    }
  }
  const shadowRoot = (element as unknown as { shadowRoot?: typeof root }).shadowRoot;
  if (shadowRoot && typeof shadowRoot.querySelectorAll === "function") {
    for (const styleElement of shadowRoot.querySelectorAll("style,link")) {
      const sheet = styleSheetForElement(styleElement);
      if (sheet) {
        sheets.push(sheet);
      }
    }
    if (shadowRoot.adoptedStyleSheets) {
      sheets.push(...shadowRoot.adoptedStyleSheets);
    }
  }
  return sheets;
}

function styleSheetForElement(element: Element): CSSStyleSheet | null {
  return (
    (element as unknown as { sheet?: CSSStyleSheet | null }).sheet ??
    (element.localName === "style" ? new CSSStyleSheet(element.textContent) : null)
  );
}

function seedInheritedDeclarations(
  target: Map<string, CascadedDeclaration>,
  element: Element
): void {
  const root = element.getRootNode() as { host?: Element } | null;
  const parent = element.parentElement ?? root?.host ?? null;
  if (!parent || !isConnectedForStyle(parent)) {
    return;
  }
  const parentStyle = computedStyleFor(parent);
  for (const property of inheritedComputedProperties) {
    const value = parentStyle.getPropertyValue(property);
    if (value) {
      target.set(property, { important: false, order: -1, specificity: -1, value });
    }
  }
  for (let index = 0; index < parentStyle.length; index++) {
    const property = parentStyle.item(index);
    if (property.startsWith("--")) {
      const value = parentStyle.getPropertyValue(property);
      target.set(property, { important: false, order: -1, specificity: -1, value });
    }
  }
}

const inheritedComputedProperties = ["color", "direction", "font", "font-size", "visibility"];

function isConnectedForStyle(element: Element): boolean {
  return (
    element.isConnected ||
    Boolean((element.getRootNode() as { host?: Element } | null)?.host?.isConnected)
  );
}

function seedImportantInheritedDeclarations(
  target: Map<string, CascadedDeclaration>,
  element: Element
): void {
  let ancestor = element.parentElement;
  while (ancestor) {
    let order = -1_000;
    for (const sheet of styleSheetsFor(ancestor)) {
      order = applyInheritedImportantRules(target, sheet.cssRules, ancestor, order);
    }
    ancestor = ancestor.parentElement;
  }
}

function applyInheritedImportantRules(
  target: Map<string, CascadedDeclaration>,
  rules: readonly CSSRule[],
  element: Element,
  order: number
): number {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      const specificity = matchingSelectorSpecificity(element, rule.selectorText);
      if (specificity !== null) {
        order = applyRuleDeclarations(target, rule.style, specificity, order, true);
      }
    } else if (rule instanceof CSSMediaRule && mediaRuleMatches(rule, element)) {
      order = applyInheritedImportantRules(target, rule.cssRules, element, order);
    } else if (rule instanceof CSSScopeRule) {
      order = applyInheritedImportantRules(target, rule.cssRules, element, order);
    }
  }
  return order;
}

function applyScopeRules(
  target: Map<string, CascadedDeclaration>,
  rule: CSSScopeRule,
  element: Element,
  order: number
): number {
  const scope = matchingScopeRoot(rule.conditionText, element);
  if (!scope) {
    return order;
  }
  const limitSelector = scopeLimitSelector(rule.conditionText);
  for (const child of rule.cssRules) {
    if (!(child instanceof CSSStyleRule)) {
      continue;
    }
    const selector = child.selectorText.trim();
    const matchesScope = selector === ":scope" && element === scope;
    const limited = Boolean(limitSelector && element.matches(limitSelector));
    const matchesDescendant =
      !matchesScope && !limited && element.matches(normalizeComputedSelector(selector));
    if (matchesScope || matchesDescendant) {
      order = applyRuleDeclarations(target, child.style, selectorSpecificity(selector), order);
    }
  }
  return order;
}

function matchingScopeRoot(conditionText: string, element: Element): Element | null {
  const selector = conditionText.match(/^\(([^)]*)\)/)?.[1]?.trim();
  if (!selector) {
    return null;
  }
  let current: Element | null = element;
  while (current) {
    if (current.matches(selector)) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

function scopeLimitSelector(conditionText: string): string {
  return conditionText.match(/\bto\s*\(([^)]*)\)/)?.[1]?.trim() ?? "";
}

function applyInlineDeclarations(
  target: Map<string, CascadedDeclaration>,
  cssText: string,
  order: number
): number {
  return applyRuleDeclarations(target, new CSSStyleDeclaration(cssText), 10_000, order);
}

function applyRuleDeclarations(
  target: Map<string, CascadedDeclaration>,
  declarations: CSSStyleDeclaration,
  specificity: number,
  order: number,
  inheritedImportantOnly = false
): number {
  for (const declaration of declarations.cssText.split(";")) {
    const [rawName, ...rawValue] = declaration.split(":");
    if (!rawName || rawValue.length === 0) {
      continue;
    }
    const name = rawName.trim();
    const parsed = parseDeclarationValue(rawValue.join(":").trim());
    if (
      inheritedImportantOnly &&
      (!parsed.important ||
        (!inheritedComputedProperties.includes(name) && !name.trim().startsWith("--")))
    ) {
      continue;
    }
    setCascadedDeclaration(target, name, parsed.value, {
      important: parsed.important,
      order: order++,
      specificity
    });
    if (name.trim().toLowerCase() === "font") {
      const fontSize = parseFontSize(parsed.value);
      if (fontSize) {
        setCascadedDeclaration(target, "font-size", fontSize, {
          important: parsed.important,
          order: order++,
          specificity
        });
      }
    }
  }
  return order;
}

function parseDeclarationValue(value: string): { important: boolean; value: string } {
  const important = /!\s*important\s*$/i.test(value);
  return {
    important,
    value: important ? value.replace(/!\s*important\s*$/i, "").trim() : value
  };
}

function setCascadedDeclaration(
  target: Map<string, CascadedDeclaration>,
  name: string,
  value: string,
  next: Omit<CascadedDeclaration, "value">
): void {
  const previous = target.get(name);
  if (
    previous &&
    (previous.important !== next.important
      ? previous.important
      : previous.specificity !== next.specificity
        ? previous.specificity > next.specificity
        : previous.order > next.order)
  ) {
    return;
  }
  target.set(name, { ...next, value });
}

function matchingSelectorSpecificity(element: Element, selectorText: string): number | null {
  let best: number | null = null;
  for (const selector of selectorText.split(",")) {
    if (shadowSelectorMatches(element, selector)) {
      const specificity = selectorSpecificity(selector);
      best = best === null ? specificity : Math.max(best, specificity);
      continue;
    }
    const normalized = normalizeComputedSelector(selector);
    if (!normalized) {
      continue;
    }
    if (
      selectorTargetsPseudoElement(normalized) ||
      !rightmostCompoundCouldMatch(element, normalized)
    ) {
      continue;
    }
    try {
      if (element.matches(normalized)) {
        const specificity = selectorSpecificity(selector);
        best = best === null ? specificity : Math.max(best, specificity);
      }
    } catch {
      continue;
    }
  }
  return best;
}

function selectorTargetsPseudoElement(selector: string): boolean {
  return /(^|[^:])::[\w-]+|(^|[^:]):(?:after|before|first-letter|first-line)\b/i.test(selector);
}

function rightmostCompoundCouldMatch(element: Element, selector: string): boolean {
  const compound = rightmostCompoundSelector(selector);
  if (!compound || compound === "*") {
    return true;
  }
  const filtered = compound.replace(/:(?:has|is|not|where)\([^()]*\)/g, "");
  const typeMatch = filtered.match(/^([a-zA-Z][\w-]*|\*)/);
  if (typeMatch && typeMatch[1] !== "*" && typeMatch[1].toLowerCase() !== element.localName) {
    return false;
  }
  for (const idMatch of filtered.matchAll(/#(-?(?:[\w-]|\\.)+)/g)) {
    const id = idMatch[1];
    if (!id.includes("\\") && element.id !== id) {
      return false;
    }
  }
  for (const classMatch of filtered.matchAll(/\.(-?(?:[\w-]|\\.)+)/g)) {
    const className = classMatch[1];
    if (!className.includes("\\") && !element.classList.contains(className)) {
      return false;
    }
  }
  for (const attrMatch of filtered.matchAll(/\[\s*([^\s~|^$*=\]]+)/g)) {
    const attributeName = attrMatch[1];
    if (
      !attributeName.includes("\\") &&
      !attributeName.includes("|") &&
      !element.hasAttribute(attributeName)
    ) {
      return false;
    }
  }
  return true;
}

function rightmostCompoundSelector(selector: string): string {
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let index = selector.length - 1; index >= 0; index--) {
    const char = selector[index];
    if (char === "]") {
      bracketDepth++;
    } else if (char === "[") {
      bracketDepth--;
    } else if (char === ")") {
      parenDepth++;
    } else if (char === "(") {
      parenDepth--;
    } else if (
      bracketDepth === 0 &&
      parenDepth === 0 &&
      (char === ">" || char === "+" || char === "~" || /\s/.test(char))
    ) {
      return selector.slice(index + 1).trim();
    }
  }
  return selector.trim();
}

function shadowSelectorMatches(element: Element, selector: string): boolean {
  const trimmed = selector.trim();
  if (!trimmed.includes(":host")) {
    return false;
  }
  const host = shadowHostForElement(element);
  if (!host) {
    return false;
  }
  const contextMatch = trimmed.match(/^:host-context\(([^)]*)\)(.*)$/);
  if (contextMatch) {
    if (!hostMatchesContext(host, contextMatch[1])) {
      return false;
    }
    return shadowHostTailMatches(element, host, contextMatch[2]);
  }
  const hostMatch = trimmed.match(/^:host(?:\(([^)]*)\))?(.*)$/);
  if (hostMatch) {
    const [, hostSelector = "", tail = ""] = hostMatch;
    return (
      hostMatchesContext(host, hostSelector) && shadowHostTailMatches(element, host, tail)
    );
  }
  return false;
}

function shadowHostForElement(element: Element): Element | null {
  const root = element.getRootNode() as { host?: Element } | null;
  const ownShadowRoot =
    (element as unknown as Record<symbol, { host?: Element } | undefined>)[
      Symbol.for("shadowRoot")
    ] ?? (element as unknown as { shadowRoot?: { host?: Element } }).shadowRoot;
  return root?.host ?? ownShadowRoot?.host ?? (ownShadowRoot ? element : null);
}

function shadowHostTailMatches(element: Element, host: Element, tail: string): boolean {
  const trimmed = tail.trim();
  if (!trimmed) {
    return element === host;
  }
  if (element === host) {
    return false;
  }
  if (trimmed.startsWith(">")) {
    return shadowDirectTailMatches(element, trimmed.slice(1).trim());
  }
  if (trimmed.startsWith("+") || trimmed.startsWith("~")) {
    return false;
  }
  return element.matches(trimmed);
}

function shadowDirectTailMatches(element: Element, selector: string): boolean {
  const root = element.getRootNode();
  if (element.parentNode === root && element.matches(selector)) {
    return true;
  }
  const firstSelector = firstCompoundSelector(selector);
  if (!firstSelector) {
    return false;
  }
  let current = element.parentElement;
  while (current && current.parentNode !== root) {
    current = current.parentElement;
  }
  return Boolean(current?.matches(firstSelector) && element.matches(selector));
}

function firstCompoundSelector(selector: string): string {
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let index = 0; index < selector.length; index++) {
    const char = selector[index];
    if (char === "[") {
      bracketDepth++;
    } else if (char === "]") {
      bracketDepth--;
    } else if (char === "(") {
      parenDepth++;
    } else if (char === ")") {
      parenDepth--;
    } else if (
      bracketDepth === 0 &&
      parenDepth === 0 &&
      (char === ">" || char === "+" || char === "~" || /\s/.test(char))
    ) {
      return selector.slice(0, index).trim();
    }
  }
  return selector.trim();
}

function hostMatchesContext(host: Element, selector: string): boolean {
  const normalized = selector.replace(/:root\s*/g, "").trim();
  return !normalized || host.matches(normalized) || Boolean(host.closest(normalized));
}

function normalizeComputedSelector(selector: string): string {
  return selector
    .trim()
    .replace(/:where\(([^()]*)\)/g, "$1")
    .replace(/:is\(([^()]*)\)/g, "$1")
    .replace(/:scope/g, ":root");
}

function selectorSpecificity(selector: string): number {
  const withoutWhere = selector.replace(/:where\([^)]*\)/g, "");
  const idCount = (withoutWhere.match(/#[\w-]+/g) ?? []).length;
  const classLikeCount = (withoutWhere.match(/(\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+)/g) ?? []).length;
  const typeCount = (withoutWhere.match(/(^|[\s>+~])([a-zA-Z][\w-]*)/g) ?? []).length;
  return idCount * 100 + classLikeCount * 10 + typeCount;
}

function mediaRuleMatches(rule: CSSMediaRule, element: Element): boolean {
  const window = element.ownerDocument?.defaultView;
  if (!window) {
    return true;
  }
  const conditions = [...rule.conditionText.matchAll(/\(([^)]+)\)/g)].map((match) => match[1]);
  if (conditions.length === 0) {
    return true;
  }
  return conditions.every((condition) => {
    const [rawFeature, rawValue = ""] = condition.split(":");
    const feature = rawFeature.trim().toLowerCase();
    const value = cssLengthToPixels(rawValue.trim(), element, 16);
    switch (feature) {
      case "min-width":
        return window.innerWidth >= value;
      case "max-width":
        return window.innerWidth <= value;
      case "width":
        return window.innerWidth === value;
      case "min-height":
        return window.innerHeight >= value;
      case "max-height":
        return window.innerHeight <= value;
      case "height":
        return window.innerHeight === value;
      default:
        return true;
    }
  });
}

function inheritedFontSize(element: Element): string {
  const parent = element.parentElement;
  return parent?.isConnected ? computedStyleFor(parent).fontSize : "";
}

function normalizeComputedStyleValues(style: CSSStyleDeclaration, element: Element): void {
  if (style.font && !style.fontSize) {
    style.fontSize = parseFontSize(style.font);
  }
  const disableRendering = Boolean(
    element.ownerDocument?.defaultView?.happyDOM?.settings.disableComputedStyleRendering ||
    (element.ownerDocument?.defaultView as unknown as Record<symbol, unknown> | undefined)?.[
      Symbol.for("native-dom.disableComputedStyleRendering")
    ]
  );
  for (let index = 0; index < style.length; index++) {
    const property = style.item(index);
    let value = resolveCssVariables(style.getPropertyValue(property), style);
    if (!disableRendering) {
      value = convertCssMeasurements(value, element, style);
    }
    value = normalizeComputedValue(property, value);
    style.setProperty(property, value);
  }
  if (style.font && style.fontSize) {
    style.font = normalizeComputedValue("font", replaceFontSize(style.font, style.fontSize));
  }
}

function resolveCssVariables(value: string, style: CSSStyleDeclaration): string {
  let resolved = value;
  for (let depth = 0; depth < 20; depth++) {
    const start = resolved.lastIndexOf("var(");
    if (start === -1) {
      break;
    }
    const end = findFunctionEnd(resolved, start + 3);
    if (end === -1) {
      return "";
    }
    const content = resolved.slice(start + 4, end);
    const [name, fallback = ""] = splitCssFunctionArguments(content);
    const replacement = style.getPropertyValue(name.trim()) || fallback.trim();
    if (!replacement) {
      return "";
    }
    resolved = resolved.slice(0, start) + replacement + resolved.slice(end + 1);
  }
  return resolved.trim();
}

function findFunctionEnd(source: string, openParen: number): number {
  let depth = 0;
  for (let index = openParen; index < source.length; index++) {
    if (source[index] === "(") {
      depth++;
    } else if (source[index] === ")") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function splitCssFunctionArguments(content: string): [string, string?] {
  let depth = 0;
  for (let index = 0; index < content.length; index++) {
    if (content[index] === "(") {
      depth++;
    } else if (content[index] === ")") {
      depth--;
    } else if (content[index] === "," && depth === 0) {
      return [content.slice(0, index), content.slice(index + 1)];
    }
  }
  return [content];
}

function convertCssMeasurements(
  value: string,
  element: Element,
  style: CSSStyleDeclaration
): string {
  return value.replace(
    /(-?\d*\.?\d+)(rem|em|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q)\b/gi,
    (_match, raw, unit) => {
      const pixels = cssLengthToPixels(`${raw}${unit}`, element, pixelValue(style.fontSize) || 16);
      return `${trimPixelValue(pixels)}px`;
    }
  );
}

function cssLengthToPixels(value: string, element: Element, emSize: number): number {
  const match = value
    .trim()
    .match(/^(-?\d*\.?\d+)(rem|em|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q|px|%)$/i);
  if (!match) {
    return Number.NaN;
  }
  const number = Number(match[1]);
  const unit = match[2].toLowerCase();
  const window = element.ownerDocument?.defaultView;
  switch (unit) {
    case "px":
      return number;
    case "%":
      return (number / 100) * emSize;
    case "rem":
      return number * rootFontSize(element);
    case "em":
      return number * emSize;
    case "vw":
      return number * ((window?.innerWidth ?? 0) / 100);
    case "vh":
      return number * ((window?.innerHeight ?? 0) / 100);
    case "vmin":
      return number * (Math.min(window?.innerWidth ?? 0, window?.innerHeight ?? 0) / 100);
    case "vmax":
      return number * (Math.max(window?.innerWidth ?? 0, window?.innerHeight ?? 0) / 100);
    case "cm":
      return number * 37.7812;
    case "mm":
      return number * 3.7781;
    case "in":
      return number * 96;
    case "pt":
      return number * 1.3281;
    case "pc":
      return number * 16;
    case "q":
      return number * 0.945;
    default:
      return Number.NaN;
  }
}

function rootFontSize(element: Element): number {
  const root = element.ownerDocument?.documentElement;
  if (!root || root === element) {
    return 16;
  }
  const fontSize = computedStyleFor(root).fontSize;
  if (fontSize.trim().endsWith("%")) {
    return cssLengthToPixels(fontSize, element, 16) || 16;
  }
  return pixelValue(fontSize) || 16;
}

function trimPixelValue(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}

function normalizeComputedValue(name: string, value: string): string {
  if (name === "font") {
    return value
      .replace(/\s*\/\s*/g, " / ")
      .replace(/,\s*/g, ", ")
      .replace(/"([A-Za-z]+)"/g, "$1");
  }
  return value;
}

function parseFontSize(font: string): string {
  return font.trim().match(/^-?\d*\.?\d+(?:px|rem|em|pt|pc|cm|mm|q|%)\b/i)?.[0] ?? "";
}

function replaceFontSize(font: string, fontSize: string): string {
  return font.replace(/^\s*-?\d*\.?\d+(?:px|rem|em|pt|pc|cm|mm|q)(?:\s*\/\s*[\d.]+)?/i, (match) => {
    const slash = match.match(/\/\s*[\d.]+/);
    return slash ? `${fontSize} ${slash[0]}` : fontSize;
  });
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
