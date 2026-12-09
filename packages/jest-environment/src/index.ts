import http from "node:http";
import https from "node:https";
import { setFlagsFromString } from "node:v8";
import { TestEnvironment } from "jest-environment-node";
import {
  allowTestAssignments,
  checkBooleanOption,
  checkBrowserOption,
  checkOptionNames
} from "@native-dom/runtime/internal";
import { createWindowGlobals, type RegisterOptions } from "@native-dom/runtime/register";

type EnvironmentConfig = ConstructorParameters<typeof TestEnvironment>[0];
type EnvironmentContext = ConstructorParameters<typeof TestEnvironment>[1];

// Jest's globals cleanup (jest-util's protectProperties) skips values carrying this
// registered symbol. The installed constructors are shared by every test file in the
// worker, and the window and document must stay usable after teardown.
const jestProtectSymbol = Symbol.for("$$jest-protect-from-deletion");

// Names that refer to the window itself, which is the Jest global. window and top are
// [LegacyUnforgeable]; self, parent and frames are [Replaceable].
const windowSelfNames = ["self", "parent", "frames"];

// The window's [LegacyUnforgeable] members, own non-configurable accessors on the global
// as in Chromium (and jsdom). See docs/design/defaults.md, "Unforgeable location".
const unforgeableNames = ["window", "document", "location", "top"];

// Node's deprecated aliases for the global, which Jest leaves out.
const skippedNames = new Set(["GLOBAL", "root", ...windowSelfNames, ...unforgeableNames]);

let mapRetentionStopped = false;

/**
 * Turns off V8's map retention (`--retain-maps-for-n-gc=0`) for the process that loads the
 * environment (each worker, or Jest's own process in band), once, unless Node's command
 * line chose a value (`node --retain-maps-for-n-gc=2 node_modules/jest/bin/jest.js`; Jest's
 * workers inherit it, and Node refuses the flag in `NODE_OPTIONS`). V8 keeps a map that
 * optimized code embeds alive while the map's constructor lives, and doesn't age it out
 * while its prototype lives. The runtime and Jest's modules outlive every test file, so
 * such a map that holds a finished file's functions keeps the file's whole context alive.
 * The runtime avoids the pattern that made this common (no `super` reads on the patched
 * interface prototypes); this is the backstop for the rest. See docs/design/defaults.md,
 * "Jest map retention".
 */
function stopMapRetention(): void {
  if (mapRetentionStopped) {
    return;
  }
  mapRetentionStopped = true;
  const chosen = process.execArgv.some((argument) =>
    /retain[-_]maps[-_]for[-_]n[-_]gc/.test(argument)
  );
  if (!chosen) {
    setFlagsFromString("--retain-maps-for-n-gc=0");
  }
}

/**
 * A Jest environment whose global is the window, as with jest-environment-jsdom:
 * `window === globalThis`, so `jest.useFakeTimers()` reaches `window.setTimeout` and
 * `jest.spyOn(window, …)` reaches the globals. Teardown closes the window, which stops
 * its timers, but leaves the globals defined, so tasks a test queued (React's scheduler
 * uses `setImmediate`) still find `window` and `document` when they run.
 */
export default class NativeDomEnvironment extends TestEnvironment {
  readonly #options: RegisterOptions;
  readonly #projectConfig: EnvironmentConfig["projectConfig"];
  #window: { close(): void } | null = null;
  #restoreInterfaces: (() => void) | null = null;
  #restoreDOMException: (() => void) | null = null;

  /**
   * Packages resolve with the `browser` export condition, as under jest-environment-jsdom,
   * so a suite moving from jsdom loads the same builds. `testEnvironmentOptions:
   * { customExportConditions }` replaces it.
   */
  customExportConditions = ["browser"];

