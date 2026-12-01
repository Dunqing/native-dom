// Stands in for `@vitest/browser/locators` (see the plugin in index.ts).
// Everything is Vitest's own except getIframeScale: Vitest scales a locator
// action's `position` by the transform of the tester iframe
// (window.frameElement), which doesn't exist here. The page is not scaled.
export * from "@vitest/browser/dist/locators.js";

export function getIframeScale(): number {
  return 1;
}
