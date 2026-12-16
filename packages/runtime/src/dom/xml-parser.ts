// The XML parser behind DOMParser and XMLHttpRequest's XML documents. Chromium 158 parses
// XML with the xml-rs crate, so this is a port of its lexer and pull parser (`xml` 1.4.0 on
// crates.io), configured as Chromium's messages show it: comments kept, CDATA kept as sections,
// one root element, encoding declarations ignored. On an error Chromium keeps the nodes parsed
// before it and adds a <parsererror> block (insertErrorBlock). Against Chromium 158.0.8127.88,
// 16,000 mutated documents gave the same tree and error message, apart from the processing
// instructions noted in parseXmlIntoDocument.
import { setAttributeOf } from "../attribute-access.js";
import { HTMLTemplateElement } from "../index.js";
import { HTML_NAMESPACE, SVG_NAMESPACE, XML_NAMESPACE, XMLNS_NAMESPACE } from "./node-helpers.js";
import type { Node } from "./node.js";
import type { Document } from "./document.js";
import type { Element } from "./element.js";

// Tokens are numbers: a character is its code point, the other tokens are negative.
const PI_START = -1;
const PI_END = -2;
const DOCTYPE_START = -3;
const OPENING_TAG_START = -4;
const CLOSING_TAG_START = -5;
const TAG_END = -6;
const EMPTY_TAG_END = -7;
const COMMENT_START = -8;
const COMMENT_END = -9;
const EQUALS_SIGN = -10;
const SINGLE_QUOTE = -11;
const DOUBLE_QUOTE = -12;
const CDATA_START = -13;
const CDATA_END = -14;
const REFERENCE_START = -15;
const REFERENCE_END = -16;
const MARKUP_DECLARATION_START = -17;
const EOF = -18;
/** No token yet: the lexer needs more characters. */
const NO_TOKEN = -100;

const TOKEN_TEXT: Record<number, string> = {
  [PI_START]: "<?",
  [PI_END]: "?>",
  [DOCTYPE_START]: "<!DOCTYPE",
  [OPENING_TAG_START]: "<",
  [CLOSING_TAG_START]: "</",
  [TAG_END]: ">",
  [EMPTY_TAG_END]: "/>",
  [COMMENT_START]: "<!--",
  [COMMENT_END]: "-->",
  [EQUALS_SIGN]: "=",
  [SINGLE_QUOTE]: "'",
  [DOUBLE_QUOTE]: '"',
  [CDATA_START]: "<![CDATA[",
  [CDATA_END]: "]]>",
  [REFERENCE_START]: "&",
  [REFERENCE_END]: ";",
  [MARKUP_DECLARATION_START]: "<!",
  [EOF]: ""
};

function tokenText(token: number): string {
  return token >= 0 ? String.fromCodePoint(token) : TOKEN_TEXT[token];
}

const LT = 0x3c;
const GT = 0x3e;
const SLASH = 0x2f;
const EQUALS = 0x3d;
const QUOTE = 0x22;
const APOSTROPHE = 0x27;
const AMPERSAND = 0x26;
const SEMICOLON = 0x3b;
const QUESTION = 0x3f;
const BANG = 0x21;
const HYPHEN = 0x2d;
const LEFT_BRACKET = 0x5b;
const RIGHT_BRACKET = 0x5d;
const COLON = 0x3a;
const HASH = 0x23;
const PERCENT = 0x25;

export function isWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x09 || c === 0x0d;
}

export function isXml10Char(c: number): boolean {
  return (
    c === 0x09 ||
    c === 0x0a ||
    c === 0x0d ||
    (c >= 0x20 && c <= 0xd7ff) ||
    (c >= 0xe000 && c <= 0xfffd) ||
    c >= 0x10000
  );
}

function isXml11Char(c: number): boolean {
  return (c >= 0x01 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || c >= 0x10000;
}

function isXml11CharNotRestricted(c: number): boolean {
  return (
    isXml11Char(c) &&
    !(
      (c >= 0x01 && c <= 0x08) ||
      (c >= 0x0b && c <= 0x0c) ||
      (c >= 0x0e && c <= 0x1f) ||
      (c >= 0x7f && c <= 0x84) ||
      (c >= 0x86 && c <= 0x9f)
    )
  );
}

export function isNameStartChar(c: number): boolean {
  return (
    c === COLON ||
    (c >= 0x41 && c <= 0x5a) ||
    c === 0x5f ||
    (c >= 0x61 && c <= 0x7a) ||
    (c >= 0xc0 && c <= 0xd6) ||
    (c >= 0xd8 && c <= 0xf6) ||
    (c >= 0xf8 && c <= 0x2ff) ||
    (c >= 0x370 && c <= 0x37d) ||
    (c >= 0x37f && c <= 0x1fff) ||
    (c >= 0x200c && c <= 0x200d) ||
    (c >= 0x2070 && c <= 0x218f) ||
    (c >= 0x2c00 && c <= 0x2fef) ||
    (c >= 0x3001 && c <= 0xd7ff) ||
    (c >= 0xf900 && c <= 0xfdcf) ||
    (c >= 0xfdf0 && c <= 0xfffd) ||
    (c >= 0x10000 && c <= 0xeffff)
  );
}

export function isNameChar(c: number): boolean {
  return (
    isNameStartChar(c) ||
    c === HYPHEN ||
    c === 0x2e ||
    (c >= 0x30 && c <= 0x39) ||
    c === 0xb7 ||
    (c >= 0x300 && c <= 0x36f) ||
    (c >= 0x203f && c <= 0x2040)
  );
}

function isPubidChar(c: number): boolean {
  return (
    c === 0x20 ||
    c === 0x0d ||
    c === 0x0a ||
    (c >= 0x61 && c <= 0x7a) ||
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x30 && c <= 0x39) ||
    "-'()+,./:=?;!*#@$_%".includes(String.fromCharCode(c))
  );
}

/** A well-formedness error at a 0-based line and column (in code points). */
class XmlSyntaxError {
  constructor(
    readonly message: string,
    readonly line: number,
    readonly column: number
  ) {}
}

// Lexer states.
const L_NORMAL = 0;
const L_TAG_STARTED = 1;
const L_COMMENT_OR_CDATA_OR_DOCTYPE_STARTED = 2;
const L_COMMENT_STARTED = 3;
const L_DOCTYPE_STARTED = 4;
const L_INSIDE_MARKUP_DECLARATION = 5;
const L_INSIDE_DOCTYPE = 6;
const L_CDATA_STARTED = 7;
const L_PROCESSING_INSTRUCTION_CLOSING = 8;
const L_EMPTY_TAG_CLOSING = 9;
const L_COMMENT_CLOSING_FIRST = 10;
const L_COMMENT_CLOSING_SECOND = 11;
const L_CDATA_CLOSING_FIRST = 12;
const L_CDATA_CLOSING_SECOND = 13;
const L_INVALID_CDATA_CLOSING_FIRST = 14;
const L_INVALID_CDATA_CLOSING_SECOND = 15;
const L_INSIDE_COMMENT = 16;
const L_INSIDE_CDATA = 17;
const L_INSIDE_PROCESSING_INSTRUCTION = 18;
const L_INSIDE_MARKUP_DECLARATION_QUOTED = 19;

const CDATA_KEYWORD = "CDATA[";
const DOCTYPE_KEYWORD = "OCTYPE";
const MAX_ENTITY_EXPANSION_DEPTH = 10;
const MAX_ENTITY_EXPANSION_LENGTH = 1_000_000;

/** xml-rs's lexer (`reader/lexer.rs`). */
class Lexer {
  #input: string;
  #index = 0;
  #state = L_NORMAL;
  #normalState = L_NORMAL;
  /** Progress through `<![CDATA[` or `<!DOCTYPE`, or the quote of a quoted declaration string. */
  #substate = 0;
  /** Characters to read before the input, the next one last (xml-rs's char_queue, reversed). */
  #pending: number[] = [];
  #headLine = 0;
  #headColumn = 0;
  line = 0;
  column = 0;
  #insideToken = false;
  #eofHandled = false;
  #reparseDepth = 0;
  #lastWasCr = false;

