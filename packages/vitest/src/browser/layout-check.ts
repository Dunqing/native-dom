/**
 * The plugin's check in Vitest's main process. `NATIVE_DOM_LAYOUT=0` turns layout off for every
 * window, over the `layout` option the plugin sets, and browser mode needs layout, so it is
 * refused.
 */
export function checkBrowserLayout(): void {
  if (process.env.NATIVE_DOM_LAYOUT === "0") {
    throw new Error(
      "@native-dom/vitest/browser: NATIVE_DOM_LAYOUT=0 turns layout off for every window, and " +
        "browser mode needs it. Unset NATIVE_DOM_LAYOUT for browser-mode runs."
    );
  }
}
