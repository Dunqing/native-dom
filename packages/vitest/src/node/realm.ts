// Realm mode: a native-dom runtime per vm context (one realm per test file, as Chromium's
// iframe per file), sharing the worker's native core (docs/design/realm-mode.md).
//
// The runtime's classic script (dist/index.script.js) is compiled once per worker with
// vm.Script and run in each file's context, so its classes, errors, arrays and promises are
// the file's. The context's own imports of @native-dom/runtime (Vitest's vm executor
// evaluates node_modules in the context) get the same instance through realmRuntimeKey, which
// the runtime's code-cache loader checks.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Script, runInContext, type Context } from "node:vm";
import { isTimerWrapper } from "./realm-host-timers.js";

export const realmRuntimeKey = Symbol.for("native-dom.realmRuntime");

interface Loaded {
  script: Script;
  save?: () => void;
  scriptUrl: string;
  exports: number;
  /** The bundle's hash, which the runtime's code-cache loader compares. */
  hash: string;
  /** The runtime's other ESM chunks (register-globals), as functions of the realm runtime. */
  chunks: Map<string, Script>;
  /** Window and internal.js exports -> [file, name in that file]. */
  names: Map<string, [string, string]>;
  srcChunk: string;
  position: Map<string, number>;
}

let loaded: Loaded | undefined;

function runtimeDist(): string {
  const require = createRequire(import.meta.url);
  return dirname(require.resolve("@native-dom/runtime"));
}

const specifiers = (list: string) =>
  list
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [local, exported = local] = item.split(/\s+as\s+/);
      return [local!, exported!] as const;
    });

// dist: the chunk wrapper (`export const { 0: a, ... } = runtime;`) holds the script's
// exports; other chunks import from it; index.js and internal.js re-export both.
async function load(): Promise<Loaded> {
  const { readdirSync } = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const dist = runtimeDist();
  const filename = join(dist, "index.script.js");
  const files = readdirSync(dist).filter(
    (name) => name.endsWith(".js") && name !== "index.script.js"
  );
  const srcChunk = files.find((name) =>
    readFileSync(join(dist, name), "utf8").includes("loadRuntime(import.meta.url")
  );
  if (!srcChunk) throw new Error("@native-dom/vitest realm mode: no runtime chunk in " + dist);
  const wrapper = readFileSync(join(dist, srcChunk), "utf8");
  const position = new Map<string, number>();
  for (const match of wrapper.matchAll(/(\d+): ([\w$]+)/g))
    position.set(match[2]!, Number(match[1]));
  for (const match of wrapper.matchAll(/export \{([^}]*)\};/g)) {
    for (const [local, exported] of specifiers(match[1]!)) {
      const index = position.get(local);
      if (index !== undefined) position.set(exported, index);
    }
  }
  const exports = Number(/exports":(\d+)/.exec(wrapper)?.[1]);
  const hash = /"hash":"([^"]+)"/.exec(wrapper)?.[1];
  if (!hash) throw new Error("@native-dom/vitest realm mode: no bundle hash in " + srcChunk);
  // Share compiled code only. The factory below still runs in each context.
  // Older runtime builds and a collected worker script use the source path.
  const loaderUrl = pathToFileURL(join(dist, "code-cache-loader.js")).href;
  const loader = (await import(/* @vite-ignore */ loaderUrl)) as {
    getRealmScript?: (hash: string) => Pick<Loaded, "script" | "save"> | undefined;
  };
  const compiled = loader.getRealmScript?.(hash);
  const script = compiled?.script ?? new Script(readFileSync(filename, "latin1"), { filename });
  const chunks = new Map<string, Script>();
  const names = new Map<string, [string, string]>();
  for (const entry of ["index.js", "internal.js"]) {
    const text = readFileSync(join(dist, entry), "utf8");
    const bindings = new Map<string, [string, string]>();
    for (const m of text.matchAll(/import \{([^}]*)\} from "\.\/([^"]+)"/g)) {
      for (const [local, as] of specifiers(m[1]!)) bindings.set(as, [m[2]!, local]);
      if (m[2] !== srcChunk && !chunks.has(m[2]!))
        chunks.set(m[2]!, chunkScript(dist, m[2]!, srcChunk));
    }
    for (const m of text.matchAll(/export \{([^}]*)\}( from "\.\/([^"]+)")?/g)) {
      for (const [local, as] of specifiers(m[1]!)) {
        // setupVM only consumes Window from the public entry. Keep the complete
        // export array on the context for test imports, without building another
        // object with hundreds of public keys in every file.
        if (entry === "index.js" && as !== "Window") continue;
        if (m[3]) {
          names.set(as, [m[3], local]);
          if (m[3] !== srcChunk && !chunks.has(m[3]))
            chunks.set(m[3], chunkScript(dist, m[3], srcChunk));
        } else {
          const binding = bindings.get(local);
          if (binding) names.set(as, binding);
        }
      }
    }
  }
  loaded = {
    script,
    save: compiled?.save,
    scriptUrl: pathToFileURL(filename).href,
    exports,
    hash,
    chunks,
    names,
    srcChunk,
    position
  };
  return loaded;
}

