// What `vitest/browser` and `@vitest/browser/context` resolve to. Re-exports
// Vitest's own browser client objects (page, userEvent, locators, utils),
// built on the fake runner state, with viewport and screenshot replaced by
// native-dom versions.
import "./runner-state.js";
import {
  cdp,
  createUserEvent,
  locators,
  page,
  utils as browserUtils
} from "@vitest/browser/dist/context.js";
import * as internalBrowser from "vitest/internal/browser";
import {
  dispatchCommand,
  elementEngineInstalled,
  elementSelector,
  generatedSelector,
  nativeWindowApi,
  NeedsBrowserError
} from "./commands.js";

// Vitest's locator internals (_createLocator, _asLocator), untyped.
const __INTERNAL = (internalBrowser as any).__INTERNAL;

const runner = (globalThis as any).__vitest_browser_runner__;

export const commands: Record<string, (...args: any[]) => Promise<unknown>> = new Proxy(
  {},
  {
    get(_target, name) {
      if (typeof name !== "string") return undefined;
      return (...args: unknown[]) => Promise.resolve().then(() => dispatchCommand(name, args));
    }
  }
);

export const server = {
  platform: process.platform,
  version: process.version,
  provider: "playwright",
  browser: "chromium",
  commands,
  config: runner.config
};

// Updates innerWidth/innerHeight and the viewport media queries read, and
// dispatches resize, which re-evaluates every MediaQueryList.
page.viewport = async (width: number, height: number) => {
  nativeWindowApi()?.setWindowSize({ width, height });
};

page.screenshot = async () => {
  throw new NeedsBrowserError("page.screenshot()");
};

// A failed locator lookup builds its error with the whole container serialized
// (prettyDOM, and the ARIA tree). Locator polls (expect.element, findElement)
// fail and retry every few milliseconds and show only their last error, which
// costs little inside Chromium but runs through the DOM wrappers here: about a
// fifth of bits-ui's date-range-picker file. Build the message when it is first
// read instead. It then shows the DOM at that point, which for a failed test is
// when Vitest reports it, before the next test's cleanup.
function getElementError(selector: unknown, container: unknown): Error {
  const error = new Error("Cannot find element");
  error.name = "VitestBrowserElementError";
  let message: string | undefined;
  Object.defineProperty(error, "message", {
    configurable: true,
    enumerable: false,
    get: () => (message ??= browserUtils.getElementError(selector, container).message),
    set: (value: string) => {
      message = value;
    }
  });
  return error;
}

export const utils: typeof browserUtils = Object.create(browserUtils, {
  getElementError: { value: getElementError, enumerable: true }
});

// userEvent.click(element) and the other element actions make a locator with
// page.elementLocator(element), which runs Playwright's generateSelectorSimple:
// it tries text, role and attribute candidates against the whole page, with
// visibility checks, for a selector that matches only that element. The
// provider then resolves the selector back to the same element. In Chromium
// that is cheap; here it was 3.6 s of Vuetify's timed files. These actions get
// a locator whose selector names the element through this package's selector
// engine instead (commands.ts). It matches the element only while it is in the
// document; a detached one is looked up by the generated selector, as before.
// Messages show the generated selector.
function actOnElement(element: Element, act: (locator: any) => unknown): Promise<unknown> {
  const { selector, release } = elementSelector(element);
  const internal = __INTERNAL;
  const PlaywrightLocator = internal._createLocator("css=body").constructor;
  const locator = new PlaywrightLocator(selector, element);
  locator.asLocator = () => internal._asLocator("javascript", generatedSelector(element));
  let result: unknown;
  try {
    result = act(locator);
  } catch (error) {
    release();
    throw error;
  }
  return Promise.resolve(result).finally(release);
}

const elementActions = [
  "click",
  "dblClick",
  "tripleClick",
  "hover",
  "unhover",
  "clear",
  "fill",
  "selectOptions",
  "upload",
  "wheel"
];

function withElementActions<T extends Record<string, any>>(userEvent: T): T {
  for (const name of elementActions) {
    const action = userEvent[name];
    if (typeof action !== "function") continue;
    (userEvent as any)[name] = function (this: unknown, target: unknown, ...args: unknown[]) {
      const ElementCtor = (globalThis as any).Element;
      if (!elementEngineInstalled() || !ElementCtor || !(target instanceof ElementCtor)) {
        return action.call(this, target, ...args);
      }
      return actOnElement(target as Element, (locator) => locator[name](...args));
    };
  }
  const setup = userEvent.setup;
  (userEvent as any).setup = (...args: unknown[]) =>
    withElementActions(setup.apply(userEvent, args));
  return userEvent;
}

export const userEvent: ReturnType<typeof createUserEvent> = withElementActions(
  createUserEvent(undefined)
);
export { cdp, locators, page };
