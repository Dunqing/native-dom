// Values and behavior that differ by browser, for the Chromium profile
// (docs/design/browser-profiles.md). A Firefox profile adds firefox.ts beside it.

// Chromium: the reduced user agent and navigator.platform Chrome reports on the host's
// OS (Chrome 158, the version Playwright's Chromium was at when this was set). The OS
// part is frozen as in Chrome's reduced user agent ("Intel Mac OS X 10_15_7" on every
// Mac), and there is no engine-specific token, so user-agent checks for jsdom or
// happy-dom don't match and sniffers see Chrome.
const chromiumMajorVersion = 158;

function hostOS(): string | undefined {
  return (globalThis as { process?: { platform?: string } }).process?.platform;
}

function chromiumUserAgentOS(os = hostOS()): string {
  switch (os) {
    case "darwin":
      return "Macintosh; Intel Mac OS X 10_15_7";
    case "win32":
      return "Windows NT 10.0; Win64; x64";
    default:
      return "X11; Linux x86_64";
  }
}

export const defaultUserAgent = `Mozilla/5.0 (${chromiumUserAgentOS()}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromiumMajorVersion}.0.0.0 Safari/537.36`;

// Chromium's navigator.platform for the OS the user agent names, or for the host OS
// when it names none of Chrome's desktop ones.
export function navigatorPlatform(userAgent: string): string {
  if (userAgent.includes("Windows")) {
    return "Win32";
  }
  if (userAgent.includes("Macintosh")) {
    return "MacIntel";
  }
  if (userAgent.includes("Linux")) {
    return "Linux x86_64";
  }
  return navigatorPlatform(chromiumUserAgentOS());
}

// Chromium's navigator.productSub and navigator.vendor (Firefox: "20100101" and "").
export const navigatorProductSub = "20030107";
export const navigatorVendor = "Google Inc.";