// An ESM chunk that imports only from the runtime chunk, as a function of that chunk's exports
// (by chunk-local name) returning its own exports (by its export names).
function chunkScript(dist: string, name: string, srcChunk: string): Script {
  let source = readFileSync(join(dist, name), "utf8").replace(
    /\n\/\/# sourceMappingURL=.*\n?$/,
    "\n"
  );
  source = source.replace(
    /^import \{([^}]*)\} from "\.\/([^"]+)";$/gm,
    (_, list: string, from: string) => {
      if (from !== srcChunk)
        throw new Error(`@native-dom/vitest realm mode: ${name} imports ${from}`);
      return `const { ${specifiers(list)
        .map(([l, a]) => `${JSON.stringify(l)}: ${a}`)
        .join(", ")} } = __nd_src;`;
    }
  );
  source = source.replace(
    /^export \{([^}]*)\};$/m,
    (_, list: string) =>
      `return { ${specifiers(list)
        .map(([l, a]) => `${JSON.stringify(a)}: ${l}`)
        .join(", ")} };`
  );
  if (/^\s*(import|export)\b/m.test(source))
    throw new Error(`@native-dom/vitest realm mode: ${name} has other imports or exports`);
  return new Script(`(function (__nd_src) {"use strict";\n${source}\n})`, {
    filename: join(dist, name)
  });
}

/** The runtime's exports by name: the worker's, or a realm's own. */
export type RealmRuntime = typeof import("@native-dom/runtime/internal") & {
  Window: typeof import("@native-dom/runtime").Window;
};

// Module namespaces of a realm's modules are created in the realm. vm.Module's namespace
// getter is a Node API function, so V8 creates the namespace in
// the worker's context: its map's constructor is the worker's Object and its prototype is null,
// and V8 then keeps the map (map retention never ages a map with a null prototype), with the
// namespace, its module and the finished realm, once optimized realm code has embedded it. A
// helper module that imports the namespace, instantiated in the realm, makes V8 create it there
// first; the getter then returns that one. Node's ModuleWrap::GetNamespace doesn't enter the
// module's context; drop this once Vitest's vm executor or
// Node creates namespaces in the module's context.
// The getter is replaced once per worker and stays: other modules pay one WeakSet lookup.
let namespaceHookInstalled = false;
const realmContexts = new WeakSet<Context>();
export function installRealmNamespaces(vmModule: typeof import("node:vm"), context: Context): void {
  realmContexts.add(context);
  if (namespaceHookInstalled) return;
  namespaceHookInstalled = true;
  const { Module, SourceTextModule } = vmModule as unknown as {
    Module: { prototype: object };
    SourceTextModule: (new (
      source: string,
      options: { context: Context }
    ) => { linkRequests(modules: unknown[]): void; instantiate(): void }) & {
      prototype: { linkRequests?: unknown };
    };
  };
  // linkRequests and instantiate (Node 22.21, 24.8): without them, keep the worker's namespaces.
  if (typeof SourceTextModule.prototype.linkRequests !== "function") return;
  const descriptor = Object.getOwnPropertyDescriptor(Module.prototype, "namespace")!;
  const getNamespace = descriptor.get!;
  const done = new WeakSet<object>();
  Object.defineProperty(Module.prototype, "namespace", {
    ...descriptor,
    get(this: { context: Context; status: string }) {
      // "linked" is V8's instantiated state; before it, the getter throws and a later read retries.
      const status = this.status;
      if (status !== "unlinked" && status !== "linking" && !done.has(this)) {
        done.add(this);
        const context = this.context;
        if (realmContexts.has(context)) {
          try {
            const helper = new SourceTextModule("import * as n from 'm';", { context });
            helper.linkRequests([this]);
            helper.instantiate();
          } catch {
            // Falls back to the worker-context namespace.
          }
        }
      }
      return getNamespace.call(this);
    }
  });
}

