// The browser profile a process emulates (docs/design/browser-profiles.md). Fixed per
// process: the first window sets it, here and in the binding (whose Stylo prefs and shared
// sheet contents are process-wide), and a window asking for another profile throws.
import { createRequire } from "node:module";
import { chromiumNavigator } from "./chromium.js";
import { firefoxNavigator } from "./firefox.js";
import type { NavigatorProfile } from "./navigator.js";

export type BrowserName = "chromium" | "firefox";

/** Each profile's navigator values, which a window installs with installNavigatorProfile. */
export const navigatorProfiles: Readonly<Record<BrowserName, NavigatorProfile>> = {
  chromium: chromiumNavigator,
  firefox: firefoxNavigator
};

let processBrowser: BrowserName | undefined;

/** Fixes the process's profile, or throws when another one is already fixed. */
export function fixProcessBrowser(browser: BrowserName): void {
  if (processBrowser === browser) {
    return;
  }
  if (processBrowser !== undefined) {
    throw new Error(
      `@native-dom/runtime: this process already emulates ${JSON.stringify(processBrowser)}, ` +
        `so a window can't use ${JSON.stringify(browser)}: the browser profile is fixed per ` +
        "process. Run the other browser in a Vitest project or Jest run of its own."
    );
  }
  // The binding keeps its own record, so two copies of the runtime in one process (and
  // the threads of a worker pool, which share the binding) agree too.
  const nativeCore = createRequire(import.meta.url)("@native-dom/native-core") as {
    setBrowserProfile(browser: string): void;
  };
  nativeCore.setBrowserProfile(browser);
  processBrowser = browser;
}
