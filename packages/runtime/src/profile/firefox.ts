// Values and behavior that differ by browser, for the Firefox profile
// (docs/design/browser-profiles.md); chromium.ts holds the Chromium profile's.
import { hostOS, userAgentOS, type NavigatorProfile } from "./navigator.js";

// Firefox: the user agent and navigator members Playwright's pinned Firefox (157.0) reports.
// Firefox freezes the OS part ("Windows NT 10.0" and "Intel Mac OS X 10.15" whatever the
// version) and the build id ("20181001000000"). The Linux values were probed in Playwright's
// Firefox 157 on Linux; the Windows and macOS ones are Gecko's frozen strings for those OSes.
const firefoxVersion = "157.0";

const firefoxOS = {
  darwin: { appVersion: "5.0 (Macintosh)", oscpu: "Intel Mac OS X 10.15", platform: "MacIntel" },
  linux: { appVersion: "5.0 (X11)", oscpu: "Linux x86_64", platform: "Linux x86_64" },
  win32: { appVersion: "5.0 (Windows)", oscpu: "Windows NT 10.0; Win64; x64", platform: "Win32" }
};

function firefoxUserAgentOS(os = hostOS()): string {
  switch (os) {
    case "darwin":
      return "Macintosh; Intel Mac OS X 10.15";
    case "win32":
      return "Windows NT 10.0; Win64; x64";
    default:
      return "X11; Linux x86_64";
  }
}

// navigator.userAgent of a Navigator, read through the prototype as Firefox's getters do.
function userAgentOf(navigator: object): string {
  return String((navigator as { userAgent: unknown }).userAgent);
}

// Firefox's navigator: no userAgentData, vendor "", productSub "20100101", and the
// Firefox-only oscpu, buildID, globalPrivacyControl and taintEnabled().
export const firefoxNavigator: NavigatorProfile = {
  userAgent: `Mozilla/5.0 (${firefoxUserAgentOS()}; rv:${firefoxVersion}) Gecko/20100101 Firefox/${firefoxVersion}`,
  appVersion: (userAgent) => firefoxOS[userAgentOS(userAgent)].appVersion,
  platform: (userAgent) => firefoxOS[userAgentOS(userAgent)].platform,
  productSub: "20100101",
  vendor: "",
  members: {
    buildID: {
      configurable: true,
      enumerable: true,
      get(): string {
        return "20181001000000";
      }
    },
    globalPrivacyControl: {
      configurable: true,
      enumerable: true,
      get(): boolean {
        return false;
      }
    },
    oscpu: {
      configurable: true,
      enumerable: true,
      get(this: object): string {
        return firefoxOS[userAgentOS(userAgentOf(this))].oscpu;
      }
    },
    taintEnabled: {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function taintEnabled(): boolean {
        return false;
      }
    }
  }
};