  constructor(input: string) {
    // xml-rs skips a byte order mark while sniffing the encoding.
    this.#input = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  }

  error(message: string): XmlSyntaxError {
    return new XmlSyntaxError(message, this.line, this.column);
  }

  nextToken(): number {
    if (this.#eofHandled) {
      return EOF;
    }
    if (!this.#insideToken) {
      this.line = this.#headLine;
      this.column = this.#headColumn;
      this.#insideToken = true;
    }
    while (this.#pending.length > 0) {
      const token = this.#dispatch(this.#pending.pop()!);
      if (token !== NO_TOKEN) {
        this.#insideToken = false;
        return token;
      }
    }
    this.#reparseDepth = 0;
    const input = this.#input;
    while (this.#index < input.length) {
      let c = input.codePointAt(this.#index)!;
      this.#index += c > 0xffff ? 2 : 1;
      // A lone surrogate can't be encoded as UTF-8, which Chromium decodes the markup from.
      if (c >= 0xd800 && c <= 0xdfff) {
        c = 0xfffd;
      }
      if (this.#lastWasCr && c === 0x0a) {
        this.#lastWasCr = false;
        continue;
      }
      this.#lastWasCr = c === 0x0d;
      if (c === 0x0d) {
        c = 0x0a;
      }
      if (c === 0x0a) {
        this.#headLine++;
        this.#headColumn = 0;
      } else {
        this.#headColumn++;
      }
      const token = this.#dispatch(c);
      if (token !== NO_TOKEN) {
        this.#insideToken = false;
        return token;
      }
    }
    this.#eofHandled = true;
    this.line = this.#headLine;
    this.column = this.#headColumn;
    if (this.#state === L_NORMAL) {
      return EOF;
    }
    throw this.error("Unexpected end of stream");
  }

  /** Feeds an entity's replacement text back in as markup. */
  reparse(markup: string): void {
    if (markup === "") {
      return;
    }
    this.#reparseDepth++;
    if (
      this.#reparseDepth > MAX_ENTITY_EXPANSION_DEPTH ||
      this.#pending.length > MAX_ENTITY_EXPANSION_LENGTH
    ) {
      throw this.error("Entity too big");
    }
    this.#eofHandled = false;
    const chars: number[] = [];
    for (const char of markup) {
      chars.push(char.codePointAt(0)!);
    }
    for (let index = chars.length - 1; index >= 0; index--) {
      this.#pending.push(chars[index]);
    }
  }

  #moveTo(state: number): number {
    this.#state = state;
    return NO_TOKEN;
  }

  #moveToWith(state: number, token: number): number {
    this.#state = state;
    return token;
  }

  /** Moves to `state` and returns `token`; `c` is read again next. */
  #moveToWithUnread(state: number, c: number, token: number): number {
    this.#pending.push(c);
    this.#state = state;
    return token;
  }

  #unexpectedBefore(chunk: string, c: number): never {
    throw this.error(`Unexpected token '${chunk}' before '${String.fromCodePoint(c)}'`);
  }

  #dispatch(c: number): number {
    switch (this.#state) {
      case L_NORMAL:
        return this.#normal(c);
      case L_TAG_STARTED:
        if (c === QUESTION) {
          return this.#moveToWith(L_INSIDE_PROCESSING_INSTRUCTION, PI_START);
        }
        if (c === SLASH) {
          return this.#moveToWith(this.#normalState, CLOSING_TAG_START);
        }
        if (c === BANG) {
          return this.#moveTo(L_COMMENT_OR_CDATA_OR_DOCTYPE_STARTED);
        }
        if (isWhitespace(c) || isNameChar(c)) {
          return this.#moveToWithUnread(this.#normalState, c, OPENING_TAG_START);
        }
        return this.#unexpectedBefore("<", c);
      case L_EMPTY_TAG_CLOSING:
        if (c === GT) {
          return this.#moveToWith(this.#normalState, EMPTY_TAG_END);
        }
        return this.#moveToWithUnread(this.#normalState, c, SLASH);
      case L_COMMENT_OR_CDATA_OR_DOCTYPE_STARTED:
        if (c === HYPHEN) {
          return this.#moveTo(L_COMMENT_STARTED);
        }
        if (c === LEFT_BRACKET) {
          this.#substate = 0;
          return this.#moveTo(L_CDATA_STARTED);
        }
        if (c === 0x44 /* D */) {
          this.#substate = 0;
          return this.#moveTo(L_DOCTYPE_STARTED);
        }
        if (
          (c === 0x45 /* E */ || c === 0x41 /* A */ || c === 0x4e) /* N */ &&
          this.#normalState === L_INSIDE_DOCTYPE
        ) {
          return this.#moveToWithUnread(L_INSIDE_MARKUP_DECLARATION, c, MARKUP_DECLARATION_START);
        }
        return this.#unexpectedBefore("<!", c);
      case L_COMMENT_STARTED:
        if (c === HYPHEN) {
          return this.#moveToWith(L_INSIDE_COMMENT, COMMENT_START);
        }
        return this.#unexpectedBefore("<!-", c);
      case L_CDATA_STARTED:
        if (c !== CDATA_KEYWORD.charCodeAt(this.#substate)) {
          return this.#unexpectedBefore(`<![${CDATA_KEYWORD.slice(0, this.#substate)}`, c);
        }
        if (++this.#substate < CDATA_KEYWORD.length) {
          return NO_TOKEN;
        }
        return this.#moveToWith(L_INSIDE_CDATA, CDATA_START);
      case L_DOCTYPE_STARTED:
        if (c !== DOCTYPE_KEYWORD.charCodeAt(this.#substate)) {
          return this.#unexpectedBefore(`<!D${DOCTYPE_KEYWORD.slice(0, this.#substate)}`, c);
        }
        if (++this.#substate < DOCTYPE_KEYWORD.length) {
          return NO_TOKEN;
        }
        this.#normalState = L_INSIDE_DOCTYPE;
        return this.#moveToWith(L_INSIDE_DOCTYPE, DOCTYPE_START);
      case L_INSIDE_MARKUP_DECLARATION:
        switch (c) {
          case LT:
            return this.#unexpectedBefore("<!", c);
          case GT:
            return this.#moveToWith(this.#normalState, TAG_END);
          case AMPERSAND:
            return REFERENCE_START;
          case SEMICOLON:
            return REFERENCE_END;
          case QUOTE:
          case APOSTROPHE:
            this.#substate = c;
            return this.#moveToWith(
              L_INSIDE_MARKUP_DECLARATION_QUOTED,
              c === QUOTE ? DOUBLE_QUOTE : SINGLE_QUOTE
            );
          default:
            return c;
        }
      case L_INSIDE_MARKUP_DECLARATION_QUOTED:
        if (c === this.#substate) {
          return this.#moveToWith(
            L_INSIDE_MARKUP_DECLARATION,
            c === QUOTE ? DOUBLE_QUOTE : SINGLE_QUOTE
          );
        }
        return c;
      case L_INSIDE_DOCTYPE:
        switch (c) {
          case GT:
            this.#normalState = L_NORMAL;
            return this.#moveToWith(L_NORMAL, TAG_END);
          case LT:
            return this.#moveTo(L_TAG_STARTED);
          case AMPERSAND:
            return REFERENCE_START;
          case SEMICOLON:
            return REFERENCE_END;
          case QUOTE:
            return DOUBLE_QUOTE;
          case APOSTROPHE:
            return SINGLE_QUOTE;
          default:
            return c;
        }
      case L_INSIDE_CDATA:
        return c === RIGHT_BRACKET ? this.#moveTo(L_CDATA_CLOSING_FIRST) : c;
      case L_CDATA_CLOSING_FIRST:
        if (c === RIGHT_BRACKET) {
          return this.#moveTo(L_CDATA_CLOSING_SECOND);
        }
        return this.#moveToWithUnread(L_INSIDE_CDATA, c, RIGHT_BRACKET);
      case L_CDATA_CLOSING_SECOND:
        if (c === GT) {
          return this.#moveToWith(L_NORMAL, CDATA_END);
        }
        // Both "]" and `c` are read again.
        this.#pending.push(c);
        return this.#moveToWithUnread(L_INSIDE_CDATA, RIGHT_BRACKET, RIGHT_BRACKET);
      case L_INVALID_CDATA_CLOSING_FIRST:
        if (c === RIGHT_BRACKET) {
          return this.#moveTo(L_INVALID_CDATA_CLOSING_SECOND);
        }
        return this.#moveToWithUnread(L_NORMAL, c, RIGHT_BRACKET);
      case L_INVALID_CDATA_CLOSING_SECOND:
        if (c === GT) {
          return this.#moveToWith(this.#normalState, CDATA_END);
        }
        this.#pending.push(c);
        return this.#moveToWithUnread(L_NORMAL, RIGHT_BRACKET, RIGHT_BRACKET);
      case L_INSIDE_COMMENT:
        return c === HYPHEN ? this.#moveTo(L_COMMENT_CLOSING_FIRST) : c;
      case L_COMMENT_CLOSING_FIRST:
        if (c === HYPHEN) {
          return this.#moveTo(L_COMMENT_CLOSING_SECOND);
        }
        return this.#moveToWithUnread(L_INSIDE_COMMENT, c, HYPHEN);
      case L_COMMENT_CLOSING_SECOND:
        if (c === GT) {
          return this.#moveToWith(this.#normalState, COMMENT_END);
        }
        return this.#unexpectedBefore("--", c);
      case L_INSIDE_PROCESSING_INSTRUCTION:
        switch (c) {
          case QUESTION:
            return this.#moveTo(L_PROCESSING_INSTRUCTION_CLOSING);
          case LT:
            return OPENING_TAG_START;
          case GT:
            return TAG_END;
          case EQUALS:
            return EQUALS_SIGN;
          case QUOTE:
            return DOUBLE_QUOTE;
          case APOSTROPHE:
            return SINGLE_QUOTE;
          case AMPERSAND:
            return REFERENCE_START;
          case SEMICOLON:
            return REFERENCE_END;
          default:
            return c;
        }
      case L_PROCESSING_INSTRUCTION_CLOSING:
        if (c === GT) {
          return this.#moveToWith(this.#normalState, PI_END);
        }
        return this.#moveToWithUnread(L_INSIDE_PROCESSING_INSTRUCTION, c, QUESTION);
      default:
        throw new Error("unreachable XML lexer state");
    }
  }

  #normal(c: number): number {
    switch (c) {
      case LT:
        return this.#moveTo(L_TAG_STARTED);
      case GT:
        return TAG_END;
      case SLASH:
        return this.#moveTo(L_EMPTY_TAG_CLOSING);
      case EQUALS:
        return EQUALS_SIGN;
      case QUOTE:
        return DOUBLE_QUOTE;
      case APOSTROPHE:
        return SINGLE_QUOTE;
      case RIGHT_BRACKET:
        return this.#moveTo(L_INVALID_CDATA_CLOSING_FIRST);
      case AMPERSAND:
        return REFERENCE_START;
      case SEMICOLON:
        return REFERENCE_END;
      default:
        return c;
    }
  }
}

