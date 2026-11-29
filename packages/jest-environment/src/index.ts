import { TestEnvironment } from "jest-environment-node";
import { createWindowGlobals } from "@native-dom/register";

type EnvironmentConfig = ConstructorParameters<typeof TestEnvironment>[0];
type EnvironmentContext = ConstructorParameters<typeof TestEnvironment>[1];

// Jest's globals cleanup (jest-util's protectProperties) skips values carrying this
// registered symbol. The installed constructors are shared by every test file in the
// worker, and the window and document must stay usable after teardown.
const jestProtectSymbol = Symbol.for("$$jest-protect-from-deletion");

// Names that refer to the window itself, which is the Jest global.
const windowSelfNames = ["window", "self", "top", "parent", "frames"];

// Node's deprecated aliases for the global, which Jest leaves out.
const skippedNames = new Set(["GLOBAL", "root", ...windowSelfNames]);

/**
 * A Jest environment whose global is the window, as with jest-environment-jsdom:
 * `window === globalThis`, so `jest.useFakeTimers()` reaches `window.setTimeout` and
 * `jest.spyOn(window, …)` reaches the globals. Teardown closes the window, which stops
 * its timers, but leaves the globals defined, so tasks a test queued (React's scheduler
 * uses `setImmediate`) still find `window` and `document` when they run.
 */
export default class NativeDomEnvironment extends TestEnvironment {
  readonly #layout: boolean;
  readonly #projectConfig: EnvironmentConfig["projectConfig"];
  #window: { close(): void } | null = null;

  /** `testEnvironmentOptions: { nativeDom: { layout: true } }` turns native layout on. */
  constructor(config: EnvironmentConfig, context: EnvironmentContext) {
    super(config, context);
    const options = config.projectConfig.testEnvironmentOptions as {
      nativeDom?: { layout?: unknown };
    };
    this.#layout = options?.nativeDom?.layout === true;
    this.#projectConfig = config.projectConfig;
  }

  async setup(): Promise<void> {
    await super.setup();
    const { window, globals } = createWindowGlobals(
      { layout: this.#layout },
      {
        subject: "@native-dom/jest-environment: testEnvironmentOptions.nativeDom.layout",
        option: "nativeDom.layout"
      }
    );
    this.#window = window;
    installWindow(this.global as unknown as Record<string, unknown>, window, globals);
    // The modern fake timers pick the timers they fake from the global when they are
    // created, which jest-environment-node does before the window is installed, so
    // `jest.useFakeTimers()` would leave requestAnimationFrame and requestIdleCallback
    // real. Create them again, as jest-environment-jsdom does once its window exists.
    const modern = this.fakeTimersModern;
    if (modern) {
      modern.dispose();
      const ModernFakeTimers = modern.constructor as new (options: {
        config: EnvironmentConfig["projectConfig"];
        global: typeof globalThis;
      }) => typeof modern;
      this.fakeTimersModern = new ModernFakeTimers({
        config: this.#projectConfig,
        global: this.global as unknown as typeof globalThis
      });
    }
  }

  async teardown(): Promise<void> {
    this.#window?.close();
    this.#window = null;
    await super.teardown();
  }
}

function installWindow(
  global: Record<string, unknown>,
  window: object,
  globals: ReadonlyMap<string, unknown>
): void {
  const target = window as Record<string, unknown>;
  const installed = new Set<string>();

  for (const [name, value] of globals) {
    if (skippedNames.has(name)) {
      continue;
    }
    installed.add(name);
    // Window state such as innerWidth stays live: assigning it reaches the window,
    // whose matchMedia reads it.
    if (value === null || (typeof value !== "object" && typeof value !== "function")) {
      forward(global, target, name);
    } else {
      defineValue(global, name, value);
    }
  }

  // The rest of the window's members (addEventListener, scrollTo, the event handler
  // attributes, …), leaving Node's own globals, such as fetch and URL, in place.
  for (let proto: object | null = window; proto && proto !== Object.prototype;) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (
        installed.has(name) ||
        skippedNames.has(name) ||
        name === "constructor" ||
        name.startsWith("_") ||
        name in global
      ) {
        continue;
      }
      installed.add(name);
      const descriptor = Object.getOwnPropertyDescriptor(proto, name)!;
      const value = descriptor.value;
      if (typeof value === "function") {
        // Methods are data properties, so spies can replace them.
        defineValue(global, name, isClassLike(name) ? value : value.bind(window));
      } else {
        forward(global, target, name);
      }
    }
    proto = Object.getPrototypeOf(proto) as object | null;
  }

  for (const name of windowSelfNames) {
    Object.defineProperty(global, name, {
      configurable: true,
      enumerable: true,
      get: () => global
    });
  }

  // Elements by id or name, looked up live through the global's prototype chain. The
  // context is discarded after teardown, so nothing restores it.
  (
    window as { _installNamedPropertiesObject(global: object): () => void }
  )._installNamedPropertiesObject(global);

  const document = target.document as object;
  Object.defineProperty(document, "defaultView", {
    configurable: true,
    enumerable: true,
    get: () => global
  });
}

function isClassLike(name: string): boolean {
  return name[0] === name[0].toUpperCase();
}

function defineValue(global: Record<string, unknown>, name: string, value: unknown): void {
  protect(value);
  Object.defineProperty(global, name, {
    configurable: true,
    enumerable: true,
    writable: true,
    value
  });
}

function forward(
  global: Record<string, unknown>,
  window: Record<string, unknown>,
  name: string
): void {
  Object.defineProperty(global, name, {
    configurable: true,
    enumerable: true,
    get: () => window[name],
    set: (value: unknown) => {
      // A read-only member is replaced on the global, as a browser replaces
      // [Replaceable] attributes such as scrollX.
      if (!Reflect.set(window, name, value)) {
        defineValue(global, name, value);
      }
    }
  });
}

function protect(value: unknown): void {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) {
    return;
  }
  if (jestProtectSymbol in value) {
    return;
  }
  try {
    Object.defineProperty(value, jestProtectSymbol, {
      configurable: true,
      enumerable: false,
      writable: true,
      value: []
    });
  } catch {
    // A frozen or non-extensible value has no properties Jest could remove.
  }
}
