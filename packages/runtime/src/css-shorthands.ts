// Longhands of the common CSS shorthands, for the computed styles the
// TypeScript cascade resolves (the Stylo path expands them natively). A
// declared shorthand cascades into its longhands, so `margin: 3px` makes
// getComputedStyle().marginTop "3px" and a later `margin-left` still wins,
// as in Chromium.

const sides = ["top", "right", "bottom", "left"] as const;

function sideNames(pattern: (side: string) => string): string[] {
  return sides.map(pattern);
}

const fourValueShorthands = new Map<string, string[]>([
  ["margin", sideNames((side) => `margin-${side}`)],
  ["padding", sideNames((side) => `padding-${side}`)],
  ["inset", [...sides]],
  ["border-width", sideNames((side) => `border-${side}-width`)],
  ["border-style", sideNames((side) => `border-${side}-style`)],
  ["border-color", sideNames((side) => `border-${side}-color`)],
  ["scroll-margin", sideNames((side) => `scroll-margin-${side}`)],
  ["scroll-padding", sideNames((side) => `scroll-padding-${side}`)]
]);

const radiusLonghands = [
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius"
];

const borderSideShorthands = new Map<string, string[]>(
  sides.map((side) => [
    `border-${side}`,
    [`border-${side}-width`, `border-${side}-style`, `border-${side}-color`]
  ])
);

const borderLonghands = [...borderSideShorthands.values()].flat();

// Two-value shorthands whose second value defaults to the first.
const pairShorthands = new Map<string, [string, string]>([
  ["gap", ["row-gap", "column-gap"]],
  ["overflow", ["overflow-x", "overflow-y"]],
  ["place-items", ["align-items", "justify-items"]],
  ["place-content", ["align-content", "justify-content"]],
  ["place-self", ["align-self", "justify-self"]]
]);

const shorthandLonghands = new Map<string, string[]>([
  ...fourValueShorthands,
  ...borderSideShorthands,
  ...[...pairShorthands].map(([name, longhands]): [string, string[]] => [name, longhands]),
  ["border", borderLonghands],
  ["border-radius", radiusLonghands],
  ["flex", ["flex-grow", "flex-shrink", "flex-basis"]],
  ["flex-flow", ["flex-direction", "flex-wrap"]],
  ["background-position", ["background-position-x", "background-position-y"]]
]);

const cssWideKeywords = new Set(["inherit", "initial", "unset", "revert", "revert-layer"]);

/** The longhands `name` sets, when it is a shorthand the cascade expands. */
export function shorthandLonghandsOf(name: string): readonly string[] | undefined {
  return shorthandLonghands.get(name);
}

/**
 * The longhand declarations of shorthand `name` with `value`, or null when
 * `name` is not expanded here or the value does not parse. `value` must not
 * contain var(); the caller substitutes variables first.
 */
export function expandShorthand(name: string, value: string): Array<[string, string]> | null {
  const longhands = shorthandLonghands.get(name);
  if (!longhands) {
    return null;
  }
  const trimmed = value.trim();
  if (cssWideKeywords.has(trimmed.toLowerCase())) {
    return longhands.map((longhand) => [longhand, trimmed]);
  }
  const values = expandValues(name, trimmed);
  return values && values.length === longhands.length
    ? longhands.map((longhand, index) => [longhand, values[index]!])
    : null;
}

function expandValues(name: string, value: string): string[] | null {
  const tokens = splitTopLevel(value);
  if (tokens.length === 0) {
    return null;
  }
  if (fourValueShorthands.has(name)) {
    return boxValues(tokens);
  }
  const pair = pairShorthands.get(name);
  if (pair) {
    return tokens.length <= 2 ? [tokens[0]!, tokens[1] ?? tokens[0]!] : null;
  }
  if (borderSideShorthands.has(name)) {
    return borderSide(tokens);
  }
  switch (name) {
    case "border": {
      const side = borderSide(tokens);
      return side && [...side, ...side, ...side, ...side];
    }
    case "border-radius":
      return borderRadius(value);
    case "flex":
      return flex(tokens);
    case "flex-flow":
      return flexFlow(tokens);
    case "background-position":
      return backgroundPosition(tokens);
  }
  return null;
}

function boxValues(tokens: string[]): string[] | null {
  const [top, right = top, bottom = top, left = right] = tokens;
  return tokens.length <= 4 ? [top!, right!, bottom!, left!] : null;
}

const borderStyles = new Set([
  "none",
  "hidden",
  "dotted",
  "dashed",
  "solid",
  "double",
  "groove",
  "ridge",
  "inset",
  "outset"
]);

