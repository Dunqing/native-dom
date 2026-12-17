// Locating a command's target: element tokens, page-rooted paths, Vitest's locators, and
// the wait for a target to be attached, with Playwright's timeout errors.
import type { Locator, selectorEngine as SelectorEngine } from "@vitest/browser/locators";
import { runnerConfig } from "../vitest-internals.js";
import { withPlaywrightPseudoContent } from "./pseudo-content.js";
import { realNow, sleep } from "./support.js";

// userEvent.type(element) etc. send a page-rooted CSS path ("html > body > ...")
// built by Vitest's convertElementToCssSelector. Playwright evaluates it from the
// page root; locators here are scoped to body, so resolve it on the document.
function pageRooted(value: string): Element | null | undefined {
  if (!value.startsWith("html")) return undefined;
  const doc = (globalThis as any).document;
  return value === "html > body" ? doc.body : doc.querySelector(value);
}

// Element actions given an element (userEvent.click(element), ...) name it with
// a selector this module resolves itself (namedElement) instead of one
// Playwright generates; see context.ts.
export const ELEMENT_ENGINE = "internal:nd-element";
// Each token's element, and the selector Playwright generates for it, once
// generated (context.ts generates it when the action is called).
const elementsByToken = new Map<string, { element: Element; generated?: string }>();
let nextElementToken = 0;
let selectorEngine: typeof SelectorEngine | null = null;
let NativeLocator: (new (selector: string, container?: Element) => Locator) | null = null;
let ActionLocator: (new (selector: string) => Locator) | null = null;

/**
 * Takes @vitest/browser/locators' public Locator and selectorEngine (setup.ts,
 * once the locators load). Locators built here are Playwright's: the same
 * selectors, lookups and messages as @vitest/browser-playwright's.
 */
export function installLocators(locators: {
  Locator: abstract new () => Locator;
  selectorEngine: typeof SelectorEngine;
}): void {
  const engine = locators.selectorEngine;
  // The members the abstract class leaves to a provider, as @vitest/browser-playwright implements them.
  class PlaywrightLocator extends locators.Locator {
    selector: string;
    constructor(selector: string, container?: Element) {
      super();
      this.selector = selector;
      this._container = container;
    }
    protected locator(selector: string): Locator {
      return new PlaywrightLocator(`${this.selector} >> ${selector}`, this._container);
    }
    protected elementLocator(element: Element): Locator {
      return new PlaywrightLocator(engine.generateSelectorSimple(element), element);
    }
  }
  // The locator an action resolves its target with: Playwright's pseudo-element
  // content rule for accessible names, as Chromium mode's actions (pseudo-content.ts).
  // findElement() and element() look up through elements() and query().
  class PlaywrightActionLocator extends PlaywrightLocator {
    override elements(): ReturnType<Locator["elements"]> {
      return withPlaywrightPseudoContent(() => super.elements());
    }
    override query(): ReturnType<Locator["query"]> {
      return withPlaywrightPseudoContent(() => super.query());
    }
  }
  selectorEngine = engine;
  NativeLocator = PlaywrightLocator;
  ActionLocator = PlaywrightActionLocator;
}

/** A Playwright locator for `selector`, scoped to `container` in messages. */
export function createLocator(selector: string, container?: Element): Locator {
  if (!NativeLocator)
    throw new Error("[native-dom] locators are used before setup.ts installed them");
  return new NativeLocator(selector, container);
}

// The locator an action resolves `selector` with (PlaywrightActionLocator).
function actionLocator(selector: string): Locator {
  if (!ActionLocator)
    throw new Error("[native-dom] locators are used before setup.ts installed them");
  return new ActionLocator(selector);
}

export function locatorsInstalled(): boolean {
  return NativeLocator !== null;
}

/**
 * The selector for `element` until `release()`, and `generated()`, the selector
 * Playwright would generate for it now (generated once, then kept).
 */
export function elementSelector(element: Element): {
  selector: string;
  generated: () => string;
  release: () => void;
} {
  const token = String(++nextElementToken);
  const entry: { element: Element; generated?: string } = { element };
  elementsByToken.set(token, entry);
  return {
    selector: `${ELEMENT_ENGINE}=${token}`,
    generated: () => (entry.generated ??= generatedSelector(element)),
    release: () => elementsByToken.delete(token)
  };
}

