/** Lowercases only the ASCII letters of `value`, as the DOM's ASCII lowercase does. */
export function asciiLowercase(value: unknown): string {
  const string = String(value);
  for (let index = 0; index < string.length; index++) {
    // `toLowerCase` also maps other letters, such as the Kelvin sign to `k`.
    if (string.charCodeAt(index) > 0x7f) {
      return string.replace(/[A-Z]/g, (character) => character.toLowerCase());
    }
  }
  return string.toLowerCase();
}

/** Uppercases only the ASCII letters of `value`, as the DOM's ASCII uppercase does. */
export function asciiUppercase(value: string): string {
  for (let index = 0; index < value.length; index++) {
    // `toUpperCase` also maps other letters, such as é to É and ſ to S.
    if (value.charCodeAt(index) > 0x7f) {
      return value.replace(/[a-z]/g, (character) => character.toUpperCase());
    }
  }
  return value.toUpperCase();
}

/**
 * Whether HTML element `nodeName` (uppercase) has an interface other than
 * HTMLUnknownElement: the wrapper factory's default case and define()'s `extends`
 * check read it.
 */
export function isKnownHTMLElementName(nodeName: string): boolean {
  return KNOWN_HTML_ELEMENT_NAMES.has(nodeName);
}

const KNOWN_HTML_ELEMENT_NAMES = new Set([
  "A",
  "ABBR",
  "ACRONYM",
  "ADDRESS",
  "AREA",
  "ARTICLE",
  "ASIDE",
  "AUDIO",
  "B",
  "BASE",
  "BASEFONT",
  "BDI",
  "BDO",
  "BIG",
  "BLOCKQUOTE",
  "BODY",
  "BR",
  "BUTTON",
  "CANVAS",
  "CAPTION",
  "CENTER",
  "CITE",
  "CODE",
  "COL",
  "COLGROUP",
  "DATA",
  "DATALIST",
  "DD",
  "DEL",
  "DETAILS",
  "DFN",
  "DIALOG",
  "DIR",
  "DIV",
  "DL",
  "DT",
  "EM",
  "EMBED",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FONT",
  "FOOTER",
  "FORM",
  "FRAME",
  "FRAMESET",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEAD",
  "HEADER",
  "HGROUP",
  "HR",
  "HTML",
  "I",
  "IFRAME",
  "IMG",
  "INPUT",
  "INS",
  "KBD",
  "LABEL",
  "LEGEND",
  "LI",
  "LINK",
  "LISTING",
  "MAIN",
  "MAP",
  "MARK",
  "MARQUEE",
  "MENU",
  "META",
  "METER",
  "NAV",
  "NOBR",
  "NOEMBED",
  "NOFRAMES",
  "NOSCRIPT",
  "OBJECT",
  "OL",
  "OPTGROUP",
  "OPTION",
  "OUTPUT",
  "P",
  "PARAM",
  "PICTURE",
  "PLAINTEXT",
  "PRE",
  "PROGRESS",
  "Q",
  "RB",
  "RP",
  "RT",
  "RTC",
  "RUBY",
  "S",
  "SAMP",
  "SCRIPT",
  "SEARCH",
  "SECTION",
  "SELECT",
  "SLOT",
  "SMALL",
  "SOURCE",
  "SPAN",
  "STRIKE",
  "STRONG",
  "STYLE",
  "SUB",
  "SUMMARY",
  "SUP",
  "TABLE",
  "TBODY",
  "TD",
  "TEMPLATE",
  "TEXTAREA",
  "TFOOT",
  "TH",
  "THEAD",
  "TIME",
  "TITLE",
  "TR",
  "TRACK",
  "TT",
  "U",
  "UL",
  "VAR",
  "VIDEO",
  "WBR",
  "XMP"
]);