interface QualifiedName {
  prefix: string | null;
  localName: string;
  namespace: string | null;
}

function nameText(name: QualifiedName): string {
  return (
    (name.namespace === null ? "" : `{${name.namespace}}`) +
    (name.prefix === null ? "" : `${name.prefix}:`) +
    name.localName
  );
}

function sameName(a: QualifiedName, b: QualifiedName): boolean {
  return a.localName === b.localName && a.namespace === b.namespace && a.prefix === b.prefix;
}

/** What the parser reports, in document order (xml-rs's events). */
interface XmlEventSink {
  startElement(
    name: QualifiedName,
    attributes: Array<{ name: QualifiedName; value: string }>,
    declarations: Map<string, string>
  ): void;
  endElement(): void;
  characters(data: string): void;
  cdata(data: string): void;
  comment(data: string): void;
  processingInstruction(target: string, data: string): void;
  doctype(name: string, publicId: string, systemId: string): void;
}

// What the parser has seen (xml-rs's `Encountered`), in order.
const SEEN_NONE = 0;
const SEEN_ANY_CHARS = 1;
const SEEN_DECLARATION = 2;
const SEEN_COMMENT = 3;
const SEEN_DOCTYPE = 4;
const SEEN_ELEMENT = 5;

// Parser states: xml-rs's states and substates in one number.
const DOCUMENT_START = 0;
const OUTSIDE_TAG = 1;
const REFERENCE = 2;
const COMMENT = 3;
const CDATA = 4;
const OPENING_TAG_NAME = 10;
const OPENING_TAG = 11;
const ATTRIBUTE_NAME = 12;
const AFTER_ATTRIBUTE_NAME = 13;
const ATTRIBUTE_VALUE = 14;
const AFTER_ATTRIBUTE_VALUE = 15;
const CLOSING_TAG_NAME = 20;
const AFTER_CLOSING_TAG_NAME = 21;
const PI_NAME = 30;
const PI_DATA = 31;
const DECLARATION_BEFORE_VERSION = 40;
const DECLARATION_VERSION = 41;
const DECLARATION_AFTER_VERSION = 42;
const DECLARATION_VERSION_VALUE = 43;
const DECLARATION_AFTER_VERSION_VALUE = 44;
const DECLARATION_BEFORE_ENCODING = 45;
const DECLARATION_ENCODING = 46;
const DECLARATION_AFTER_ENCODING = 47;
const DECLARATION_ENCODING_VALUE = 48;
const DECLARATION_AFTER_ENCODING_VALUE = 49;
const DECLARATION_BEFORE_STANDALONE = 50;
const DECLARATION_STANDALONE = 51;
const DECLARATION_AFTER_STANDALONE = 52;
const DECLARATION_STANDALONE_VALUE = 53;
const DECLARATION_AFTER_STANDALONE_VALUE = 54;
// Inside a doctype: these states are all >= DOCTYPE_FIRST.
const DOCTYPE_FIRST = 60;
const DT_BEFORE_NAME = 60;
const DT_NAME = 61;
const DT_OUTSIDE = 62;
const DT_EXTERNAL_ID_KEYWORD = 63;
const DT_BEFORE_SYSTEM_LITERAL = 64;
const DT_SYSTEM_LITERAL = 65;
const DT_BEFORE_PUBLIC_ID = 66;
const DT_PUBLIC_ID = 67;
const DT_INTERNAL_SUBSET = 68;
const DT_STRING = 69;
const DT_DECLARATION_NAME = 70;
const DT_BEFORE_ENTITY_NAME = 71;
const DT_ENTITY_NAME = 72;
const DT_BEFORE_ENTITY_VALUE = 73;
const DT_ENTITY_VALUE = 74;
const DT_NUMERIC_REFERENCE_START = 75;
const DT_NUMERIC_REFERENCE = 76;
const DT_PE_REFERENCE_IN_VALUE = 77;
const DT_PE_REFERENCE_IN_DTD = 78;
const DT_PE_REFERENCE_DEFINITION_START = 79;
const DT_PE_REFERENCE_DEFINITION = 80;
const DT_PI_NAME = 81;
const DT_PI_DATA = 82;
const DT_SKIP_DECLARATION = 83;
const DT_COMMENT = 84;

const NAME_ATTRIBUTE = 0;
const NAME_OPENING_TAG = 1;
const NAME_CLOSING_TAG = 2;

