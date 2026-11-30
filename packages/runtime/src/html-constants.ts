export const VALID_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "date",
  "datetime-local",
  "email",
  "file",
  "hidden",
  "image",
  "month",
  "number",
  "password",
  "radio",
  "range",
  "reset",
  "search",
  "submit",
  "tel",
  "text",
  "time",
  "url",
  "week"
]);

export const VALID_REFERRER_POLICIES = new Set([
  "no-referrer",
  "no-referrer-when-downgrade",
  "same-origin",
  "origin",
  "strict-origin",
  "origin-when-cross-origin",
  "strict-origin-when-cross-origin",
  "unsafe-url"
]);

/** The HTML Standard's autocapitalize keywords, by lowercase attribute value, and their states. */
export const AUTOCAPITALIZE_STATES = new Map([
  ["off", "none"],
  ["none", "none"],
  ["on", "sentences"],
  ["sentences", "sentences"],
  ["words", "words"],
  ["characters", "characters"]
]);

/** Elements whose autocapitalize defaults to their form owner's. */
export const AUTOCAPITALIZE_INHERITING_ELEMENTS = new Set([
  "button",
  "fieldset",
  "input",
  "output",
  "select",
  "textarea"
]);