  /**
   * `testEnvironmentOptions: { nativeDom: { layout: true } }` turns native layout on,
   * `nativeDom: { url, html }` set the test document's URL and markup, and
   * `nativeDom: { browser }` the browser to emulate (`"chromium"`, the default).
   */
  constructor(config: EnvironmentConfig, context: EnvironmentContext) {
    super(config, context);
    const options = config.projectConfig.testEnvironmentOptions as {
      nativeDom?: {
        browser?: unknown;
        layout?: unknown;
        timers?: unknown;
        url?: unknown;
        html?: unknown;
      };
    };
    const nativeDom = options?.nativeDom;
    checkOptionNames(
      nativeDom,
      "testEnvironmentOptions.nativeDom",
      ["browser", "layout", "url", "html"],
      ["timers"]
    );
    checkBooleanOption(nativeDom?.layout, "testEnvironmentOptions.nativeDom.layout");
    const browser = checkBrowserOption(
      nativeDom?.browser,
      "testEnvironmentOptions.nativeDom.browser"
    );
    if (nativeDom?.timers !== undefined && nativeDom.timers !== "node") {
      throw new Error(
        "@native-dom/jest-environment: testEnvironmentOptions.nativeDom.timers " +
          `${JSON.stringify(nativeDom.timers)} was removed; timers return Node's Timeout ` +
          "objects. Remove the option."
      );
    }
    this.#options = {
      browser,
      layout: nativeDom?.layout === true,
      url: nativeDom?.url === undefined ? undefined : String(nativeDom.url),
      html: nativeDom?.html === undefined ? undefined : String(nativeDom.html)
    };
    this.#projectConfig = config.projectConfig;
    stopMapRetention();
  }

  async setup(): Promise<void> {
    await super.setup();
    const { window, globals } = createWindowGlobals(this.#options, {
      subject: "@native-dom/jest-environment: testEnvironmentOptions.nativeDom.layout",
      option: "nativeDom.layout"
    });
    // Tests may mock members Chromium makes read-only (docs/design/defaults.md, "Test
    // assignments to read-only members"). Before the baseline, which keeps the setters.
    allowTestAssignments(window, globals);
    this.#window = window;
    this.#restoreInterfaces = recordInterfaces(this.global, globals);
    installWindow(
      this.global as unknown as Record<string, unknown>,
      window,
      globals,
      globalProxyHandler(this)
    );
    this.#restoreDOMException = adoptDOMException(this.global, globals.get("DOMException"));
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
    this.#restoreInterfaces?.();
    this.#restoreInterfaces = null;
    this.#restoreDOMException?.();
    this.#restoreDOMException = null;
    await super.teardown();
  }
}

/**
 * The interface objects (`HTMLElement`, its prototype, …) belong to the runtime, so every
 * test file in the worker shares them, where jsdom makes new ones per window. A file
 * that patches one leaves its patch to the next files, and the patch keeps the file's
 * whole context alive: Testing Library's user-event wraps `HTMLElement.prototype.focus`
 * once per file, as its marker symbol is new in each one, so each file's wrapper calls
 * the previous file's. Teardown undoes what the file did, from a baseline of descriptors
 * taken at the worker's first setup: a property whose descriptor differs goes back to the
 * baseline's, one the file deleted is defined again, and one the baseline doesn't have is
 * deleted. That covers primitives too (`Object.defineProperty(HTMLElement.prototype,
 * "offsetHeight", { value: 50 })`), and Jest mocks, which are made in the outer realm yet
 * pin the file's context through its ModuleMocker. Only descriptors are compared, so a
 * Proxy a file leaves on a member can't make teardown throw. Each file pays for one scan
 * of the own keys, not a copy. The runtime adds nothing to these objects after it loads,
 * and Jest's protection symbol on the installed constructors is left alone: Jest's
 * globals cleanup, which runs after this, would empty an unprotected constructor.
 *
 * jest-environment-node also gives every file the worker's own `Buffer`, `ArrayBuffer` and
 * `Uint8Array`, which jsdom's environment doesn't, so a polyfill a file installs on them
 * (core-js's `Uint8Array.prototype.setFromBase64`) would pin that file's context too: they
 * join the baseline. A few constructors are made per window (`Audio`, `Image`,
 * `DOMParser`, …) and close over its document; the second setup drops what isn't in its
 * own globals, so the baseline doesn't keep the first window and its file alive.
 *
 * Jest gives each file a new module registry but Node's built-in modules are the worker's,
 * so `require("http")` in every file returns the same object. HTTP mocking libraries
 * replace its members: nock sets `http.ClientRequest`, `request` and `get` (and https's)
 * and calls the ones it found, so each file's nock keeps the previous file's, and the
 * chain keeps every file that loaded it. The `http` and `https` modules join the baseline,
 * so each file's nock starts from Node's own. The baseline is what the first native-dom
 * file found, so a patch a file of another environment left in the same worker before it
 * stays. `http.globalAgent` is an accessor, so assigning it isn't undone, and other
 * built-ins aren't covered: no measured suite's files patch them (docs/design/defaults.md,
 * "Jest built-in module restore").
 */
