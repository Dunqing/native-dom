#!/usr/bin/env node
// Generates packages/runtime/src/css/properties.generated.ts from the W3C's
// machine-readable CSS data in @webref/css, pinned in the workspace catalog.
// Run `node scripts/generate-css-properties.mjs` after updating the pin and
// commit the output; the runtime does not depend on @webref/css. With
// `--check` it only verifies that the committed output is current.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "package.json"));
const webrefDir = dirname(require.resolve("@webref/css/package.json"));
const webrefVersion = JSON.parse(readFileSync(join(webrefDir, "package.json"), "utf8")).version;
const css = JSON.parse(readFileSync(join(webrefDir, "css.json"), "utf8"));
const output = join(root, "packages/runtime/src/css/properties.generated.ts");

const properties = new Map(css.properties.map((property) => [property.name, property]));
const types = new Map(css.types.filter((type) => type.syntax).map((type) => [type.name, type]));

// The value syntax of a property, following legacy aliases.
function propertySyntax(name) {
  const property = properties.get(name);
  if (!property) {
    return undefined;
  }
  if (property.legacyAliasOf) {
    return propertySyntax(property.legacyAliasOf);
  }
  return property.syntax;
}

// Splits `syntax` at top-level occurrences of the `|` combinator.
function alternatives(syntax) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < syntax.length; index++) {
    const character = syntax[index];
    if (character === "[" || character === "(" || character === "<") {
      depth++;
    } else if (character === "]" || character === ")" || character === ">") {
      depth--;
    } else if (
      character === "|" &&
      syntax[index + 1] !== "|" &&
      syntax[index - 1] !== "|" &&
      depth === 0
    ) {
      parts.push(syntax.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(syntax.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

// The first component of a juxtaposition such as `<color> [auto | <color>]?`,
// or the whole term when it combines components with `&&` or `||`, whose
// first component does not stand alone.
function leadingComponent(term) {
  let depth = 0;
  for (let index = 0; index < term.length; index++) {
    const character = term[index];
    if (character === "[" || character === "(" || character === "<") {
      depth++;
    } else if (character === "]" || character === ")" || character === ">") {
      depth--;
    } else if (depth === 0 && (term.startsWith("&&", index) || term.startsWith("||", index))) {
      return term;
    } else if (depth === 0 && /\s/.test(character)) {
      const rest = term.slice(index);
      return /^\s*(?:[#?+*!]|\{)/.test(rest) || /&&|\|\|/.test(rest) ? term : term.slice(0, index);
    }
  }
  return term;
}

// The referenced syntax of a lone `<type>` or `<'property'>` term, with
// multipliers and range restrictions dropped, or undefined for other terms.
function loneTermSyntax(term) {
  const text = leadingComponent(term.trim())
    .replace(/(?:[#?+*!]|\{[^}]*\})+$/, "")
    .trim();
  if (/^\[.*\]$/s.test(text) && alternatives(text.slice(1, -1)).length > 0) {
    return { syntax: text.slice(1, -1) };
  }
  const property = /^<'([\w-]+)'>$/.exec(text);
  if (property) {
    return { name: `'${property[1]}'`, syntax: propertySyntax(property[1]) };
  }
  const type = /^<([\w-]+(?:\(\))?)(?:\s+\[[^\]]*\])?>$/.exec(text);
  if (type) {
    return { name: type[1], syntax: types.get(type[1])?.syntax };
  }
  return undefined;
}

// Whether some alternative of `syntax` is, by itself, a value of one of
// the `targets` types, directly or through other lone types.
function acceptsAlone(syntax, targets, seen = new Set()) {
  if (!syntax) {
    return false;
  }
  return alternatives(syntax).some((alternative) => {
    const term = loneTermSyntax(alternative);
    if (!term) {
      return false;
    }
    if (term.name && targets.has(term.name)) {
      return true;
    }
    const key = term.name ?? term.syntax;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return acceptsAlone(term.syntax, targets, seen);
  });
}

// Every type and property a syntax can reach.
function reachableTerms(syntax, found = new Set()) {
  for (const match of syntax?.matchAll(/<'([\w-]+)'>|<([\w-]+(?:\(\))?)(?:\s+\[[^\]]*\])?>/g) ??
    []) {
    const key = match[1] ? `'${match[1]}'` : match[2];
    if (found.has(key)) {
      continue;
    }
    found.add(key);
    reachableTerms(match[1] ? propertySyntax(match[1]) : types.get(match[2])?.syntax, found);
  }
  return found;
}

const longhandsOf = (name) => properties.get(name)?.longhands ?? [];
const isShorthand = (name) => longhandsOf(name).length > 0;
const sorted = (names) => [...new Set(names)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const names = sorted([...properties.keys()]);

// Shorthands made only of longhands that satisfy `test`.
const shorthandOf = (name, test) => isShorthand(name) && longhandsOf(name).every(test);

const colorTypes = new Set(["color", "paint"]);
const takesColor = (name) =>
  isShorthand(name)
    ? shorthandOf(name, takesColor)
    : acceptsAlone(propertySyntax(name), colorTypes);
const colorProperties = names.filter(takesColor);

const lengthTypes = new Set(["length", "length-percentage"]);
const numberTypes = new Set(["number", "integer"]);
// Properties whose single value implies a second component, so Chromium
// serializes `0` as `0px center` or `0px auto`, not `0px`; and
// baseline-shift, which Chromium keeps as `0`.
const impliedComponentTypes = new Set(["position", "bg-position", "bg-size"]);
const zeroLengthExceptions = new Set(["baseline-shift", "transform-origin"]);
// A unitless 0 is a <length> only where no <number> is also accepted.
function zeroIsLength(name) {
  const property = properties.get(name);
  if (property?.legacyAliasOf) {
    return zeroIsLength(property.legacyAliasOf);
  }
  if (isShorthand(name)) {
    return shorthandOf(name, zeroIsLength);
  }
  const syntax = propertySyntax(name);
  const reached = reachableTerms(syntax);
  return (
    !zeroLengthExceptions.has(name) &&
    ![...impliedComponentTypes].some((type) => reached.has(type)) &&
    acceptsAlone(syntax, lengthTypes) &&
    !acceptsAlone(syntax, numberTypes)
  );
}
const zeroLengthProperties = names.filter(zeroIsLength);

const canonicalNumberLonghands = names.filter(
  (name) => !isShorthand(name) && acceptsAlone(propertySyntax(name), numberTypes)
);

// Properties Chromium inherits although their spec says they do not.
const inheritedInChromium = new Set(["user-select", "-webkit-user-select"]);
function inherits(name) {
  if (inheritedInChromium.has(name)) {
    return true;
  }
  const property = properties.get(name);
  if (property?.legacyAliasOf) {
    return inherits(property.legacyAliasOf);
  }
  return isShorthand(name) ? shorthandOf(name, inherits) : property?.inherited === "yes";
}
const inheritedProperties = names.filter(inherits);

// Initial values as getComputedStyle() serializes them, for longhands whose
// initial value the data states. "currentcolor" is resolved at runtime to
// the element's color.
const initialColors = new Map([
  ["transparent", "rgba(0, 0, 0, 0)"],
  ["black", "rgb(0, 0, 0)"],
  ["white", "rgb(255, 255, 255)"],
  ["canvastext", "rgb(0, 0, 0)"],
  ["currentcolor", "currentcolor"]
]);
// Where Chromium's computed value differs from the specified initial value
// in ways the data does not describe: borders compute to 0px while their
// style is none, keyword weights and widths compute to numbers, and min
// sizes compute auto to 0px.
const initialOverrides = new Map([
  ["border-top-width", "0px"],
  ["border-right-width", "0px"],
  ["border-bottom-width", "0px"],
  ["border-left-width", "0px"],
  ["border-block-start-width", "0px"],
  ["border-block-end-width", "0px"],
  ["border-inline-start-width", "0px"],
  ["border-inline-end-width", "0px"],
  ["animation-duration", "0s"],
  ["caret-color", "currentcolor"],
  ["outline-color", "currentcolor"],
  ["font-family", '"Times New Roman"'],
  ["font-size", "16px"],
  ["font-stretch", "100%"],
  ["font-weight", "400"],
  ["justify-items", "normal"],
  ["min-block-size", "0px"],
  ["min-height", "0px"],
  ["min-inline-size", "0px"],
  ["min-width", "0px"],
  ["word-spacing", "0px"]
]);
function initialComputedValue(name) {
  if (initialOverrides.has(name)) {
    return initialOverrides.get(name);
  }
  const property = properties.get(name);
  const definition = property?.legacyAliasOf ? properties.get(property.legacyAliasOf) : property;
  const initial = definition?.initial?.trim();
  if (
    !initial ||
    /see individual properties|depends on|see prose|see below|^tbd$|n\/a/i.test(initial)
  ) {
    return undefined;
  }
  const reached = reachableTerms(propertySyntax(name));
  if (
    initial === "0" &&
    (reached.has("length") || reached.has("length-percentage")) &&
    !reached.has("number")
  ) {
    return "0px";
  }
  if (initial === "medium" && reached.has("line-width")) {
    return "3px";
  }
  const color = initialColors.get(initial.toLowerCase());
  if (color) {
    return color;
  }
  return /^[a-z-]+$/i.test(initial) ? initial.toLowerCase() : initial;
}
const initialValues = names
  .filter((name) => !isShorthand(name))
  .map((name) => [name, initialComputedValue(name)])
  .filter(([, value]) => value !== undefined);

// A string literal as the formatter writes it: double quotes, unless the
// value contains them and no single quotes.
const literal = (value) =>
  value.includes('"') && !value.includes("'") ? `'${value}'` : JSON.stringify(value);

const list = (name, comment, values) =>
  `${comment}\nexport const ${name}: ReadonlySet<string> = new Set([\n${values
    .map((value) => `  ${JSON.stringify(value)}`)
    .join(",\n")}\n]);\n`;

const generated = `// Generated by scripts/generate-css-properties.mjs from @webref/css ${webrefVersion}.
// Do not edit by hand.

${list(
  "colorProperties",
  "// Properties that take a lone <color> (or <paint>) value, and shorthands\n// made only of such properties.",
  colorProperties
)}
${list(
  "zeroLengthProperties",
  "// Properties whose unitless 0 is a <length> that serializes as 0px:\n// longhands that accept a lone <length> but no <number>, and shorthands\n// made only of such longhands.",
  zeroLengthProperties
)}
${list(
  "numberProperties",
  "// Longhands that take a lone <number> or <integer> value.",
  canonicalNumberLonghands
)}
${list(
  "inheritedProperties",
  "// Longhands that inherit by default, and shorthands made only of them.",
  inheritedProperties
)}
// Initial values of longhands as getComputedStyle() serializes them;
// "currentcolor" stands for the element's color.
export const initialValues: ReadonlyMap<string, string> = new Map([
${initialValues.map(([name, value]) => `  [${literal(name)}, ${literal(value)}]`).join(",\n")}
]);
`;

// `--check` fails when the committed output is stale instead of writing it.
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== generated) {
    console.error(`${output} is out of date; run node scripts/generate-css-properties.mjs`);
    process.exit(1);
  }
} else {
  writeFileSync(output, generated);
}
console.log(
  `@webref/css ${webrefVersion}: ${colorProperties.length} color, ${zeroLengthProperties.length} zero-length, ${canonicalNumberLonghands.length} number, ${inheritedProperties.length} inherited, ${initialValues.length} initial values`
);
