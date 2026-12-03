// Values and behavior that differ by browser, for the Chromium profile
// (docs/design/browser-profiles.md). firefox.ts holds the Firefox profile's.
import { hostOS, userAgentOS, type NavigatorProfile } from "./navigator.js";

// Chromium: the reduced user agent and navigator.platform Chrome reports on the host's
// OS (Chrome 158, the version Playwright's Chromium was at when this was set). The OS
// part is frozen as in Chrome's reduced user agent ("Intel Mac OS X 10_15_7" on every
// Mac), and there is no engine-specific token, so user-agent checks for jsdom or
// happy-dom don't match and sniffers see Chrome.
const chromiumMajorVersion = 158;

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

const chromiumPlatforms = { darwin: "MacIntel", linux: "Linux x86_64", win32: "Win32" };

// Chromium's navigator: appVersion is the user agent without "Mozilla/", platform the
// OS the user agent names (or the host's), vendor "Google Inc." and productSub
// "20030107". Chromium-only members (userAgentData and the rest) aren't implemented.
export const chromiumNavigator: NavigatorProfile = {
  userAgent: `Mozilla/5.0 (${chromiumUserAgentOS()}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromiumMajorVersion}.0.0.0 Safari/537.36`,
  appVersion: (userAgent) =>
    userAgent.startsWith("Mozilla/") ? userAgent.slice("Mozilla/".length) : userAgent,
  platform: (userAgent) => chromiumPlatforms[userAgentOS(userAgent)],
  productSub: "20030107",
  vendor: "Google Inc.",
  members: {}
};