let interfaceBaseline: Map<object, Map<PropertyKey, PropertyDescriptor>> | null = null;
let interfaceBaselineShared = false;

function recordInterfaces(global: object, globals: ReadonlyMap<string, unknown>): () => void {
  if (!interfaceBaseline) {
    const baseline = new Map<object, Map<PropertyKey, PropertyDescriptor>>();
    for (const target of interfaceTargets(global, globals)) {
      const descriptors = Object.getOwnPropertyDescriptors(target);
      baseline.set(
        target,
        new Map(
          Reflect.ownKeys(descriptors)
            .filter((key) => key !== jestProtectSymbol)
            .map((key) => [key, descriptors[key as string]])
        )
      );
    }
    interfaceBaseline = baseline;
  } else if (!interfaceBaselineShared) {
    const shared = interfaceTargets(global, globals);
    for (const target of interfaceBaseline.keys()) {
      if (!shared.has(target)) {
        interfaceBaseline.delete(target);
      }
    }
    interfaceBaselineShared = true;
  }
  const baseline = interfaceBaseline;
  return () => {
    for (const [target, before] of baseline) {
      let kept = 0;
      for (const key of Reflect.ownKeys(target)) {
        if (key === jestProtectSymbol) {
          continue;
        }
        const original = before.get(key);
        if (original) {
          kept += 1;
          if (!sameDescriptor(Reflect.getOwnPropertyDescriptor(target, key)!, original)) {
            // A property the file made non-configurable, or a target it froze, can't be
            // put back; the next file sees it as a browser page would.
            Reflect.defineProperty(target, key, original);
          }
        } else {
          Reflect.deleteProperty(target, key);
        }
      }
      if (kept < before.size) {
        for (const [key, original] of before) {
          if (!Object.hasOwn(target, key)) {
            Reflect.defineProperty(target, key, original);
          }
        }
      }
    }
  };
}

/**
 * Whether a property is as the baseline has it. Only the descriptors are compared, never
 * the values' own properties, so a Proxy a file left behind can't throw here.
 */
function sameDescriptor(current: PropertyDescriptor, original: PropertyDescriptor): boolean {
  return (
    Object.is(current.value, original.value) &&
    current.get === original.get &&
    current.set === original.set &&
    current.writable === original.writable &&
    current.enumerable === original.enumerable &&
    current.configurable === original.configurable
  );
}

/**
 * The shared objects a file can patch: the window's classes, the worker's typed arrays and
 * Node's `http` and `https` modules.
 */
function interfaceTargets(global: object, globals: ReadonlyMap<string, unknown>): Set<object> {
  const targets = new Set<object>();
  const add = (target: unknown) => {
    if ((typeof target === "function" || typeof target === "object") && target !== null) {
      targets.add(target);
    }
  };
  const addClass = (value: unknown) => {
    add(value);
    add((value as { prototype?: unknown }).prototype);
  };
  for (const [name, value] of globals) {
    if (typeof value === "function" && isClassLike(name)) {
      addClass(value);
    }
  }
  const shared = global as { Buffer?: unknown; ArrayBuffer?: unknown; Uint8Array?: unknown };
  for (const value of [shared.Buffer, shared.ArrayBuffer, shared.Uint8Array]) {
    // Only the worker's own: a file's would be released with its context anyway.
    if (value instanceof Function) {
      addClass(value);
    }
  }
  if (typeof shared.Uint8Array === "function" && targets.has(shared.Uint8Array)) {
    // %TypedArray%, where polyfills of the methods every typed array shares go.
    addClass(Object.getPrototypeOf(shared.Uint8Array));
  }
  add(http);
  add(https);
  return targets;
}

