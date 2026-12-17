// Accessible names from ::before/::after content as Playwright computes them when it
// resolves an action's locator.
//
// In Chromium mode, @vitest/browser-playwright sends clicks, hovers and the other
// actions to Playwright, which resolves the locator with its own injected script.
// Playwright 1.66's getCSSContent (injected/roleUtils.ts) reads a pseudo-element's
// `content` with parseCSSContentPropertyAsString: when the value has alternative text
// (`content: "\ea50" / ""`), only the text after the `/` counts; strings and attr(name)
// are joined; any other item (counter(), url(), quotes, ...) gives no text; a pseudo
// with display: none or visibility: hidden gives none either. Vitest's in-page engine
// (ivya), which resolves expect.element and the locator methods in both modes, only
// strips the outer quotes of the whole value, so `"\ea50" / ""` adds `\ea50" / "` to
// the name and getByRole("heading", { name: "Beta", exact: true }) never matches in
// Trilium's collapsible headings (9 tests, 15 s action timeouts each).
//
// native-dom resolves actions with ivya, so the action path (locate.ts) runs ivya's
// lookups with each pseudo-element's content rewritten to Playwright's result, as one
// quoted string. ivya then strips the quotes and pads non-inline pseudos as Playwright
// does. expect.element and the locator methods keep ivya's own rule, as in Chromium
// mode. The element's own `content` (not a pseudo's), which Playwright also reads, is
// not covered: ivya never reads it.

/** One CSS token of a computed `content` value, as far as Playwright's rule tells them apart. */
type Token =
  | { type: "string"; value: string }
  | { type: "ident"; value: string }
  | { type: "function"; value: string }
  | { type: "delim"; value: string }
  | { type: ")" }
  | { type: "other" };

const isHex = (c: string) => /^[0-9a-fA-F]$/.test(c);
const isWhitespace = (c: string) =>
  c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
const isNameStart = (c: string) => /^[A-Za-z_]$/.test(c) || c.charCodeAt(0) >= 0x80;
const isName = (c: string) => isNameStart(c) || /^[0-9-]$/.test(c);

// CSS Syntax 3 §4.3.7: the code point an escape stands for, after the backslash at `i`.
function consumeEscape(text: string, i: number): { value: string; end: number } {
  if (i >= text.length) return { value: "\uFFFD", end: i };
  if (!isHex(text[i])) {
    const cp = text.codePointAt(i)!;
    return { value: String.fromCodePoint(cp), end: i + (cp > 0xffff ? 2 : 1) };
  }
  let end = i;
  while (end < text.length && end - i < 6 && isHex(text[end])) end++;
  const cp = parseInt(text.slice(i, end), 16);
  if (end < text.length && isWhitespace(text[end])) end++;
  const valid = cp !== 0 && !(cp >= 0xd800 && cp <= 0xdfff) && cp <= 0x10ffff;
  return { value: valid ? String.fromCodePoint(cp) : "\uFFFD", end };
}

const startsEscape = (text: string, i: number) => text[i] === "\\" && text[i + 1] !== "\n";

function consumeName(text: string, i: number): { value: string; end: number } {
  let value = "";
  while (i < text.length) {
    if (startsEscape(text, i)) {
      const escape = consumeEscape(text, i + 1);
      value += escape.value;
      i = escape.end;
    } else if (isName(text[i])) value += text[i++];
    else break;
  }
  return { value, end: i };
}

/** The tokens of `text`; "other" stands for any token Playwright's rule rejects. */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (isWhitespace(c)) {
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      let value = "";
      let closed = false;
      i++;
      while (i < text.length) {
        const d = text[i];
        if (d === c) {
          i++;
          closed = true;
          break;
        }
        if (d === "\n") break;
        if (d === "\\") {
          if (text[i + 1] === "\n") i += 2;
          else {
            const escape = consumeEscape(text, i + 1);
            value += escape.value;
            i = escape.end;
          }
          continue;
        }
        value += d;
        i++;
      }
      // A bad string (an unescaped newline) is no string token.
      tokens.push(closed || i >= text.length ? { type: "string", value } : { type: "other" });
      continue;
    }
    const identStart =
      isNameStart(c) ||
      startsEscape(text, i) ||
      (c === "-" &&
        (isNameStart(text[i + 1] ?? "") || text[i + 1] === "-" || startsEscape(text, i + 1)));
    if (identStart) {
      const name = consumeName(text, i);
      i = name.end;
      if (text[i] === "(") {
        i++;
        tokens.push({ type: "function", value: name.value });
      } else tokens.push({ type: "ident", value: name.value });
      continue;
    }
    if (c === ")") tokens.push({ type: ")" });
    else if (c === "/") tokens.push({ type: "delim", value: c });
    else tokens.push({ type: "other" });
    i++;
  }
  return tokens;
}

/**
 * Playwright 1.66's parseCSSContentPropertyAsString for a pseudo-element: the text a
 * computed `content` value gives the accessible name, or undefined for none.
 */
export function pseudoContentText(element: Element, content: string): string | undefined {
  if (!content || content === "none" || content === "normal") return undefined;
  let tokens = tokenize(content);
  const slash = tokens.findIndex((token) => token.type === "delim" && token.value === "/");
  if (slash !== -1) tokens = tokens.slice(slash + 1);
  const parts: string[] = [];
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i];
    if (token.type === "string") {
      parts.push(token.value);
      i++;
      continue;
    }
    const name = tokens[i + 1];
    if (
      token.type === "function" &&
      token.value === "attr" &&
      name?.type === "ident" &&
      tokens[i + 2]?.type === ")"
    ) {
      parts.push(element.getAttribute(name.value) || "");
      i += 3;
      continue;
    }
    return undefined;
  }
  return parts.join("");
}

// The quoted value ivya reads back as `text`: ivya drops the first and last character.
const quoted = (text: string) => `"${text}"`;

/**
 * Runs `lookup` (a synchronous ivya query) with the document's window answering
 * getComputedStyle(element, "::before" | "::after") with Playwright's content text.
 */
export function withPlaywrightPseudoContent<T>(lookup: () => T): T {
  const win = (globalThis as any).document?.defaultView as (Window & typeof globalThis) | null;
  if (!win) return lookup();
  const own = Object.getOwnPropertyDescriptor(win, "getComputedStyle");
  const original = win.getComputedStyle;
  const getComputedStyle = function (this: unknown, element: Element, pseudo?: string | null) {
    const style = original.call(win, element, pseudo);
    if (pseudo !== "::before" && pseudo !== "::after") return style;
    const visible = style.display !== "none" && style.visibility !== "hidden";
    const text = visible ? pseudoContentText(element, style.content) : undefined;
    const content = text === undefined ? "none" : quoted(text);
    return new Proxy(style, {
      get(target, key) {
        if (key === "content") return content;
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  };
  Object.defineProperty(win, "getComputedStyle", {
    value: getComputedStyle,
    writable: true,
    configurable: true,
    enumerable: own?.enumerable ?? true
  });
  try {
    return lookup();
  } finally {
    if (own) Object.defineProperty(win, "getComputedStyle", own);
    else delete (win as any).getComputedStyle;
  }
}