// Node's require() of an ES module that has a default export and no `__esModule` export
// returns a facade namespace that adds `__esModule: true`, so CommonJS compiled by Babel or
// TypeScript reads `default` from it (https://nodejs.org/api/modules.html#loading-ecmascript-modules-using-require).
// Vitest's vm loader (5.1.2, 5.2.0-beta.3) returns the namespace itself, so
// `_interopRequireDefault(require("@ant-design/colors/es/generate")).default` is the namespace,
// not the function, and 11 antd files failed at load in realm mode (t827). Vitest creates its
// executor and defines it on the context in the same synchronous run that reads the context,
// before it imports anything, so a microtask queued when it reads the context sees it. Without
// the executor's members (another Vitest), require() keeps Vitest's result. Drop this once
// Vitest's requireEsm returns the facade.
interface VmExecutor {
  cjs: { requireEsm: (path: string) => unknown };
  esm: { requireEsModuleSync: (url: string) => object };
  getModuleInformation: (path: string) => { url: string };
}
const wrappedExecutors = new WeakSet<object>();
export function installRequireEsmFacade(
  vmModule: typeof import("node:vm"),
  context: Context
): void {
  const executor = (context as { __vitest_vm_context__?: { externalModulesExecutor?: VmExecutor } })
    .__vitest_vm_context__?.externalModulesExecutor;
  const requireEsm = executor?.cjs?.requireEsm;
  if (
    !executor ||
    typeof requireEsm !== "function" ||
    typeof executor.esm?.requireEsModuleSync !== "function" ||
    typeof executor.getModuleInformation !== "function" ||
    wrappedExecutors.has(executor)
  )
    return;
  const { SourceTextModule } = vmModule as unknown as {
    SourceTextModule: (new (
      source: string,
      options: { context: Context }
    ) => {
      linkRequests(modules: unknown[]): void;
      instantiate(): void;
      evaluate(): Promise<void>;
      namespace: object;
    }) & { prototype: { linkRequests?: unknown } };
  };
  // Vitest's require(esm) needs Node 24.9, which has linkRequests (from 24.8).
  if (typeof SourceTextModule?.prototype.linkRequests !== "function") return;
  wrappedExecutors.add(executor);
  const { isModuleNamespaceObject } = process.getBuiltinModule("node:util").types;
  // One facade per module, as Node caches the require() result.
  const facades = new WeakMap<object, object>();
  executor.cjs.requireEsm = (path) => {
    // An object when isModuleNamespaceObject() holds, which isn't a type guard.
    const exports = requireEsm(path) as object;
    // `in` doesn't read the binding, as Object.hasOwn() does on a namespace, which throws for an
    // export a module still evaluating hasn't initialized. Vitest 5.1.2 only returns evaluated
    // modules here; a namespace's prototype is null, so `in` sees own exports only.
    if (!isModuleNamespaceObject(exports) || !("default" in exports) || "__esModule" in exports)
      return exports;
    // The module require() just evaluated, from Vitest's module cache.
    const module = executor.esm.requireEsModuleSync(executor.getModuleInformation(path).url) as {
      namespace: object;
    };
    // A "module.exports" export is the require() result as is, even a module's own namespace.
    if ("module.exports" in module.namespace) return exports;
    let facade = facades.get(module);
    if (!facade) {
      // Node's facade source (module_wrap.cc, CreateRequiredModuleFacade): live bindings.
      const wrapper = new SourceTextModule(
        "export * from 'm'; export { default } from 'm'; export const __esModule = true;",
        { context }
      );
      wrapper.linkRequests([module]);
      wrapper.instantiate();
      // Synchronous: the facade has no top-level await and its source module is evaluated.
      void wrapper.evaluate();
      facade = wrapper.namespace;
      facades.set(module, facade);
    }
    return facade;
  };
}

// Data the runtime computes the same way in every realm (the runtime's realm-shared.ts,
// realmSharedValue), kept once per worker. A JSON copy made here holds no realm's objects,
// so the cache keeps no finished file's context alive.
const realmSharedValues = new Map<string, unknown>();
const realmSharedDataKey = Symbol.for("native-dom.realm-shared-data");
const realmSharedData = Object.freeze({
  data(key: string, compute: () => unknown): unknown {
    if (realmSharedValues.has(key)) return realmSharedValues.get(key);
    const value: unknown = JSON.parse(JSON.stringify(compute()));
    realmSharedValues.set(key, value);
    return value;
  }
});

