// The platform's DOMException, so errors native-dom throws carry the
// standard name, legacy code and constants, and are instances of the same
// DOMException class that window.DOMException and test harnesses check.
export const DOMException = globalThis.DOMException;
export type DOMException = globalThis.DOMException;

const docsBase = "https://github.com/Dunqing/native-dom/blob/main/docs/";

/** A link to a section of native-dom's docs, for error messages. */
export function docsLink(page: string, anchor: string): string {
  return `${docsBase}${page}#${anchor}`;
}

/**
 * The error a script navigation native-dom can't follow throws: a reload, or a `javascript:`
 * URL. native-dom has one document per window and loads nothing; other navigations only
 * change the URL (docs/migration.md, "Navigation"). `context` is Chromium's prefix, as
 * "Failed to execute 'reload' on 'Location'".
 */
export function navigationError(
  context: string,
  url: string,
  kind: "reload" | "javascript"
): DOMException {
  const what =
    kind === "reload"
      ? `native-dom doesn't reload the document (${url})`
      : `native-dom doesn't run javascript: URLs (${url})`;
  return new DOMException(
    `${context}: ${what}; navigating to another URL only changes the URL, keeping the ` +
      "document. " +
      docsLink("migration.md", "navigation"),
    "NotSupportedError"
  );
}

/**
 * Checks an options object of native-dom's against the options it takes, so a misspelled or
 * unknown option fails instead of doing nothing. TypeError, as WebIDL throws for a value of
 * the wrong type. `subject` names the object, as "environmentOptions.nativeDom"; `removed`
 * are names another check reports with their replacement.
 */
export function checkOptionNames(
  options: unknown,
  subject: string,
  known: readonly string[],
  removed: readonly string[] = []
): void {
  if (options === undefined || options === null) {
    return;
  }
  if (typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError(
      `${subject} must be an object, not ${describeValue(options)}. ` +
        docsLink("options.md", "user-facing")
    );
  }
  for (const name of Object.keys(options)) {
    if (known.includes(name) || removed.includes(name)) {
      continue;
    }
    const suggestion = closestName(name, known);
    throw new TypeError(
      `${subject}.${name} is not an option` +
        (suggestion === null ? "." : `; did you mean ${subject}.${suggestion}?`) +
        ` Options: ${known.join(", ")}. ${docsLink("options.md", "user-facing")}`
    );
  }
}

/** Checks that a boolean option, when set, is a boolean. */
export function checkBooleanOption(value: unknown, subject: string): void {
  if (value !== undefined && typeof value !== "boolean") {
    throw new TypeError(
      `${subject} must be true or false, not ${describeValue(value)}. ` +
        docsLink("options.md", "user-facing")
    );
  }
}

/**
 * Checks the `browser` option and returns the profile it selects: `"chromium"` (the
 * default) or `"firefox"`, which isn't implemented yet (docs/design/browser-profiles.md).
 */
export function checkBrowserOption(value: unknown, subject: string): "chromium" | "firefox" {
  if (value === undefined || value === "chromium") {
    return "chromium";
  }
  if (value === "firefox") {
    throw new Error(
      `${subject} "firefox" is not supported yet; native-dom emulates Chromium only. ` +
        docsLink("design/browser-profiles.md", "phases")
    );
  }
  throw new TypeError(
    `${subject} must be "chromium" or "firefox", not ${describeValue(value)}. ` +
      docsLink("options.md", "user-facing")
  );
}

function describeValue(value: unknown): string {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (value === null || Array.isArray(value)) {
    return value === null ? "null" : "an array";
  }
  return typeof value === "object" || typeof value === "function"
    ? `a ${typeof value}`
    : String(value);
}

/** The known name closest to `name`: the same ignoring case, or at most two edits away. */
function closestName(name: string, known: readonly string[]): string | null {
  const lower = name.toLowerCase();
  let best: string | null = null;
  let bestDistance = 3;
  for (const candidate of known) {
    const distance =
      candidate.toLowerCase() === lower ? 0 : editDistance(lower, candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[b.length]!;
}