/**
 * DOMException is the worker's own (Node's), so its prototype inherits from the worker's
 * `Error.prototype`, and `new DOMException() instanceof Error` was false in a test file,
 * whose `Error` is its context's. As in a browser, where DOMException.prototype inherits from
 * the window's `Error.prototype`, the file's context gets it for the file's run, and
 * teardown puts the worker's back, so the prototype doesn't keep the file's context alive.
 */
function adoptDOMException(global: object, domException: unknown): (() => void) | null {
  const contextError = (global as { Error?: unknown }).Error;
  if (typeof domException !== "function" || typeof contextError !== "function") {
    return null;
  }
  const prototype = domException.prototype as object;
  const original = Object.getPrototypeOf(prototype) as object | null;
  const contextPrototype = (contextError as { prototype: object }).prototype;
  if (original === contextPrototype || !Reflect.setPrototypeOf(prototype, contextPrototype)) {
    return null;
  }
  return () => {
    if (Object.getPrototypeOf(prototype) === contextPrototype) {
      Reflect.setPrototypeOf(prototype, original);
    }
  };
}

/**
 * jest-environment-node backs the context global with a Proxy whose handler, its
 * GlobalProxy, wraps every setter defined through it, so a non-configurable accessor with
 * a setter breaks the Proxy invariant (the target's setter differs from the one asked
 * for). The handler is returned so location can be defined around that trap.
 */
function globalProxyHandler(environment: object): GlobalProxyHandler | undefined {
  const handler = (environment as unknown as { _globalProxy?: { defineProperty?: unknown } })
    ._globalProxy;
  return typeof handler?.defineProperty === "function" ? handler : undefined;
}

/** The GlobalProxy's handler; only its defineProperty trap matters here. */
type GlobalProxyHandler = { defineProperty?: unknown };

function installWindow(
  global: Record<string, unknown>,
  window: object,
  globals: ReadonlyMap<string, unknown>,
  handler?: GlobalProxyHandler
): void {
  const target = window as Record<string, unknown>;

  // Redefining or deleting these throws in strict code, assigning window, document or
  // top does nothing, and assigning location navigates ([PutForwards=href]). Jest makes
  // a new global for each test file, so nothing has to undo them at teardown.
  //
  // They are defined through the context global, not on the Proxy's target: Node's vm
  // answers in, Object.hasOwn and Object.keys from the context global's own properties,
  // which a define on the target alone never reaches.
  const document = target.document as object;
  protect(document);
  protect(target.location);
  const unforgeable = (name: string, get: () => unknown, set?: (value: unknown) => void) =>
    Object.defineProperty(global, name, {
      configurable: false,
      enumerable: true,
      get,
      set
    });
  unforgeable("window", () => global);
  unforgeable("top", () => global);
  unforgeable("document", () => target.document);
  // The GlobalProxy's defineProperty trap would wrap location's setter (see
  // globalProxyHandler), so an own property shadowing it passes the descriptor through
  // unchanged while location is defined. Jest's wrapper only records the value a setter
  // leaves on the global for teardown, and location's is the protected Location.
  if (handler) {
    handler.defineProperty = Reflect.defineProperty;
  }
  try {
    unforgeable(
      "location",
      () => target.location,
      (value: unknown) => {
        (target.location as { href: string }).href = value as string;
      }
    );
  } finally {
    if (handler) {
      delete handler.defineProperty;
    }
  }

  for (const [name, value] of globals) {
    if (skippedNames.has(name)) {
      continue;
    }
    // Window state such as innerWidth stays live: assigning it reaches the window,
    // whose matchMedia reads it.
    if (value === null || (typeof value !== "object" && typeof value !== "function")) {
      forward(global, target, name);
    } else {
      defineValue(global, name, value);
    }
  }

  // The rest of the window's members (addEventListener, scrollTo, the event handler
  // attributes, …), leaving Node's own globals, such as fetch and URL, and the members
  // installed above or from a nearer prototype in place.
  for (let proto: object | null = window; proto && proto !== Object.prototype;) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (
        skippedNames.has(name) ||
        name === "constructor" ||
        name.startsWith("_") ||
        name in global
      ) {
        continue;
      }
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

  Object.defineProperty(document, "defaultView", {
    configurable: true,
    // Not enumerable, as Chromium's document has no own members but `location`.
    enumerable: false,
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