// Unhandled rejections of the promises a realm's listeners and timer callbacks returned
// (runtime events/event.ts, noteReturnedPromise) go to the realm's window first. One
// `process.emit` wrapper per worker, created here, routes them: a wrapper each realm made would
// be a function of that realm on the worker's process, chaining to the previous one and
// keeping every finished file's realm alive. A realm registers its promises through a port of
// its own, whose `report` disposal drops: a promise can be the host's (fetch, timers/promises)
// and outlive the realm. A promise that rejects after its realm's disposal goes to Node's
// listeners, with no code of the finished realm run. Every realm's setup installs it before the
// realm's code runs, so a wrapper a library adds (signal-exit) goes over it. Teardown puts this
// wrapper back when a file replaced or deleted it, so the library's wrapper and its realm
// aren't kept on the worker's `process`.
type Emit = (this: unknown, name: string | symbol, ...args: unknown[]) => boolean;
type RejectionReport = (promise: Promise<unknown>, reason: unknown) => boolean;
type RejectionPort = { report: RejectionReport | undefined };
const realmRejectionsKey = Symbol.for("native-dom.realm-rejections");
const rejectionPortKey = Symbol("native-dom.realmRejectionPort");
const trackedRejections = new WeakMap<object, RejectionPort>();
let rejectionHook: Emit | undefined;

/** Wraps the worker's `process.emit` once; call before a realm's code runs. */
export function installRejectionHook(): void {
  if (rejectionHook !== undefined) return;
  const hostProcess = process as unknown as { emit?: Emit };
  if (typeof hostProcess.emit !== "function") return;
  const emit = hostProcess.emit;
  const hook: Emit = function (name, ...args) {
    if (name === "unhandledRejection") {
      const promise = args[1];
      const report =
        typeof promise === "object" && promise !== null
          ? trackedRejections.get(promise)?.report
          : undefined;
      if (report) {
        trackedRejections.delete(promise as object);
        // Handled at its window, or kept from the host.
        if (!report(promise as Promise<unknown>, args[0])) return true;
      }
    }
    return Reflect.apply(emit, this, [name, ...args]);
  };
  hostProcess.emit = hook;
  rejectionHook = hook;
}

/**
 * Puts the worker's `process.emit` wrapper back after a file replaced or deleted it. Keeps
 * native-dom's wrapper rather than Node's original so unhandled-rejection routing survives,
 * while the file's wrapper (signal-exit, graceful-fs) and the realm it captures can be
 * collected. This is the one shared member teardown restores itself instead of through the
 * descriptor snapshot, because the snapshot predates native-dom's wrapper.
 */
export function restoreRejectionHook(): void {
  const hook = rejectionHook;
  if (hook === undefined) return;
  const hostProcess = process as unknown as { emit?: unknown };
  if (hostProcess.emit === hook) return;
  try {
    Object.defineProperty(hostProcess, "emit", {
      value: hook,
      writable: true,
      enumerable: true,
      configurable: true
    });
    return;
  } catch {
    // A file made the property non-configurable; assignment can still put our value back if
    // it left the property writable.
  }
  try {
    Reflect.set(hostProcess, "emit", hook);
  } catch {}
}

/** The port a realm's runtime registers its returned promises through. */
function realmRejections(context: Context): {
  track(promise: Promise<unknown>, report: RejectionReport): void;
} {
  const port: RejectionPort = { report: undefined };
  let disposed = false;
  Object.defineProperty(context, rejectionPortKey, {
    configurable: true,
    value() {
      disposed = true;
      port.report = undefined;
    }
  });
  return Object.freeze({
    track(promise: Promise<unknown>, report: RejectionReport): void {
      if (disposed) return;
      port.report = report;
      trackedRejections.set(promise, port);
      installRejectionHook();
    }
  });
}

