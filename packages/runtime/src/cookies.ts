export interface CookieEntry {
  readonly hasValue: boolean;
  readonly name: string;
  readonly value: string;
  readonly expired: boolean;
}

export function parseDocumentCookie(cookieText: string, currentUrl: string): CookieEntry | null {
  const [pair, ...attributes] = cookieText.split(";");
  const trimmedPair = pair?.trim() ?? "";
  if (!trimmedPair) {
    return null;
  }
  let current: globalThis.URL;
  try {
    current = new globalThis.URL(currentUrl);
  } catch {
    current = new globalThis.URL("http://localhost/");
  }
  let expires: Date | null = null;
  for (const attribute of attributes) {
    const [rawName, ...rawValue] = attribute.split("=");
    const name = rawName.trim().toLowerCase();
    const value = rawValue.join("=").trim();
    if (name === "domain") {
      const domain = value.replace(/^\./, "").toLowerCase();
      const hostname = current.hostname.toLowerCase();
      if (!domain || (hostname !== domain && !hostname.endsWith(`.${domain}`))) {
        return null;
      }
    } else if (name === "path") {
      const path = value.startsWith("/") ? value : `/${value}`;
      if (!current.pathname.startsWith(path)) {
        return null;
      }
    } else if (name === "expires") {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) {
        expires = date;
      }
    }
  }
  const equalsIndex = trimmedPair.indexOf("=");
  if (equalsIndex === -1) {
    return {
      expired: expires !== null && expires <= new Date(),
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
    expired: expires !== null && expires <= new Date(),
    hasValue: true,
    name,
    value: trimmedPair.slice(equalsIndex + 1).trim()
  };
}

export function cookieKey(cookie: CookieEntry): string {
  return `${cookie.name}\u0000${cookie.hasValue ? "value" : "flag"}`;
}
