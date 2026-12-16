// Values and behavior that differ by browser, for the Chromium profile
// (docs/design/browser-profiles.md). firefox.ts holds the Firefox profile's.
import { hostOS, isNavigator, userAgentOS, type NavigatorProfile } from "./navigator.js";

// Chromium: the reduced user agent and navigator.platform Chrome reports on the host's
// OS (Chrome 158, the version Playwright's Chromium was at when this was set). The OS
// part is frozen as in Chrome's reduced user agent ("Intel Mac OS X 10_15_7" on every
// Mac), and there is no engine-specific token, so user-agent checks for jsdom or
// happy-dom don't match and sniffers see Chrome.
const chromiumMajorVersion = 158;

const chromiumUserAgentOS = {
  darwin: "Macintosh; Intel Mac OS X 10_15_7",
  linux: "X11; Linux x86_64",
  win32: "Windows NT 10.0; Win64; x64"
};

const chromiumPlatforms = { darwin: "MacIntel", linux: "Linux x86_64", win32: "Win32" };

// Chromium's navigator: appVersion is the user agent without "Mozilla/", platform the
// OS the user agent names (or the host's), vendor "Google Inc." and productSub
// "20030107". Chromium-only members (userAgentData and the rest) aren't implemented.
export const chromiumNavigator: NavigatorProfile = {
  userAgent: `Mozilla/5.0 (${chromiumUserAgentOS[hostOS()]}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromiumMajorVersion}.0.0.0 Safari/537.36`,
  appVersion: (userAgent) =>
    userAgent.startsWith("Mozilla/") ? userAgent.slice("Mozilla/".length) : userAgent,
  platform: (userAgent) => chromiumPlatforms[userAgentOS(userAgent)],
  productSub: "20030107",
  vendor: "Google Inc.",
  members: {
    vibrate: {
      configurable: true,
      enumerable: true,
      writable: true,
      value: vibrate
    }
  }
};

/**
 * navigator.vibrate, which Chromium has and Firefox dropped (MDN lists its removal in
 * Firefox 129; not probed here). Nothing vibrates: it converts the pattern as WebIDL's
 * `(unsigned long or sequence<unsigned long>)` and returns true, as Chromium 158 does in
 * Playwright's headless shell for every pattern, also an empty one, one longer than 100
 * entries and one with entries over 10 s.
 */
function vibrate(this: unknown, pattern: unknown): boolean {
  if (!isNavigator(this)) {
    throw new TypeError("Illegal invocation");
  }
  if (arguments.length === 0) {
    throw vibrateError("1 argument required, but only 0 present.");
  }
  if ((typeof pattern === "object" && pattern !== null) || typeof pattern === "function") {
    const iterator = (pattern as { [Symbol.iterator]?: unknown })[Symbol.iterator];
    if (iterator !== undefined && iterator !== null) {
      if (typeof iterator !== "function") {
        throw vibrateError("@@iterator must be a function");
      }
      for (const entry of pattern as Iterable<unknown>) {
        toVibrationTime(entry);
      }
      return true;
    }
  }
  toVibrationTime(pattern);
  return true;
}

function toVibrationTime(value: unknown): number {
  if (typeof value === "symbol") {
    throw vibrateError("Cannot convert a Symbol value to a number");
  }
  if (typeof value === "bigint") {
    throw vibrateError("Cannot convert a BigInt value to a number");
  }
  return Number(value);
}

function vibrateError(message: string): TypeError {
  return new TypeError(`Failed to execute 'vibrate' on 'Navigator': ${message}`);
}