/** Evaluates the runtime in `context` and returns its exports by name. */
export async function loadRealmRuntime(context: Context): Promise<RealmRuntime> {
  const { script, scriptUrl, exports, hash, chunks, names, srcChunk, position } =
    loaded ?? (await load());
  installRealmDOMException(context);
  installRealmErrors(context);
  installRealmFinalization(context);
  installRealmDisposeSymbols(context);
  const global = contextGlobal(context);
  // Read by the runtime (html/form-controls.ts): a realm leaves worker-wide native hooks alone.
  Object.defineProperty(global, Symbol.for("native-dom.realm"), { value: true });
  // Read once as the runtime starts, then removed, so test code never sees the worker's cache.
  Object.defineProperty(global, realmSharedDataKey, { configurable: true, value: realmSharedData });
  Object.defineProperty(global, realmRejectionsKey, {
    configurable: true,
    value: realmRejections(context)
  });
  let values: unknown[];
  try {
    const factory = script.runInContext(context) as (
      require: typeof createRequire,
      url: string
    ) => unknown[];
    values = factory(createRequire, scriptUrl);
  } finally {
    delete (global as Record<symbol, unknown>)[realmSharedDataKey];
    delete (global as Record<symbol, unknown>)[realmRejectionsKey];
  }
  installRealmImmediates(context);
  if (values.length !== exports)
    throw new Error("@native-dom/vitest realm mode: runtime export count mismatch");
  const src = new Proxy({} as Record<string, unknown>, {
    get: (_, key) => values[position.get(key as string)!]
  });
  const chunkExports = new Map<string, Record<string, unknown>>();
  for (const [name, chunk] of chunks) {
    chunkExports.set(
      name,
      (chunk.runInContext(context) as (src: unknown) => Record<string, unknown>)(src)
    );
  }
  const named: Record<string, unknown> = {};
  for (const [name, [file, local]] of names) {
    named[name] =
      file === srcChunk ? values[position.get(local)!] : chunkExports.get(file)?.[local];
  }
  const runtime = named as RealmRuntime;
  Object.defineProperty(context, realmRuntimeKey, {
    configurable: true,
    value: { hash, runtime: values, releaseSelectors: runtime.releaseCompiledSelectors }
  });
  return runtime;
}

// A DOMException class of the context's own (Chromium has one per realm). It extends the
// context's Error; Node's DOMException instances (AbortSignal reasons, structuredClone errors)
// still pass `instanceof`.
const domExceptionSource = `(function (HostDOMException) {
  const codes = { IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4,
    InvalidCharacterError: 5, NoModificationAllowedError: 7, NotFoundError: 8,
    NotSupportedError: 9, InUseAttributeError: 10, InvalidStateError: 11, SyntaxError: 12,
    InvalidModificationError: 13, NamespaceError: 14, InvalidAccessError: 15,
    TypeMismatchError: 17, SecurityError: 18, NetworkError: 19, AbortError: 20,
    URLMismatchError: 21, QuotaExceededError: 22, TimeoutError: 23,
    InvalidNodeTypeError: 24, DataCloneError: 25 };
  const constants = { INDEX_SIZE_ERR: 1, DOMSTRING_SIZE_ERR: 2, HIERARCHY_REQUEST_ERR: 3,
    WRONG_DOCUMENT_ERR: 4, INVALID_CHARACTER_ERR: 5, NO_DATA_ALLOWED_ERR: 6,
    NO_MODIFICATION_ALLOWED_ERR: 7, NOT_FOUND_ERR: 8, NOT_SUPPORTED_ERR: 9,
    INUSE_ATTRIBUTE_ERR: 10, INVALID_STATE_ERR: 11, SYNTAX_ERR: 12,
    INVALID_MODIFICATION_ERR: 13, NAMESPACE_ERR: 14, INVALID_ACCESS_ERR: 15,
    VALIDATION_ERR: 16, TYPE_MISMATCH_ERR: 17, SECURITY_ERR: 18, NETWORK_ERR: 19,
    ABORT_ERR: 20, URL_MISMATCH_ERR: 21, QUOTA_EXCEEDED_ERR: 22, TIMEOUT_ERR: 23,
    INVALID_NODE_TYPE_ERR: 24, DATA_CLONE_ERR: 25 };
  const state = new WeakMap();
  class DOMException extends Error {
    constructor(message = "", options = "Error") {
      super();
      let name = "Error";
      let cause;
      if (options !== null && typeof options === "object") {
        if ("name" in options) name = String(options.name);
        if ("cause" in options) cause = options.cause;
      } else {
        name = String(options);
      }
      state.set(this, { message: String(message), name });
      if (cause !== undefined) {
        Object.defineProperty(this, "cause", { configurable: true, writable: true, value: cause });
      }
      if (Error.captureStackTrace) Error.captureStackTrace(this, new.target);
    }
    get name() { const s = state.get(this); return s ? s.name : "Error"; }
    get message() { const s = state.get(this); return s ? s.message : ""; }
    get code() { const s = state.get(this); return s ? codes[s.name] ?? 0 : 0; }
    static [Symbol.hasInstance](value) {
      return Function.prototype[Symbol.hasInstance].call(this, value) ||
        (HostDOMException !== undefined && this === DOMException &&
          Function.prototype[Symbol.hasInstance].call(HostDOMException, value));
    }
  }
  for (const [key, value] of Object.entries(constants)) {
    Object.defineProperty(DOMException, key, { value, enumerable: true });
    Object.defineProperty(DOMException.prototype, key, { value, enumerable: true });
  }
  Object.defineProperty(DOMException.prototype, Symbol.toStringTag, { configurable: true, value: "DOMException" });
  Object.defineProperty(globalThis, "DOMException", { configurable: true, writable: true, value: DOMException });
})`;
let domExceptionScript: Script | undefined;