/** xml-rs's pull parser (`reader/parser.rs` and `reader/parser/*`), pushing events to a sink. */
class XmlParser {
  readonly #lexer: Lexer;
  readonly #sink: XmlEventSink;
  #state = DOCUMENT_START;
  #stateAfterReference = OUTSIDE_TAG;
  #buf = "";
  #nameBuf = "";
  #seenPrefixSeparator = false;
  #entities = new Map<string, string>();
  /** In-scope namespace declarations, one map per open element after the defaults. */
  #namespaces: Array<Map<string, string>> = [
    new Map([
      ["xml", XML_NAMESPACE],
      ["xmlns", XMLNS_NAMESPACE],
      ["", ""]
    ])
  ];
  #openElements: QualifiedName[] = [];
  #encountered = SEEN_NONE;
  #xml11 = false;
  // xml-rs's MarkupData.
  #name = "";
  #refData = "";
  #quote = 0;
  #elementName: QualifiedName | null = null;
  #attributeName: QualifiedName | null = null;
  #attributeLine = 0;
  #attributeColumn = 0;
  #attributes: Array<{ name: QualifiedName; value: string }> = [];
  #attributePositions: Array<[number, number]> = [];
  #doctypeName = "";
  #doctypePublicId = "";
  #doctypeSystemId = "";

  constructor(markup: string, sink: XmlEventSink) {
    this.#lexer = new Lexer(markup);
    this.#sink = sink;
  }

  /** Parses to the end of the markup; throws an XmlSyntaxError at the first error. */
  run(): void {
    for (;;) {
      const token = this.#lexer.nextToken();
      if (token === EOF) {
        if (this.#openElements.length > 0) {
          throw this.#error("Unexpected end of stream: still inside the root element");
        }
        if (this.#encountered < SEEN_ELEMENT) {
          throw this.#error("Unexpected end of stream: no root element found");
        }
        if (this.#state !== OUTSIDE_TAG) {
          throw this.#error("Unexpected end of stream");
        }
        return;
      }
      this.#dispatch(token);
    }
  }

  #error(message: string): XmlSyntaxError {
    return this.#lexer.error(message);
  }

  #unexpectedToken(token: number): XmlSyntaxError {
    return this.#error(`Unexpected token: ${tokenText(token)}`);
  }

  #invalidCharacter(code: number): XmlSyntaxError {
    return this.#error(`Invalid character U+${code.toString(16).toUpperCase().padStart(4, "0")}`);
  }

  #isValidChar(c: number): boolean {
    return this.#xml11 ? isXml11Char(c) : isXml10Char(c);
  }

  #isValidCharNotRestricted(c: number): boolean {
    return this.#xml11 ? isXml11CharNotRestricted(c) : isXml10Char(c);
  }

  #setEncountered(seen: number): void {
    if (seen > this.#encountered) {
      this.#encountered = seen;
    }
  }

  #lookupNamespace(prefix: string): string | undefined {
    for (let index = this.#namespaces.length - 1; index >= 0; index--) {
      const uri = this.#namespaces[index].get(prefix);
      if (uri !== undefined) {
        return uri;
      }
    }
    return undefined;
  }

  #dispatch(token: number): void {
    const state = this.#state;
    if (state >= DOCTYPE_FIRST) {
      this.#insideDoctype(token, state);
      return;
    }
    switch (state) {
      case DOCUMENT_START:
        this.#documentStart(token);
        return;
      case OUTSIDE_TAG:
        this.#outsideTag(token);
        return;
      case REFERENCE:
        this.#insideReference(token);
        return;
      case COMMENT:
        this.#insideComment(token);
        return;
      case CDATA:
        this.#insideCData(token);
        return;
      case PI_NAME:
      case PI_DATA:
        this.#insideProcessingInstruction(token, state === PI_NAME);
        return;
      case CLOSING_TAG_NAME:
      case AFTER_CLOSING_TAG_NAME:
        this.#insideClosingTag(token, state);
        return;
      default:
        if (state < CLOSING_TAG_NAME) {
          this.#insideOpeningTag(token, state);
        } else {
          this.#insideDeclaration(token, state);
        }
    }
  }

  #documentStart(token: number): void {
    switch (token) {
      case COMMENT_START:
        this.#setEncountered(SEEN_COMMENT);
        this.#state = COMMENT;
        return;
      case OPENING_TAG_START:
        this.#setEncountered(SEEN_ELEMENT);
        this.#namespaces.push(new Map());
        this.#state = OPENING_TAG_NAME;
        return;
      case DOCTYPE_START:
        this.#setEncountered(SEEN_DOCTYPE);
        this.#state = DT_BEFORE_NAME;
        return;
      case PI_START:
        this.#state = PI_NAME;
        return;
    }
    if (token < 0) {
      throw this.#unexpectedToken(token);
    }
    this.#setEncountered(SEEN_ANY_CHARS);
    if (!isWhitespace(token)) {
      throw this.#error(`Unexpected characters outside the root element: ${tokenText(token)}`);
    }
    // Whitespace before the root element is skipped (ignore_root_level_whitespace).
    this.#state = OUTSIDE_TAG;
  }

  #outsideTag(token: number): void {
    const depth = this.#openElements.length;
    if (token >= 0) {
      if (isWhitespace(token)) {
        if (depth === 0) {
          return;
        }
      } else if (depth === 0) {
        throw this.#error(`Unexpected characters outside the root element: ${tokenText(token)}`);
      }
      if (!this.#isValidCharNotRestricted(token)) {
        throw this.#invalidCharacter(token);
      }
      this.#buf += String.fromCodePoint(token);
      return;
    }
    switch (token) {
      case COMMENT_END:
      case TAG_END:
      case EQUALS_SIGN:
      case DOUBLE_QUOTE:
      case SINGLE_QUOTE:
      case PI_END:
      case EMPTY_TAG_END:
        if (depth === 0) {
          throw this.#error(`Unexpected characters outside the root element: ${tokenText(token)}`);
        }
        this.#buf += tokenText(token);
        return;
      case REFERENCE_START:
        if (depth > 0) {
          this.#stateAfterReference = OUTSIDE_TAG;
          this.#state = REFERENCE;
          return;
        }
        break;
      case REFERENCE_END:
        if (depth > 0) {
          this.#buf += ";";
          return;
        }
        break;
    }
    // Markup: the text before it is reported first, unless the markup is an error.
    let next: number;
    if (token === OPENING_TAG_START && (depth > 0 || this.#encountered < SEEN_ELEMENT)) {
      this.#setEncountered(SEEN_ELEMENT);
      this.#namespaces.push(new Map());
      next = OPENING_TAG_NAME;
    } else if (token === CLOSING_TAG_START && depth > 0) {
      next = CLOSING_TAG_NAME;
    } else if (token === COMMENT_START) {
      this.#setEncountered(SEEN_COMMENT);
      next = COMMENT;
    } else if (token === DOCTYPE_START && this.#encountered < SEEN_DOCTYPE) {
      this.#setEncountered(SEEN_DOCTYPE);
      next = DT_BEFORE_NAME;
    } else if (token === PI_START) {
      next = PI_NAME;
    } else if (token === CDATA_START && depth > 0) {
      next = CDATA;
    } else {
      throw this.#unexpectedToken(token);
    }
    if (this.#buf !== "") {
      const text = this.#buf;
      this.#buf = "";
      this.#sink.characters(text);
    }
    this.#state = next;
  }

  #insideReference(token: number): void {
    if (
      token >= 0 &&
      (this.#refData === "" ? isNameStartChar(token) || token === HASH : isNameChar(token))
    ) {
      this.#refData += String.fromCodePoint(token);
      return;
    }
    if (token !== REFERENCE_END) {
      throw this.#error(`Unexpected token inside entity: ${tokenText(token)}`);
    }
    const name = this.#refData;
    this.#refData = "";
    if (name === "") {
      throw this.#error("Encountered empty entity");
    }
    let replacement = PREDEFINED_ENTITIES.get(name);
    if (replacement === undefined && name.startsWith("#")) {
      replacement = String.fromCodePoint(this.#numericReference(name.slice(1)));
    }
    if (replacement !== undefined) {
      this.#buf += replacement;
    } else {
      const value = this.#entities.get(name);
      if (value === undefined) {
        throw this.#error(`Unexpected entity: ${name}`);
      }
      if (this.#stateAfterReference === OUTSIDE_TAG) {
        this.#lexer.reparse(value);
      } else {
        this.#buf += value;
      }
    }
    this.#state = this.#stateAfterReference;
  }

  #numericReference(digits: string): number {
    const hex = digits.startsWith("x");
    const body = hex ? digits.slice(1) : digits;
    if (!(hex ? /^[\da-f]+$/i : /^\d+$/).test(body)) {
      throw this.#error(`Invalid numeric entity: ${digits}`);
    }
    const value = Number.parseInt(body, hex ? 16 : 10);
    if (value > 0xffffffff) {
      throw this.#error(`Invalid numeric entity: ${digits}`);
    }
    if (value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff) || !this.#isValidChar(value)) {
      throw this.#invalidCharacter(value);
    }
    return value;
  }

  #insideComment(token: number): void {
    if (token === COMMENT_END) {
      const data = this.#buf;
      this.#buf = "";
      this.#state = OUTSIDE_TAG;
      this.#sink.comment(data);
      return;
    }
    if (token >= 0 && !this.#isValidChar(token)) {
      throw this.#invalidCharacter(token);
    }
    this.#buf += tokenText(token);
  }

  #insideCData(token: number): void {
    if (token === CDATA_END) {
      const data = this.#buf;
      this.#buf = "";
      this.#state = OUTSIDE_TAG;
      this.#sink.cdata(data);
      return;
    }
    if (token >= 0 && !this.#isValidChar(token)) {
      throw this.#invalidCharacter(token);
    }
    this.#buf += tokenText(token);
  }

  #insideProcessingInstruction(token: number, readingName: boolean): void {
    const inDoctype = this.#state >= DOCTYPE_FIRST;
    if (readingName) {
      if (token >= 0 && (this.#buf === "" ? isNameStartChar(token) : isNameChar(token))) {
        this.#buf += String.fromCodePoint(token);
        return;
      }
      const name = this.#buf;
      this.#buf = "";
      if (token === PI_END || (token >= 0 && isWhitespace(token))) {
        if (name === "") {
          throw this.#error("Encountered processing instruction without a name");
        }
        if (token !== PI_END && name === "xml" && this.#encountered === SEEN_NONE) {
          this.#state = DECLARATION_BEFORE_VERSION;
          return;
        }
        if (name.toLowerCase() === "xml") {
          throw this.#error(
            `Invalid processing instruction: <?${name}\nThe XML spec only allows "<?xml" at the very beginning of the file, with no whitespace, comments, or any elements before it`
          );
        }
        if (token === PI_END) {
          if (inDoctype) {
            this.#state = DT_INTERNAL_SUBSET;
            return;
          }
          this.#setEncountered(SEEN_DECLARATION);
          this.#state = OUTSIDE_TAG;
          this.#sink.processingInstruction(name, "");
          return;
        }
        this.#name = name;
        if (inDoctype) {
          this.#state = DT_PI_DATA;
          return;
        }
        this.#setEncountered(SEEN_DECLARATION);
        this.#state = PI_DATA;
        return;
      }
      throw this.#error(
        `Unexpected token inside processing instruction: <?${name}${tokenText(token)}`
      );
    }
    if (token === PI_END) {
      const name = this.#name;
      const data = this.#buf;
      this.#name = "";
      this.#buf = "";
      if (inDoctype) {
        this.#state = DT_INTERNAL_SUBSET;
        return;
      }
      this.#state = OUTSIDE_TAG;
      this.#sink.processingInstruction(name, data);
      return;
    }
    if (token >= 0 && !this.#isValidChar(token)) {
      throw this.#invalidCharacter(token);
    }
    this.#buf += tokenText(token);
  }

  /**
   * Reads a qualified name a character at a time: returns the name at the token that ends it
   * (the caller looks at that token), null before.
   */
  #readQualifiedName(token: number, target: number): QualifiedName | null {
    if (token === COLON && this.#nameBuf !== "" && !this.#seenPrefixSeparator) {
      this.#nameBuf += ":";
      this.#seenPrefixSeparator = true;
      return null;
    }
    if (
      token >= 0 &&
      token !== COLON &&
      (this.#nameBuf === "" ? isNameStartChar(token) : isNameChar(token))
    ) {
      this.#nameBuf += String.fromCodePoint(token);
      return null;
    }
    if (
      (token === EQUALS_SIGN && target === NAME_ATTRIBUTE) ||
      (token === EMPTY_TAG_END && target === NAME_OPENING_TAG) ||
      (token === TAG_END && target !== NAME_ATTRIBUTE) ||
      (token >= 0 && isWhitespace(token))
    ) {
      this.#seenPrefixSeparator = false;
      const text = this.#nameBuf;
      this.#nameBuf = "";
      const parts = text.split(":");
      if (parts.length === 2 && parts[0] !== "" && parts[1] !== "") {
        return { prefix: parts[0], localName: parts[1], namespace: null };
      }
      if (parts.length === 1 && text !== "") {
        return { prefix: null, localName: text, namespace: null };
      }
      throw this.#error(`Qualified name is invalid: ${text}`);
    }
    throw this.#error(`Unexpected token inside qualified name: ${tokenText(token)}`);
  }

  /** Reads a quoted value: returns it at the closing quote, null before. */
  #readAttributeValue(token: number): string | null {
    if (token >= 0 && this.#quote === 0 && isWhitespace(token)) {
      return null;
    }
    if (token === DOUBLE_QUOTE || token === SINGLE_QUOTE) {
      if (this.#quote === 0) {
        this.#quote = token;
      } else if (this.#quote === token) {
        this.#quote = 0;
        const value = this.#buf;
        this.#buf = "";
        return value;
      } else {
        this.#buf += tokenText(token);
      }
      return null;
    }
    if (token === REFERENCE_START && this.#quote !== 0) {
      this.#stateAfterReference = this.#state;
      this.#state = REFERENCE;
      return null;
    }
    if (token === OPENING_TAG_START || token === PI_START) {
      throw this.#error("'<' is not allowed in attributes");
    }
    if (token >= 0 && !this.#isValidCharNotRestricted(token)) {
      throw this.#invalidCharacter(token);
    }
    if (this.#quote !== 0) {
      // Attribute-value normalization: a whitespace character becomes a space.
      this.#buf += token >= 0 && isWhitespace(token) ? " " : tokenText(token);
      return null;
    }
    throw this.#unexpectedToken(token);
  }

  #insideOpeningTag(token: number, state: number): void {
    switch (state) {
      case OPENING_TAG_NAME: {
        const name = this.#readQualifiedName(token, NAME_OPENING_TAG);
        if (name === null) {
          return;
        }
        if (name.prefix === "xml" || name.prefix === "xmlns") {
          throw this.#error(`'${name.prefix}' cannot be an element name prefix`);
        }
        this.#elementName = name;
        if (token === TAG_END || token === EMPTY_TAG_END) {
          this.#emitStartElement(token === EMPTY_TAG_END);
        } else {
          this.#state = OPENING_TAG;
        }
        return;
      }
      case OPENING_TAG:
        if (token === TAG_END || token === EMPTY_TAG_END) {
          this.#emitStartElement(token === EMPTY_TAG_END);
          return;
        }
        if (token >= 0 && isWhitespace(token)) {
          return;
        }
        if (token >= 0 && isNameStartChar(token)) {
          this.#attributeLine = this.#lexer.line;
          this.#attributeColumn = this.#lexer.column;
          this.#nameBuf += String.fromCodePoint(token);
          this.#state = ATTRIBUTE_NAME;
          return;
        }
        throw this.#unexpectedInOpeningTag(token);
      case ATTRIBUTE_NAME: {
        const name = this.#readQualifiedName(token, NAME_ATTRIBUTE);
        if (name !== null) {
          // The name ends at "=" or whitespace.
          this.#attributeName = name;
          this.#state = token === EQUALS_SIGN ? ATTRIBUTE_VALUE : AFTER_ATTRIBUTE_NAME;
        }
        return;
      }
      case AFTER_ATTRIBUTE_NAME:
        if (token === EQUALS_SIGN) {
          this.#state = ATTRIBUTE_VALUE;
          return;
        }
        if (token >= 0 && isWhitespace(token)) {
          return;
        }
        throw this.#unexpectedInOpeningTag(token);
      case ATTRIBUTE_VALUE: {
        const value = this.#readAttributeValue(token);
        if (value !== null) {
          this.#addAttribute(value);
        }
        return;
      }
      case AFTER_ATTRIBUTE_VALUE:
        if (token >= 0 && isWhitespace(token)) {
          this.#state = OPENING_TAG;
          return;
        }
        if (token === TAG_END || token === EMPTY_TAG_END) {
          this.#emitStartElement(token === EMPTY_TAG_END);
          return;
        }
        throw this.#unexpectedInOpeningTag(token);
    }
  }

  #unexpectedInOpeningTag(token: number): XmlSyntaxError {
    return this.#error(`Unexpected token inside opening tag: ${tokenText(token)}`);
  }

  #addAttribute(value: string): void {
    const name = this.#attributeName!;
    this.#attributeName = null;
    const declarations = this.#namespaces[this.#namespaces.length - 1];
    if (name.prefix === "xmlns") {
      if (name.localName === "xmlns") {
        throw this.#error("Cannot redefine XMLNS prefix");
      }
      if (name.localName === "xml" && value !== XML_NAMESPACE) {
        throw this.#error("Default XMLNS prefix cannot be rebound to another value");
      }
      if (value === "") {
        throw this.#error(`Cannot undefine prefix '${name.localName}'`);
      }
      // The first declaration of a prefix in a tag wins.
      if (!declarations.has(name.localName)) {
        declarations.set(name.localName, value);
      }
    } else if (name.prefix === null && name.localName === "xmlns") {
      if (
        value === "xmlns" ||
        value === "xml" ||
        value === XML_NAMESPACE ||
        value === XMLNS_NAMESPACE
      ) {
        throw this.#error(`Namespace '${value}' cannot be default`);
      }
      if (!declarations.has("")) {
        declarations.set("", value);
      }
    } else {
      this.#attributePositions.push([this.#attributeLine, this.#attributeColumn]);
      this.#attributes.push({ name, value });
    }
    this.#state = AFTER_ATTRIBUTE_VALUE;
  }

  #emitStartElement(selfClosing: boolean): void {
    const name = this.#elementName!;
    const attributes = this.#attributes;
    const positions = this.#attributePositions;
    this.#elementName = null;
    this.#attributes = [];
    this.#attributePositions = [];
    const namespace = this.#lookupNamespace(name.prefix ?? "");
    if (namespace === undefined) {
      throw this.#error(`Element ${nameText(name)} prefix is unbound`);
    }
    name.namespace = namespace || null;
    for (let index = 0; index < attributes.length; index++) {
      const attributeName = attributes[index].name;
      if (attributeName.prefix !== null) {
        const attributeNamespace = this.#lookupNamespace(attributeName.prefix);
        if (attributeNamespace === undefined) {
          const [line, column] = positions[index];
          throw new XmlSyntaxError(
            `Attribute ${nameText(attributeName)} prefix is unbound`,
            line,
            column
          );
        }
        attributeName.namespace = attributeNamespace || null;
      }
    }
    for (let index = 1; index < attributes.length; index++) {
      const { namespace: ns, localName } = attributes[index].name;
      for (let earlier = 0; earlier < index; earlier++) {
        const other = attributes[earlier].name;
        if (other.localName === localName && other.namespace === ns) {
          const [line, column] = positions[index];
          throw new XmlSyntaxError(
            `Attribute '${nameText(attributes[index].name)}' is redefined`,
            line,
            column
          );
        }
      }
    }
    this.#state = OUTSIDE_TAG;
    this.#sink.startElement(name, attributes, this.#namespaces[this.#namespaces.length - 1]);
    if (selfClosing) {
      this.#namespaces.pop();
      this.#sink.endElement();
    } else {
      this.#openElements.push(name);
    }
  }

  #insideClosingTag(token: number, state: number): void {
    if (state === CLOSING_TAG_NAME) {
      const name = this.#readQualifiedName(token, NAME_CLOSING_TAG);
      if (name === null) {
        return;
      }
      if (name.prefix === "xml" || name.prefix === "xmlns") {
        throw this.#error(`'${name.prefix}' cannot be an element name prefix`);
      }
      this.#elementName = name;
      // The name ends at ">" or whitespace.
      if (token === TAG_END) {
        this.#emitEndElement();
      } else {
        this.#state = AFTER_CLOSING_TAG_NAME;
      }
      return;
    }
    if (token === TAG_END) {
      this.#emitEndElement();
    } else if (!(token >= 0 && isWhitespace(token))) {
      throw this.#error(`Unexpected token inside closing tag: ${tokenText(token)}`);
    }
  }

  #emitEndElement(): void {
    const name = this.#elementName!;
    this.#elementName = null;
    const namespace = this.#lookupNamespace(name.prefix ?? "");
    if (namespace === undefined) {
      throw this.#error(`Element ${nameText(name)} prefix is unbound`);
    }
    name.namespace = namespace || null;
    const open = this.#openElements.pop()!;
    if (!sameName(name, open)) {
      throw this.#error(`Unexpected closing tag: ${nameText(name)} != ${nameText(open)}`);
    }
    this.#namespaces.pop();
    this.#state = OUTSIDE_TAG;
    this.#sink.endElement();
  }

  #insideDeclaration(token: number, state: number): void {
    const whitespace = token >= 0 && isWhitespace(token);
    switch (state) {
      case DECLARATION_BEFORE_VERSION:
        if (token === 0x76 /* v */) {
          this.#state = DECLARATION_VERSION;
        } else if (!whitespace) {
          throw this.#unexpectedToken(token);
        }
        return;
      case DECLARATION_VERSION:
      case DECLARATION_ENCODING:
      case DECLARATION_STANDALONE: {
        // The name's first letter was read by the state before.
        const rest =
          state === DECLARATION_VERSION
            ? "ersion"
            : state === DECLARATION_ENCODING
              ? "ncoding"
              : "tandalone";
        const name = this.#readQualifiedName(token, NAME_ATTRIBUTE);
        if (name === null) {
          return;
        }
        // xml-rs compares the local name only.
        if (name.localName !== rest) {
          throw this.#error(
            state === DECLARATION_VERSION
              ? `Unexpected name inside XML declaration: ${nameText(name)}`
              : `Unexpected name: ${nameText(name)}`
          );
        }
        this.#state = token === EQUALS_SIGN ? state + 2 : state + 1;
        return;
      }
      case DECLARATION_AFTER_VERSION:
      case DECLARATION_AFTER_ENCODING:
      case DECLARATION_AFTER_STANDALONE:
        if (token === EQUALS_SIGN) {
          this.#state = state + 1;
        } else if (!whitespace) {
          throw this.#unexpectedToken(token);
        }
        return;
      case DECLARATION_VERSION_VALUE:
      case DECLARATION_ENCODING_VALUE:
      case DECLARATION_STANDALONE_VALUE: {
        const value = this.#readAttributeValue(token);
        if (value === null) {
          return;
        }
        if (state === DECLARATION_VERSION_VALUE) {
          if (value === "1.1") {
            this.#xml11 = true;
          } else if (!/^1\.\d+$/.test(value)) {
            throw this.#error(`Invalid XML version: ${value}`);
          }
        } else if (state === DECLARATION_STANDALONE_VALUE && value !== "yes" && value !== "no") {
          throw this.#error(`Invalid standalone declaration value: ${value}`);
        }
        // Chromium decodes the markup before parsing, so a declared encoding is ignored.
        this.#state = state + 1;
        return;
      }
      case DECLARATION_AFTER_VERSION_VALUE:
      case DECLARATION_AFTER_ENCODING_VALUE:
        if (whitespace) {
          this.#state = state + 1;
          return;
        }
        if (token === PI_END) {
          this.#endDeclaration();
          return;
        }
        throw this.#unexpectedToken(token);
      case DECLARATION_BEFORE_ENCODING:
      case DECLARATION_BEFORE_STANDALONE:
        if (token === 0x65 /* e */ && state === DECLARATION_BEFORE_ENCODING) {
          this.#state = DECLARATION_ENCODING;
        } else if (token === 0x73 /* s */) {
          this.#state = DECLARATION_STANDALONE;
        } else if (token === PI_END) {
          this.#endDeclaration();
        } else if (!whitespace) {
          throw this.#unexpectedToken(token);
        }
        return;
      case DECLARATION_AFTER_STANDALONE_VALUE:
        if (token === PI_END) {
          this.#endDeclaration();
        } else if (!whitespace) {
          throw this.#unexpectedToken(token);
        }
        return;
    }
  }

  #endDeclaration(): void {
    this.#encountered = SEEN_DECLARATION;
    this.#state = OUTSIDE_TAG;
  }

  #insideDoctype(token: number, state: number): void {
    const char = token >= 0;
    const whitespace = char && isWhitespace(token);
    switch (state) {
      case DT_BEFORE_NAME:
        if (whitespace) {
          return;
        }
        if (char && isNameStartChar(token)) {
          this.#buf += String.fromCodePoint(token);
          this.#state = DT_NAME;
          return;
        }
        throw this.#unexpectedToken(token);
      case DT_NAME:
        if (token === TAG_END) {
          this.#doctypeName = this.#buf;
          this.#buf = "";
          this.#emitDoctype();
          return;
        }
        if (whitespace) {
          this.#doctypeName = this.#buf;
          this.#buf = "";
          this.#state = DT_OUTSIDE;
          return;
        }
        if (char && isNameChar(token)) {
          this.#buf += String.fromCodePoint(token);
          return;
        }
        throw this.#unexpectedToken(token);
      case DT_EXTERNAL_ID_KEYWORD:
        if (char && token >= 0x41 && token <= 0x5a) {
          this.#buf += String.fromCodePoint(token);
          if (this.#buf === "SYSTEM") {
            this.#buf = "";
            this.#state = DT_BEFORE_SYSTEM_LITERAL;
            return;
          }
          if (this.#buf === "PUBLIC") {
            this.#buf = "";
            this.#state = DT_BEFORE_PUBLIC_ID;
            return;
          }
          if ("PUBLIC".startsWith(this.#buf) || "SYSTEM".startsWith(this.#buf)) {
            return;
          }
        }
        throw this.#unexpectedToken(token);
      case DT_BEFORE_SYSTEM_LITERAL:
      case DT_BEFORE_PUBLIC_ID:
        if (whitespace) {
          return;
        }
        if (token === SINGLE_QUOTE || token === DOUBLE_QUOTE) {
          this.#quote = token;
          this.#buf = "";
          this.#state = state === DT_BEFORE_SYSTEM_LITERAL ? DT_SYSTEM_LITERAL : DT_PUBLIC_ID;
          return;
        }
        throw this.#unexpectedToken(token);
      case DT_SYSTEM_LITERAL:
      case DT_PUBLIC_ID:
        if (token === SINGLE_QUOTE || token === DOUBLE_QUOTE) {
          if (token !== this.#quote) {
            this.#buf += tokenText(token);
            return;
          }
          this.#quote = 0;
          if (state === DT_SYSTEM_LITERAL) {
            this.#doctypeSystemId = this.#buf;
            this.#state = DT_OUTSIDE;
          } else {
            this.#doctypePublicId = this.#buf;
            this.#state = DT_BEFORE_SYSTEM_LITERAL;
          }
          this.#buf = "";
          return;
        }
        if (
          state === DT_SYSTEM_LITERAL
            ? char
            : (char && isPubidChar(token)) || token === REFERENCE_END
        ) {
          this.#buf += tokenText(token);
          return;
        }
        throw this.#unexpectedToken(token);
      case DT_OUTSIDE:
        if (token === TAG_END) {
          this.#emitDoctype();
          return;
        }
        if (token === LEFT_BRACKET) {
          this.#state = DT_INTERNAL_SUBSET;
          return;
        }
        if (token === 0x53 /* S */ || token === 0x50 /* P */) {
          this.#buf += String.fromCodePoint(token);
          this.#state = DT_EXTERNAL_ID_KEYWORD;
          return;
        }
        if (whitespace) {
          return;
        }
        throw this.#unexpectedToken(token);
      case DT_INTERNAL_SUBSET:
        if (token === RIGHT_BRACKET) {
          this.#state = DT_OUTSIDE;
        } else if (token === SINGLE_QUOTE || token === DOUBLE_QUOTE) {
          this.#quote = token;
          this.#state = DT_STRING;
        } else if (token === COMMENT_START) {
          this.#state = DT_COMMENT;
        } else if (token === PERCENT) {
          this.#refData = "%";
          this.#state = DT_PE_REFERENCE_IN_DTD;
        } else if (token === MARKUP_DECLARATION_START) {
          this.#buf = "";
          this.#state = DT_DECLARATION_NAME;
        } else if (token === PI_START) {
          this.#buf = "";
          this.#state = DT_PI_NAME;
        } else if (!whitespace) {
          throw this.#unexpectedToken(token);
        }
        return;
      case DT_PI_NAME:
      case DT_PI_DATA:
        this.#insideProcessingInstruction(token, state === DT_PI_NAME);
        return;
      case DT_STRING:
        if (token === this.#quote) {
          this.#quote = 0;
          this.#state = DT_INTERNAL_SUBSET;
        }
        return;
      case DT_COMMENT:
        if (token === COMMENT_END) {
          this.#state = DT_INTERNAL_SUBSET;
        }
        return;
      case DT_DECLARATION_NAME:
        if (char && token >= 0x41 && token <= 0x5a) {
          this.#buf += String.fromCodePoint(token);
          return;
        }
        if (whitespace) {
          const keyword = this.#buf;
          this.#buf = "";
          if (keyword === "ENTITY") {
            this.#state = DT_BEFORE_ENTITY_NAME;
          } else if (keyword === "NOTATION" || keyword === "ELEMENT" || keyword === "ATTLIST") {
            this.#state = DT_SKIP_DECLARATION;
          } else {
            throw this.#error(`Unknown markup declaration: ${keyword}`);
          }
          return;
        }
        throw this.#unexpectedToken(token);
      case DT_BEFORE_ENTITY_NAME:
        this.#name = "";
        if (whitespace) {
          return;
        }
        if (token === PERCENT) {
          this.#name = "%";
          this.#state = DT_PE_REFERENCE_DEFINITION_START;
          return;
        }
        if (char && isNameStartChar(token)) {
          this.#name = String.fromCodePoint(token);
          this.#state = DT_ENTITY_NAME;
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_ENTITY_NAME:
      case DT_PE_REFERENCE_DEFINITION:
        if (whitespace) {
          this.#state = DT_BEFORE_ENTITY_VALUE;
          return;
        }
        if (char && isNameChar(token)) {
          this.#name += String.fromCodePoint(token);
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_PE_REFERENCE_DEFINITION_START:
        if (whitespace) {
          return;
        }
        if (char && isNameStartChar(token)) {
          this.#name += String.fromCodePoint(token);
          this.#state = DT_PE_REFERENCE_DEFINITION;
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_BEFORE_ENTITY_VALUE:
        this.#buf = "";
        if (whitespace) {
          return;
        }
        if (token === 0x53 /* S */ || token === 0x50 /* P */) {
          // An external entity: its name is known, its text isn't loaded.
          if (!this.#entities.has(this.#name)) {
            this.#entities.set(this.#name, "");
          }
          this.#name = "";
          this.#state = DT_SKIP_DECLARATION;
          return;
        }
        if (token === SINGLE_QUOTE || token === DOUBLE_QUOTE) {
          this.#quote = token;
          this.#state = DT_ENTITY_VALUE;
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_ENTITY_VALUE:
        if (token === SINGLE_QUOTE || token === DOUBLE_QUOTE) {
          if (token !== this.#quote) {
            this.#buf += tokenText(token);
            return;
          }
          this.#quote = 0;
          // The first definition of an entity wins.
          if (!this.#entities.has(this.#name)) {
            this.#entities.set(this.#name, this.#buf);
          }
          this.#name = "";
          this.#buf = "";
          this.#state = DT_SKIP_DECLARATION;
          return;
        }
        if (token === REFERENCE_START || token === AMPERSAND) {
          this.#refData = "";
          this.#state = DT_NUMERIC_REFERENCE_START;
          return;
        }
        if (token === PERCENT) {
          this.#refData = "%";
          this.#state = DT_PE_REFERENCE_IN_VALUE;
          return;
        }
        if (char) {
          if (!this.#isValidChar(token)) {
            throw this.#invalidCharacter(token);
          }
          this.#buf += String.fromCodePoint(token);
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_PE_REFERENCE_IN_DTD:
      case DT_PE_REFERENCE_IN_VALUE:
        if (char && isNameChar(token)) {
          this.#refData += String.fromCodePoint(token);
          return;
        }
        if (token === REFERENCE_END || token === SEMICOLON) {
          const name = this.#refData;
          this.#refData = "";
          const value = this.#entities.get(name);
          if (value === undefined) {
            throw this.#error(`Undefined entity: ${name}`);
          }
          if (state === DT_PE_REFERENCE_IN_DTD) {
            this.#lexer.reparse(value);
            this.#state = DT_INTERNAL_SUBSET;
          } else {
            // xml-rs has no limit here, so nested parameter entities can build a value of
            // 10^10 characters from a few lines. Chromium 158 expands a 10^6-character one; a
            // value past 1,000,000 UTF-16 code units is an error here, where Chromium keeps
            // expanding.
            if (this.#buf.length + value.length > MAX_ENTITY_EXPANSION_LENGTH) {
              throw this.#error("Entity too big");
            }
            this.#buf += value;
            this.#state = DT_ENTITY_VALUE;
          }
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_NUMERIC_REFERENCE_START:
        if (token === HASH) {
          this.#state = DT_NUMERIC_REFERENCE;
          return;
        }
        if (char) {
          if (!this.#isValidChar(token)) {
            throw this.#invalidCharacter(token);
          }
          this.#buf += `&${String.fromCodePoint(token)}`;
          this.#state = DT_ENTITY_VALUE;
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_NUMERIC_REFERENCE:
        if (token === REFERENCE_END || token === SEMICOLON) {
          const digits = this.#refData;
          this.#refData = "";
          this.#buf += String.fromCodePoint(this.#numericReference(digits));
          this.#state = DT_ENTITY_VALUE;
          return;
        }
        if (char) {
          if (!this.#isValidChar(token)) {
            throw this.#invalidCharacter(token);
          }
          this.#refData += String.fromCodePoint(token);
          return;
        }
        throw this.#unexpectedInEntity(token);
      case DT_SKIP_DECLARATION:
        if (token === TAG_END) {
          this.#state = DT_INTERNAL_SUBSET;
        }
        return;
    }
  }

  #unexpectedInEntity(token: number): XmlSyntaxError {
    return this.#error(`Unexpected token inside entity: ${tokenText(token)}`);
  }

  #emitDoctype(): void {
    this.#state = OUTSIDE_TAG;
    this.#sink.doctype(this.#doctypeName, this.#doctypePublicId, this.#doctypeSystemId);
  }
}

const PREDEFINED_ENTITIES = new Map([
  ["lt", "<"],
  ["gt", ">"],
  ["amp", "&"],
  ["apos", "'"],
  ["quot", '"']
]);

const PARSER_ERROR_STYLE =
  "display: block; white-space: pre; border: 2px solid #c77; padding: 0 1em 0 1em; margin: 1em; background-color: #fdd; color: black";
const SVG_ERROR_PAGE_STYLE =
  "html, body { height: 100% } parsererror + svg { width: 100%; height: 100% }";

/**
 * Parses `markup` into the empty `document`, as Chromium's XML document parser does: on a
 * well-formedness error the document keeps the nodes parsed before it, and Chromium's error
 * block goes in (insertErrorBlock).
 */
export function parseXmlIntoDocument(document: Document, markup: string): void {
  const stack: Element[] = [];
  const topLevel: Node[] = [];
  // Chromium creates a text node when the parser reports text and fills it in at the next
  // event, so text right before an error stays as an empty text node.
  let pendingText: string | null = null;
  let pendingParent: Element | null = null;
  const appendNode = (node: Node, parent: Element | undefined): void => {
    if (parent) {
      // As the HTML standard has XML parsers do, a template's children go in its content.
      (parent instanceof HTMLTemplateElement ? parent.content : parent)._appendChild(node);
    } else {
      topLevel.push(node);
    }
  };
  const flushText = (): void => {
    if (pendingText !== null) {
      appendNode(document.createTextNode(pendingText), pendingParent!);
      pendingText = null;
    }
  };
  const sink: XmlEventSink = {
    startElement(name, attributes, declarations) {
      flushText();
      const element = document.createElementNS(
        name.namespace,
        name.prefix === null ? name.localName : `${name.prefix}:${name.localName}`
      );
      // Chromium adds the tag's namespace declarations first, by prefix.
      for (const prefix of [...declarations.keys()].sort()) {
        element.setAttributeNS(
          XMLNS_NAMESPACE,
          prefix === "" ? "xmlns" : `xmlns:${prefix}`,
          declarations.get(prefix)!
        );
      }
      for (const { name: attributeName, value } of attributes) {
        if (attributeName.prefix === null) {
          setAttributeOf(element, attributeName.localName, value);
        } else {
          element.setAttributeNS(
            attributeName.namespace,
            `${attributeName.prefix}:${attributeName.localName}`,
            value
          );
        }
      }
      appendNode(element, stack.at(-1));
      stack.push(element);
    },
    endElement() {
      flushText();
      stack.pop();
    },
    characters(data) {
      flushText();
      pendingText = data;
      pendingParent = stack.at(-1)!;
    },
    cdata(data) {
      flushText();
      appendNode(document._wrap(document._native.createCDATASection(data)), stack.at(-1));
    },
    comment(data) {
      flushText();
      appendNode(document.createComment(data), stack.at(-1));
    },
    processingInstruction(target, data) {
      // Known gap: Chromium drops one whose target fails Blink's name check ("a😀", "ǅ").
      flushText();
      appendNode(
        document._wrap(
          document._native.createProcessingInstruction(target, data.replace(/^[ \t\r\n]+/, ""))
        ),
        stack.at(-1)
      );
    },
    doctype(name, publicId, systemId) {
      flushText();
      appendNode(document.implementation.createDocumentType(name, publicId, systemId), undefined);
    }
  };

  let error: XmlSyntaxError | null = null;
  try {
    new XmlParser(markup, sink).run();
    flushText();
  } catch (caught) {
    if (!(caught instanceof XmlSyntaxError)) {
      throw caught;
    }
    error = caught;
    if (pendingText !== null) {
      appendNode(document.createTextNode(""), pendingParent!);
    }
  }
  for (const node of topLevel) {
    document._appendChild(node);
  }
  if (error) {
    // Chromium reads xml-rs's UTF-8 message as Latin-1: "é" shows as "Ã©".
    let message = "";
    for (const byte of new TextEncoder().encode(error.message)) {
      message += String.fromCharCode(byte);
    }
    insertErrorBlock(
      document,
      `error on line ${error.line + 1} at column ${error.column + 1}: ${message}`
    );
  }
}

/** Chromium's XMLErrors::InsertErrorMessageBlock. */
function insertErrorBlock(document: Document, message: string): void {
  const create = (localName: string): Element =>
    document.createElementNS(HTML_NAMESPACE, localName);
  const root = document.firstElementChild;
  let parent: Element;
  if (!root) {
    const html = create("html");
    parent = create("body");
    html._appendChild(parent);
    document._appendChild(html);
  } else if (root.namespaceURI === SVG_NAMESPACE) {
    const html = create("html");
    const head = create("head");
    const style = create("style");
    style._appendChild(document.createTextNode(SVG_ERROR_PAGE_STYLE));
    head._appendChild(style);
    html._appendChild(head);
    parent = create("body");
    html._appendChild(parent);
    document._removeChild(root);
    document._appendChild(html);
    parent._appendChild(root);
  } else {
    parent = root;
  }
  const block = create("parsererror");
  block.setAttribute("style", PARSER_ERROR_STYLE);
  const heading = create("h3");
  heading._appendChild(document.createTextNode("This page contains the following errors:"));
  const details = create("div");
  details.setAttribute("style", "font-family:monospace;font-size:12px");
  details._appendChild(document.createTextNode(message));
  const footer = create("h3");
  footer._appendChild(
    document.createTextNode("Below is a rendering of the page up to the first error.")
  );
  block._appendChild(heading);
  block._appendChild(details);
  block._appendChild(footer);
  parent._insertBefore(block, parent.firstChild);
}