/** The selector Playwright would generate for `element`, for messages. */
export function generatedSelector(element: Element): string {
  return selectorEngine!.generateSelectorSimple(element);
}

// The element an element-engine selector names, or undefined for other selectors.
function namedElement(value: string): { element: Element; generated?: string } | undefined {
  if (!value.startsWith(ELEMENT_ENGINE + "=")) return undefined;
  return elementsByToken.get(value.slice(ELEMENT_ENGINE.length + 1));
}

// The selector a Playwright action on a named element waits for once the
// element is detached: the one generated when the action was called, while
// the element was still attached, as @vitest/browser-playwright sends it.
const detachedSelector = (named: { element: Element; generated?: string }) =>
  named.generated ?? generatedSelector(named.element);

export type SelectorArg = string | { selector: string };
export const selectorOf = (selector: SelectorArg) =>
  typeof selector === "string" ? selector : selector.selector;

/** The element a command's selector argument (`{ selector, locator }`, or a selector string) names now. */
export function resolveSelector(selector: SelectorArg): Element {
  const value = selectorOf(selector);
  const named = namedElement(value);
  // Detached: look it up by the selector Playwright would have used, which fails with its message.
  if (named) {
    return named.element.isConnected
      ? named.element
      : actionLocator(detachedSelector(named)).element();
  }
  const rooted = pageRooted(value);
  if (rooted) return rooted;
  return actionLocator(value).element();
}

export interface ActionOptions {
  force?: boolean;
  timeout?: number;
  position?: { x: number; y: number };
}

// The action timeout: the one the client passes (a locator option, or derived
// from the test's deadline when no actionTimeout is configured), else the
// provider's actionTimeout. 0 waits without limit, as in Playwright.
export function actionTimeout(options?: ActionOptions): number {
  const configured = runnerConfig()?.browser?.providerOptions?.actionTimeout;
  const timeout = options?.timeout ?? configured ?? 30_000;
  return timeout > 0 ? timeout : Infinity;
}

export class ActionTimeoutError extends Error {
  constructor(
    action: string,
    timeout: number,
    readonly reason: string
  ) {
    super(`[native-dom] locator.${action}: Timeout ${timeout}ms exceeded: ${reason}`);
    this.name = "TimeoutError";
  }
}

// What Playwright throws when an action's target is still missing at its
// timeout: "locator.click: Timeout 300ms exceeded." and a call log with the
// locator. In Chromium mode the locator starts with the test iframe's
// (locator('[data-vitest="true"]').contentFrame()); there is no iframe here.
export class LocatorTimeoutError extends Error {
  constructor(action: string, timeout: number, selector: string) {
    const locator = createLocator(selector).asLocator();
    super(
      `locator.${action}: Timeout ${timeout}ms exceeded.\nCall log:\n` +
        `\u001b[2m  - waiting for ${locator}\u001b[22m\n`
    );
    this.name = "TimeoutError";
  }
}

/** The action a wait is for, and the timeout to report when it runs out. */
interface WaitFor {
  action: string;
  timeout: number;
}

// Playwright actions wait (up to the action timeout) for the target to be
// attached; findElement() is the locator's own polling lookup. With `waitFor`,
// a target still missing at the timeout fails as in Playwright (a TimeoutError
// naming the action), not with the locator's element error.
export async function waitForSelector(
  selector: SelectorArg,
  timeout = actionTimeout(),
  waitFor?: WaitFor
): Promise<Element> {
  let value = selectorOf(selector);
  const named = namedElement(value);
  if (named) {
    if (named.element.isConnected) return named.element;
    value = detachedSelector(named);
  } else if (pageRooted(value) !== undefined) {
    const deadline = realNow() + timeout;
    for (;;) {
      const el = pageRooted(value);
      if (el) return el;
      if (realNow() > deadline) {
        if (waitFor) throw new LocatorTimeoutError(waitFor.action, waitFor.timeout, value);
        throw new Error(`[native-dom] no element matches ${value}`);
      }
      await sleep(20);
    }
  }
  const wait = Number.isFinite(timeout) ? timeout : 0;
  try {
    return await actionLocator(value).findElement({ timeout: wait, strict: true });
  } catch (error) {
    if (waitFor && (error as Error)?.name === "VitestBrowserElementError") {
      throw new LocatorTimeoutError(waitFor.action, waitFor.timeout, value);
    }
    throw error;
  }
}