// FinalizationRegistry in a realm: every registration gets an unregister token of the realm's,
// so teardown can drop the cells still pending (their callbacks would otherwise run while Node
// frees the worker, where calling into JS aborts the process: "illegal access").
export const realmDisposeKey = Symbol.for("native-dom.disposeRealm");
const finalizationSource = `(function (disposeKey) {
  const Base = globalThis.FinalizationRegistry;
  const { register, unregister } = Base.prototype;
  const registries = [];
  let live = 16;
  const tokensOf = new WeakMap();
  const userTokens = new WeakMap();
  const Registry = class FinalizationRegistry extends Base {
    constructor(cleanup) {
      if (typeof cleanup !== "function") throw new TypeError("FinalizationRegistry: cleanup must be callable");
      const tokens = new Set();
      super((held) => {
        tokens.delete(held.token);
        cleanup(held.value);
      });
      tokensOf.set(this, tokens);
      // Weakly: a registry's cleanup callback can hold a lot (a Document's holds the
      // document), and a registry that is collected has no cells left to drop.
      registries.push(new WeakRef(this));
      if (registries.length > 2 * live) {
        for (let i = registries.length - 1; i >= 0; i--) {
          if (registries[i].deref() === undefined) registries.splice(i, 1);
        }
        live = Math.max(16, registries.length);
      }
    }
    register(target, value, unregisterToken) {
      let list;
      if (unregisterToken !== undefined) {
        // Before registering: an invalid token throws with nothing registered, as the
        // built-in does (WeakMap rejects what can't be held weakly).
        let map = userTokens.get(this);
        if (!map) userTokens.set(this, (map = new WeakMap()));
        list = map.get(unregisterToken);
        if (!list) map.set(unregisterToken, (list = []));
      }
      const token = {};
      register.call(this, target, { value, token }, token);
      tokensOf.get(this).add(token);
      list?.push(token);
    }
    unregister(unregisterToken) {
      if ((typeof unregisterToken !== "object" || unregisterToken === null) &&
          typeof unregisterToken !== "function" && typeof unregisterToken !== "symbol") {
        throw new TypeError("FinalizationRegistry.prototype.unregister: invalid unregister token");
      }
      const list = userTokens.get(this)?.get(unregisterToken);
      if (!list) return false;
      userTokens.get(this).delete(unregisterToken);
      const tokens = tokensOf.get(this);
      let removed = false;
      for (const token of list) {
        tokens.delete(token);
        removed = unregister.call(this, token) || removed;
      }
      return removed;
    }
  };
  Object.defineProperty(globalThis, "FinalizationRegistry", { configurable: true, writable: true, value: Registry });
  Object.defineProperty(globalThis, disposeKey, { configurable: true, value() {
    let cells = 0;
    for (const ref of registries) {
      const registry = ref.deref();
      if (registry === undefined) continue;
      for (const token of tokensOf.get(registry)) {
        cells++;
        unregister.call(registry, token);
      }
      tokensOf.get(registry).clear();
    }
    registries.length = 0;
    return cells;
  } });
})`;
let finalizationScript: Script | undefined;

function installRealmFinalization(context: Context): void {
  finalizationScript ??= new Script(finalizationSource, {
    filename: "native-dom:realm-finalization"
  });
  (finalizationScript.runInContext(context) as (key: symbol) => void)(realmDisposeKey);
}