// width, style and color in any order; omitted ones take their initial values.
function borderSide(tokens: string[]): string[] | null {
  let width: string | undefined;
  let style: string | undefined;
  let color: string | undefined;
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (style === undefined && borderStyles.has(lower)) {
      style = lower;
    } else if (width === undefined && isBorderWidth(lower)) {
      width = token;
    } else if (color === undefined) {
      color = token;
    } else {
      return null;
    }
  }
  return [width ?? "medium", style ?? "none", color ?? "currentcolor"];
}

function isBorderWidth(token: string): boolean {
  return (
    token === "thin" ||
    token === "medium" ||
    token === "thick" ||
    isLengthPercentage(token) ||
    /^(calc|min|max|clamp)\(/.test(token)
  );
}

function borderRadius(value: string): string[] | null {
  const [horizontal, vertical, extra] = value.split("/");
  if (extra !== undefined) {
    return null;
  }
  const across = boxValues(splitTopLevel(horizontal ?? ""));
  if (!across) {
    return null;
  }
  if (vertical === undefined) {
    return across;
  }
  const down = boxValues(splitTopLevel(vertical));
  if (!down) {
    return null;
  }
  return across.map((x, index) => (x === down[index] ? x : `${x} ${down[index]}`));
}

function flex(tokens: string[]): string[] | null {
  if (tokens.length === 1) {
    const only = tokens[0]!.toLowerCase();
    if (only === "none") {
      return ["0", "0", "auto"];
    }
    if (only === "auto") {
      return ["1", "1", "auto"];
    }
  }
  // [ <flex-grow> <flex-shrink>? || <flex-basis> ]
  let grow: string | undefined;
  let shrink: string | undefined;
  let basis: string | undefined;
  let previousWasGrow = false;
  for (const token of tokens) {
    if (isNumber(token) && grow === undefined) {
      grow = token;
      previousWasGrow = true;
      continue;
    }
    if (isNumber(token) && previousWasGrow && shrink === undefined) {
      shrink = token;
    } else if (basis === undefined && !isNumber(token)) {
      basis = token;
    } else {
      return null;
    }
    previousWasGrow = false;
  }
  return [grow ?? "1", shrink ?? "1", basis ?? "0%"];
}

const flexDirections = new Set(["row", "row-reverse", "column", "column-reverse"]);
const flexWraps = new Set(["nowrap", "wrap", "wrap-reverse"]);

function flexFlow(tokens: string[]): string[] | null {
  let direction: string | undefined;
  let wrap: string | undefined;
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (direction === undefined && flexDirections.has(lower)) {
      direction = lower;
    } else if (wrap === undefined && flexWraps.has(lower)) {
      wrap = lower;
    } else {
      return null;
    }
  }
  return [direction ?? "row", wrap ?? "nowrap"];
}

const horizontalKeywords = new Map([
  ["left", "0%"],
  ["center", "50%"],
  ["right", "100%"]
]);
const verticalKeywords = new Map([
  ["top", "0%"],
  ["center", "50%"],
  ["bottom", "100%"]
]);

// The one- and two-value forms of a single <bg-position>.
function backgroundPosition(tokens: string[]): string[] | null {
  if (tokens.length > 2) {
    return null;
  }
  const [first, second] = tokens.map((token) => token.toLowerCase());
  if (second === undefined) {
    if (verticalKeywords.has(first!) && !horizontalKeywords.has(first!)) {
      return ["50%", verticalKeywords.get(first!)!];
    }
    return [horizontalKeywords.get(first!) ?? tokens[0]!, "50%"];
  }
  // Keywords may come in either order: `top right` is `right top`.
  if (
    (verticalKeywords.has(first!) && first !== "center" && !horizontalKeywords.has(first!)) ||
    (horizontalKeywords.has(second) && second !== "center")
  ) {
    const x = horizontalKeywords.get(second);
    const y = verticalKeywords.get(first!);
    return x && y ? [x, y] : null;
  }
  return [horizontalKeywords.get(first!) ?? tokens[0]!, verticalKeywords.get(second) ?? tokens[1]!];
}

function isNumber(token: string): boolean {
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(token);
}

function isLengthPercentage(token: string): boolean {
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?([a-z]+|%)$/i.test(token) || token === "0";
}

/** Splits a value at top-level whitespace, keeping functions whole. */
function splitTopLevel(value: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const char of value) {
    if (quote) {
      if (char === quote) {
        quote = "";
      }
      current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === "(") {
      depth++;
      current += char;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
      current += char;
    } else if (depth === 0 && /\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += char;
    }
  }
  if (current) {
    tokens.push(current);
  }
  return tokens;
}
