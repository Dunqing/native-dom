// The Firefox profile's navigator, in a process of its own: the profile is fixed per
// process, and Window refuses "firefox" until the whole profile exists (browser-profiles.md).
import { expect, it } from "vite-plus/test";
import { installNavigatorProfile, Navigator } from "../platform/platform.js";
import { fixProcessBrowser, navigatorProfiles } from "./browser.js";

fixProcessBrowser("firefox");
installNavigatorProfile(navigatorProfiles.firefox);

// Playwright's Firefox 157 on each OS (Linux probed; Windows and macOS are Gecko's frozen
// strings), for the host OS as the Chromium profile picks it.
const [userAgentOS, appVersion, platform, oscpu] =
  process.platform === "darwin"
    ? ["Macintosh; Intel Mac OS X 10.15", "5.0 (Macintosh)", "MacIntel", "Intel Mac OS X 10.15"]
    : process.platform === "win32"
      ? ["Windows NT 10.0; Win64; x64", "5.0 (Windows)", "Win32", "Windows NT 10.0; Win64; x64"]
      : ["X11; Linux x86_64", "5.0 (X11)", "Linux x86_64", "Linux x86_64"];

it("reports Firefox's navigator values", () => {
  const navigator = new Navigator() as Navigator & Record<string, unknown>;
  expect({
    appCodeName: navigator.appCodeName,
    appName: navigator.appName,
    appVersion: navigator.appVersion,
    buildID: navigator.buildID,
    globalPrivacyControl: navigator.globalPrivacyControl,
    oscpu: navigator.oscpu,
    platform: navigator.platform,
    product: navigator.product,
    productSub: navigator.productSub,
    taintEnabled: (navigator.taintEnabled as () => boolean)(),
    userAgent: navigator.userAgent,
    vendor: navigator.vendor,
    vendorSub: navigator.vendorSub
  }).toEqual({
    appCodeName: "Mozilla",
    appName: "Netscape",
    appVersion,
    buildID: "20181001000000",
    globalPrivacyControl: false,
    oscpu,
    platform,
    product: "Gecko",
    productSub: "20100101",
    taintEnabled: false,
    userAgent: `Mozilla/5.0 (${userAgentOS}; rv:157.0) Gecko/20100101 Firefox/157.0`,
    vendor: "",
    vendorSub: ""
  });
  expect("userAgentData" in navigator).toBe(false);
  expect("vibrate" in navigator).toBe(false);
  for (const name of ["buildID", "globalPrivacyControl", "oscpu", "taintEnabled"]) {
    expect(Object.getOwnPropertyDescriptor(Navigator.prototype, name)).toMatchObject({
      configurable: true,
      enumerable: true
    });
  }
});

it("derives the OS members from a custom user agent", () => {
  const windows = new Navigator({
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:157.0) Gecko/20100101 Firefox/157.0"
  }) as Navigator & Record<string, unknown>;
  expect([windows.appVersion, windows.platform, windows.oscpu]).toEqual([
    "5.0 (Windows)",
    "Win32",
    "Windows NT 10.0; Win64; x64"
  ]);
  const mac = new Navigator({
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:157.0) Gecko/20100101 Firefox/157.0"
  }) as Navigator & Record<string, unknown>;
  expect([mac.appVersion, mac.platform, mac.oscpu]).toEqual([
    "5.0 (Macintosh)",
    "MacIntel",
    "Intel Mac OS X 10.15"
  ]);
});
