// @vitest/browser's and @vitest/browser-playwright's client files, which their
// package exports leave out; the plugin in index.ts resolves them.
declare module "@vitest/browser/dist/context.js" {
  export const cdp: any;
  export const createUserEvent: (...args: any[]) => any;
  export const locators: any;
  export const page: any;
  export const utils: any;
}
declare module "@vitest/browser/dist/expect-element.js" {}
declare module "@vitest/browser-playwright/dist/locators.js" {}
declare module "@vitest/browser/dist/locators.js" {
  export * from "@vitest/browser/locators";
}
