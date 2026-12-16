// A processing instruction's attributes as Chromium 158 reads them from its data. Blink's
// ProcessingInstruction::ProcessAttributesIfNeeded calls ParseAttributes
// (xml_document_parser.cc), since the XMLParsingRust flag is experimental in 158: libxml2
// parses `<?xml version="1.0"?><attrs DATA />` and the attributes of that start tag are the
// result, unless a fatal error comes first. Namespace errors aren't fatal, so unbound prefixes
// and names such as "a:b:c" stay. This follows libxml2's xmlParseStartTag2 and
// xmlParseAttValueInternal for that one start tag.
import { blinkHashMapOrder } from "./blink-hash-order.js";
import { XML_NAMESPACE, XMLNS_NAMESPACE } from "./node-helpers.js";
import { isNameChar, isNameStartChar, isWhitespace, isXml10Char } from "./xml-parser.js";

const PREDEFINED_ENTITIES = new Map([
  ["lt", "<"],
  ["gt", ">"],
  ["amp", "&"],
  ["apos", "'"],
  ["quot", '"']
]);

/** Stops the parse at libxml2's first fatal error. */
class FatalError {}

const FATAL = new FatalError();

/** IS_BYTE_CHAR: a blank or a character from U+0020 up. */
function isByteChar(code: number): boolean {
  return code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isNCNameStart(code: number): boolean {
  return code !== 0x3a && isNameStartChar(code);
}

/**
 * xmlParseQNameHashed's split: "prefix:local" when both parts are NCNames, else no prefix and the
 * whole name as the local name (a namespace error, not a fatal one).
 */
function splitQName(name: string): { prefix: string | null; local: string } {
  const colon = name.indexOf(":");
  if (
    colon > 0 &&
    colon === name.lastIndexOf(":") &&
    isNCNameStart(name.codePointAt(0)!) &&
    colon + 1 < name.length &&
    isNCNameStart(name.codePointAt(colon + 1)!)
  ) {
    return { prefix: name.slice(0, colon), local: name.slice(colon + 1) };
  }
  return { prefix: null, local: name };
}

/** xmlParserNsPush: declaring a prefix twice on one tag is fatal. */
function declare(namespaces: Map<string, string>, prefix: string, uri: string): void {
  if (namespaces.has(prefix)) {
    throw FATAL;
  }
  namespaces.set(prefix, uri);
}

class StartTagReader {
  readonly #input: string;
  #index = 0;

  constructor(input: string) {
    this.#input = input;
  }

  #peek(ahead = 0): number {
    let index = this.#index;
    for (let step = 0; step < ahead; step++) {
      index += (this.#input.codePointAt(index) ?? 0) > 0xffff ? 2 : 1;
    }
    return this.#input.codePointAt(index) ?? -1;
  }

  #advance(): number {
    const code = this.#peek();
    this.#index += code > 0xffff ? 2 : 1;
    return code;
  }

  /** SKIP_BLANKS: the number of blanks skipped. */
  #skipBlanks(): number {
    let skipped = 0;
    while (isWhitespace(this.#peek())) {
      this.#index++;
      skipped++;
    }
    return skipped;
  }

  #name(): string {
    const start = this.#index;
    if (!isNameStartChar(this.#peek())) {
      throw FATAL;
    }
    this.#advance();
    while (isNameChar(this.#peek())) {
      this.#advance();
    }
    return this.#input.slice(start, this.#index);
  }

  /** xmlParseCharRef after "&#": the referenced character. */
  #charRef(): string {
    let value = 0;
    let digits = 0;
    const hex = this.#peek() === 0x78;
    if (hex) {
      this.#index++;
    }
    for (let code = this.#peek(); code !== 0x3b; code = this.#peek()) {
      const digit = hex ? parseInt(String.fromCharCode(code), 16) : code - 0x30;
      if (code < 0 || Number.isNaN(digit) || digit < 0 || digit > (hex ? 15 : 9)) {
        throw FATAL;
      }
      // libxml2 stops growing the value past 0x110000, which then fails the Char check.
      value = Math.min(value * (hex ? 16 : 10) + digit, 0x110000);
      digits++;
      this.#index++;
    }
    this.#index++;
    if (digits === 0 || !isXml10Char(value) || value > 0x10ffff) {
      throw FATAL;
    }
    return String.fromCodePoint(value);
  }

  /** xmlParseAttValueInternal: a quoted value with references resolved and blanks as spaces. */
  #value(): string {
    const quote = this.#advance();
    if (quote !== 0x22 && quote !== 0x27) {
      throw FATAL;
    }
    let value = "";
    for (;;) {
      const code = this.#advance();
      if (code === quote) {
        return value;
      }
      if (code === 0x3c || code < 0) {
        throw FATAL;
      }
      if (code === 0x26) {
        if (this.#peek() === 0x23) {
          this.#index++;
          value += this.#charRef();
          continue;
        }
        const replacement = PREDEFINED_ENTITIES.get(this.#name());
        if (replacement === undefined || this.#advance() !== 0x3b) {
          throw FATAL;
        }
        value += replacement;
        continue;
      }
      if (!isXml10Char(code)) {
        throw FATAL;
      }
      value += isWhitespace(code) ? " " : String.fromCodePoint(code);
    }
  }

  /**
   * xmlParseStartTag2's attribute loop and duplicate checks: the attributes in data order, the
   * last value for a repeated name, or null on a fatal error.
   */
  attributes(): Array<[string, string]> | null {
    const attributes: Array<{ name: string; prefix: string | null; local: string; value: string }> =
      [];
    // Prefixes declared on the tag, "" for the default namespace.
    const namespaces = new Map<string, string>();
    try {
      this.#skipBlanks();
      // libxml2 also leaves the loop, without an error, at a control character other than a blank.
      while (!this.#atTagEnd() && isByteChar(this.#peek())) {
        const name = this.#name();
        this.#skipBlanks();
        if (this.#advance() !== 0x3d) {
          throw FATAL;
        }
        this.#skipBlanks();
        const value = this.#value();
        const { prefix, local } = splitQName(name);
        if (prefix === null && local === "xmlns") {
          if (value === "" || (value !== XML_NAMESPACE && value !== XMLNS_NAMESPACE)) {
            declare(namespaces, "", value);
          }
        } else if (prefix === "xmlns") {
          if (
            local !== "xml" &&
            local !== "xmlns" &&
            value !== "" &&
            value !== XML_NAMESPACE &&
            value !== XMLNS_NAMESPACE
          ) {
            declare(namespaces, local, value);
          }
        } else {
          attributes.push({ name, prefix, local, value });
        }
        if (this.#atTagEnd()) {
          break;
        }
        if (this.#skipBlanks() === 0) {
          throw FATAL;
        }
      }
      // A repeated name in one namespace is fatal when the prefixes match. An attribute whose
      // prefix isn't declared skips the check.
      const seen = new Map<string, string | null>();
      for (const { prefix, local } of attributes) {
        const namespace =
          prefix === null ? "" : prefix === "xml" ? XML_NAMESPACE : namespaces.get(prefix);
        if (namespace === undefined) {
          continue;
        }
        const key = `${local} ${namespace}`;
        if (seen.has(key) && seen.get(key) === prefix) {
          throw FATAL;
        }
        if (!seen.has(key)) {
          seen.set(key, prefix);
        }
      }
    } catch (caught) {
      if (caught === FATAL) {
        return null;
      }
      throw caught;
    }
    // Blink's HashMap::Set keeps a repeated name's first place and its last value.
    const values = new Map<string, string>();
    for (const { name, value } of attributes) {
      values.set(name, value);
    }
    return [...values];
  }

  #atTagEnd(): boolean {
    const code = this.#peek();
    return code === 0x3e || (code === 0x2f && this.#peek(1) === 0x3e);
  }
}

/**
 * The attributes Chromium 158 reads from a processing instruction's data, in the order its
 * getAttributeNames() gives: empty when the data doesn't parse.
 */
export function parsePseudoAttributes(data: string): Array<[string, string]> {
  // libxml2 reads "\r\n" and a lone "\r" as "\n".
  const parsed = new StartTagReader(`${data.replace(/\r\n?/g, "\n")} />`).attributes();
  if (parsed === null) {
    return [];
  }
  const values = new Map(parsed);
  return blinkHashMapOrder([...values.keys()]).map((name) => [name, values.get(name)!]);
}
