export interface CookieEntry {
  readonly hasValue: boolean;
  readonly name: string;
  readonly value: string;
  readonly expired: boolean;
  /** When the cookie expires, in milliseconds since the epoch; Infinity for a session cookie. */
  readonly expiresAt: number;
}

export function parseDocumentCookie(cookieText: string, currentUrl: string): CookieEntry | null {
  const [pair, ...attributes] = cookieText.split(";");
  // split() always returns at least one string.
  const trimmedPair = pair.trim();
  if (!trimmedPair) {
    return null;
  }
  // Parsed when a Domain or Path attribute first needs it.
  let current: globalThis.URL | undefined;
  let expires: Date | null = null;
  // Max-Age wins over Expires (RFC 6265 5.3 step 3).
  let maxAge: number | null = null;
  // The last Path attribute's (RFC 6265 5.3 step 7).
  let path: string | null = null;
  for (const attribute of attributes) {
    const [rawName, ...rawValue] = attribute.split("=");
    const name = rawName.trim().toLowerCase();
    const value = rawValue.join("=").trim();
    if (name === "domain") {
      // Chromium ignores an empty Domain attribute, leaving a host-only cookie.
      if (!value) {
        continue;
      }
      const domain = value.replace(/^\./, "").toLowerCase();
      const hostname = (current ??= cookieURL(currentUrl)).hostname.toLowerCase();
      if (!domain || (hostname !== domain && !hostname.endsWith(`.${domain}`))) {
        return null;
      }
    } else if (name === "path") {
      // A value that doesn't start with "/" stands for the default path (RFC 6265 5.2.4).
      path = value.startsWith("/") ? value : defaultPath((current ??= cookieURL(currentUrl)));
    } else if (name === "expires") {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) {
        expires = date;
      }
    } else if (name === "max-age") {
      // A delta that isn't an optionally negative integer is ignored; zero or less expires
      // the cookie at once (RFC 6265 5.2.2).
      if (/^-?\d+$/.test(value)) {
        const seconds = Number(value);
        maxAge = seconds <= 0 ? -Infinity : seconds * 1000;
      }
    } else if (name === "httponly") {
      // document.cookie can neither set nor read an HttpOnly cookie.
      return null;
    }
  }
  if (path !== null && !pathMatches((current ??= cookieURL(currentUrl)).pathname, path)) {
    // Chromium stores such a cookie but never shows it to this document, whose cookie URL
    // stays the one it loaded with.
    return null;
  }
  const now = Date.now();
  const expiresAt =
    maxAge !== null ? now + maxAge : expires !== null ? expires.getTime() : Infinity;
  const expired = expiresAt <= now;
  const equalsIndex = trimmedPair.indexOf("=");
  if (equalsIndex === -1) {
    return {
      expired,
      expiresAt,
      hasValue: false,
      name: trimmedPair,
      value: ""
    };
  }
  const name = trimmedPair.slice(0, equalsIndex).trim();
  if (!name) {
    return null;
  }
  return {
    expired,
    expiresAt,
    hasValue: true,
    name,
    value: trimmedPair.slice(equalsIndex + 1).trim()
  };
}

function cookieURL(currentUrl: string): globalThis.URL {
  try {
    return new globalThis.URL(currentUrl);
  } catch {
    return new globalThis.URL("http://localhost/");
  }
}

/** The default path of `url` (RFC 6265 5.1.4): its path up to the last "/", or "/". */
function defaultPath(url: globalThis.URL): string {
  const path = url.pathname;
  const lastSlash = path.lastIndexOf("/");
  return lastSlash <= 0 ? "/" : path.slice(0, lastSlash);
}

/** Whether `requestPath` path-matches `cookiePath` (RFC 6265 5.1.4). */
function pathMatches(requestPath: string, cookiePath: string): boolean {
  return (
    requestPath.startsWith(cookiePath) &&
    (requestPath.length === cookiePath.length ||
      cookiePath.endsWith("/") ||
      requestPath[cookiePath.length] === "/")
  );
}

export function cookieKey(cookie: CookieEntry): string {
  return `${cookie.name}\u0000${cookie.hasValue ? "value" : "flag"}`;
}