// setImmediate and clearImmediate in a realm: Node's, with the realm's pending immediates
// tracked so teardown can cancel them. The worker outlives the realm, so an immediate still
// queued (React's scheduler queues its work loop with setImmediate) would otherwise run
// after teardown removed the window's globals, and fail with "window is not defined". Chromium
// drops a removed frame's tasks, and native-dom's default pool exits the worker instead.
// Installed after the realm's runtime loads, so the runtime's own immediates (an error it
// rethrows to the host, a rendering step's release) keep Node's functions and still run.
// util.promisify(setImmediate) and timers/promises keep Node's.
const cancelImmediatesKey = Symbol("native-dom.cancelRealmImmediates");

function installRealmImmediates(context: Context): void {
  const hostSet = globalThis.setImmediate;
  const hostClear = globalThis.clearImmediate;
  const pending = new Set<NodeJS.Immediate>();
  let disposed = false;
  const setImmediate = function setImmediate(
    callback: (...args: unknown[]) => void,
    ...args: unknown[]
  ): NodeJS.Immediate {
    // Node's error for a callback that isn't a function.
    if (typeof callback !== "function") return hostSet(callback, ...args);
    if (disposed) {
      // Queued by the realm's code after teardown: never runs.
      const immediate = hostSet(() => {});
      hostClear(immediate);
      return immediate;
    }
    const immediate = hostSet(
      function (this: unknown, ...callbackArgs: unknown[]) {
        pending.delete(immediate);
        return Reflect.apply(callback, this, callbackArgs);
      },
      ...args
    );
    pending.add(immediate);
    return immediate;
  };
  const clearImmediate = function clearImmediate(immediate: NodeJS.Immediate | undefined): void {
    if (immediate !== undefined) pending.delete(immediate);
    hostClear(immediate);
  };
  const custom = Symbol.for("nodejs.util.promisify.custom");
  Object.defineProperty(setImmediate, custom, {
    configurable: true,
    value: (hostSet as unknown as Record<symbol, unknown>)[custom]
  });
  const global = contextGlobal(context);
  for (const [key, own, hostValue] of [
    ["setImmediate", setImmediate, hostSet],
    ["clearImmediate", clearImmediate, hostClear]
  ] as const) {
    let current: unknown = own;
    // Vitest's vm worker assigns Node's functions to the context after setupVM ("for fake
    // timers defaults"), and a test may assign them back after mocking: Node's own, or the
    // node:timers wrapper installed for realm timers (realm-host-timers.ts), stands for the
    // realm's. Any other value (a fake timer) is kept as assigned.
    Object.defineProperty(global, key, {
      configurable: true,
      enumerable: Object.getOwnPropertyDescriptor(globalThis, key)?.enumerable ?? true,
      get: () => current,
      set: (value: unknown) => {
        current = value === hostValue || isTimerWrapper(value, key) ? own : value;
      }
    });
  }
  Object.defineProperty(context, cancelImmediatesKey, {
    configurable: true,
    value() {
      disposed = true;
      for (const immediate of pending) hostClear(immediate);
      pending.clear();
    }
  });
}

/**
 * Cancels the realm's pending immediates, disconnects its rejection reports and drops its
 * pending finalization cells; returns how many cells.
 */
export function disposeRealm(context: Context): number {
  if (loaded?.save) {
    const save = loaded.save;
    loaded.save = undefined;
    save();
  }
  const record = context as Record<symbol, unknown>;
  const runtime = record[realmRuntimeKey] as { releaseSelectors?: () => void } | undefined;
  runtime?.releaseSelectors?.();
  const disconnectRejections = record[rejectionPortKey];
  if (typeof disconnectRejections === "function") (disconnectRejections as () => void)();
  const cancelImmediates = record[cancelImmediatesKey];
  if (typeof cancelImmediates === "function") (cancelImmediates as () => void)();
  const restoreBrowserConfig = record[Symbol.for("@native-dom/vitest/browser:restore-config")];
  if (typeof restoreBrowserConfig === "function") (restoreBrowserConfig as () => void)();
  const dispose = record[realmDisposeKey];
  return typeof dispose === "function" ? (dispose as () => number)() : 0;
}

// Node 22's V8 has no Symbol.dispose or Symbol.asyncDispose: Node defines its own on the
// host's Symbol only, so a vm context's Symbol has neither. Code that defines
// `[Symbol.dispose]()` in the realm then keys it by "undefined", and the `using` helper
// (which falls back to Symbol.for("Symbol.dispose")) throws "Object is not disposable". The
// realm gets the host's symbols, so Node's own disposables (timers, handles) work there too.
// Where V8 has them (Node 24+), they are shared well-known symbols and nothing is installed.
function installRealmDisposeSymbols(context: Context): void {
  const RealmSymbol = contextGlobal(context).Symbol;
  for (const key of ["dispose", "asyncDispose"] as const) {
    const host = Object.getOwnPropertyDescriptor(Symbol, key);
    if (host === undefined || Object.hasOwn(RealmSymbol, key)) continue;
    Object.defineProperty(RealmSymbol, key, host);
  }
}

function installRealmDOMException(context: Context): void {
  domExceptionScript ??= new Script(domExceptionSource, {
    filename: "native-dom:realm-domexception"
  });
  (domExceptionScript.runInContext(context) as (host: unknown) => void)(globalThis.DOMException);
}

// The worker's errors pass the realm's `instanceof Error` (and TypeError, RangeError, ...), as
// they do on threads, where there is one realm: Node built-ins, Vitest's module loader and
// Node's DOMException throw the worker's errors, which `expect.any(Error)`, `toThrow(Error)`
// and page code's `error instanceof Error` checks reject otherwise. One function on the realm's
// Error, which its subclasses inherit; a class of the file's own that extends Error keeps
// ordinary `instanceof`, since only the built-in constructors have a host counterpart.
const errorNames = [
  "Error",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
  "AggregateError",
  "SuppressedError"
] as const;
const errorsSource = `(function (hosts) {
  const ordinary = Function.prototype[Symbol.hasInstance];
  const hostOf = new Map();
  for (const name in hosts) {
    const own = globalThis[name];
    if (typeof own === "function" && typeof hosts[name] === "function" && own !== hosts[name])
      hostOf.set(own, hosts[name]);
  }
  if (hostOf.size === 0) return;
  const hasInstance = {
    [Symbol.hasInstance](value) {
      if (ordinary.call(this, value)) return true;
      const host = hostOf.get(this);
      return host !== undefined && ordinary.call(host, value);
    }
  }[Symbol.hasInstance];
  Object.defineProperty(Error, Symbol.hasInstance, { configurable: true, value: hasInstance });
})`;
let errorsScript: Script | undefined;
let hostErrors: Record<string, unknown> | undefined;

function installRealmErrors(context: Context): void {
  errorsScript ??= new Script(errorsSource, { filename: "native-dom:realm-errors" });
  hostErrors ??= Object.fromEntries(
    errorNames.map((name) => [name, (globalThis as Record<string, unknown>)[name]])
  );
  (errorsScript.runInContext(context) as (hosts: unknown) => void)(hostErrors);
  const realm = contextGlobal(context) as unknown as Record<string, unknown>;
  for (const name of errorNames) {
    const own = realm[name];
    const host = hostErrors[name];
    if (typeof own === "function" && typeof host === "function" && own !== host)
      hostPrototypeOf.set(own.prototype as object, host.prototype as object);
  }
  installHostErrors();
}

// The other direction: the realm's errors pass the worker's `instanceof Error`, as they do on
// threads, where there is one realm. Node's APIs check it: `process.emitWarning` rejects any
// other object (ERR_INVALID_ARG_TYPE; eventemitter2 passes it its own Error), and an
// EventEmitter's unhandled "error" wraps one in ERR_UNHANDLED_ERROR. Keyed by the realm's
// prototypes, weakly, so a finished realm stays collectable; a value's first mapped prototype
// decides, so a realm class extending the realm's Error passes the worker's `instanceof Error`.
const hostPrototypeOf = new WeakMap<object, object>();
let hostErrorsInstalled = false;

function installHostErrors(): void {
  if (hostErrorsInstalled) return;
  hostErrorsInstalled = true;
  const ordinary = Function.prototype[Symbol.hasInstance];
  const hasInstance = {
    [Symbol.hasInstance](this: { prototype: unknown }, value: unknown): boolean {
      if (ordinary.call(this, value)) return true;
      if (value === null || (typeof value !== "object" && typeof value !== "function"))
        return false;
      for (let proto = Object.getPrototypeOf(value); proto !== null;) {
        const host = hostPrototypeOf.get(proto);
        if (host !== undefined) return host === this.prototype || ordinary.call(this, host);
        proto = Object.getPrototypeOf(proto);
      }
      return false;
    }
  }[Symbol.hasInstance];
  Object.defineProperty(Error, Symbol.hasInstance, { configurable: true, value: hasInstance });
}

export const contextGlobal = (context: Context) =>
  runInContext("this", context) as typeof globalThis;
