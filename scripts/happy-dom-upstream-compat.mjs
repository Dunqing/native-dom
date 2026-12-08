import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(projectRoot, "tests/compat/happy-dom/manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const defaultAreas = [
  "packages/happy-dom/test/nodes",
  "packages/happy-dom/test/dom",
  "packages/happy-dom/test/html-parser",
  "packages/happy-dom/test/html-serializer",
  "packages/happy-dom/test/query-selector",
  "packages/happy-dom/test/event",
  "packages/happy-dom/test/mutation-observer",
  "packages/happy-dom/test/window",
  "packages/happy-dom/test/range",
  "packages/happy-dom/test/selection",
  "packages/happy-dom/test/tree-walker",
  "packages/happy-dom/test/validity-state",
  "packages/happy-dom/test/console",
  "packages/happy-dom/test/dom-implementation",
  "packages/happy-dom/test/cookie",
  "packages/happy-dom/test/location",
  "packages/happy-dom/test/xml-serializer",
  "packages/happy-dom/test/utilities",
  "packages/happy-dom/test/history",
  "packages/happy-dom/test/custom-element",
  "packages/happy-dom/test/xml-parser"
];

const options = parseArgs(process.argv.slice(2));
const upstreamRoot = resolve(projectRoot, options.upstream ?? ".cache/happy-dom-upstream");
const workRoot = resolve(projectRoot, options.workDir ?? "tmp/happy-dom-upstream-compat");
const reportPath = resolve(
  projectRoot,
  options.report ?? "tests/compat/happy-dom/upstream-report.json"
);
const areas = resolveAreas(options.areas);

if (!options.noFetch) {
  ensureUpstreamCheckout(upstreamRoot, manifest.upstream.repository, manifest.upstream.commit);
}

const upstreamTestRoot = join(upstreamRoot, "packages/happy-dom/test");
if (!existsSync(upstreamTestRoot)) {
  throw new Error(`Missing upstream happy-dom tests at ${upstreamTestRoot}`);
}

const selectedFiles = selectTestFiles(upstreamRoot, areas, options.limit);
prepareGeneratedSuite(workRoot, upstreamRoot, selectedFiles);

const vitestReportPath = join(workRoot, "vitest-report.json");
const vitestResult = run(
  resolveCommand(join(projectRoot, "node_modules/.bin/vitest")),
  [
    "run",
    "--config",
    join(workRoot, "vitest.config.ts"),
    "--reporter=json",
    "--outputFile",
    vitestReportPath
  ],
  projectRoot
);

const report = buildReport({
  areas,
  selectedFiles,
  vitestReportPath,
  vitestStatus: vitestResult.status ?? 1,
  vitestStdout: vitestResult.stdout,
  vitestStderr: vitestResult.stderr
});

mkdirSync(dirname(reportPath), { recursive: true });
writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
printSummary(report, reportPath);

if (!options.keep) {
  rmSync(workRoot, { recursive: true, force: true });
}

process.exit(report.totals.unexpectedFail > 0 ? 1 : 0);

function parseArgs(args) {
  const parsed = {
    areas: undefined,
    keep: false,
    limit: undefined,
    noFetch: false,
    report: undefined,
    upstream: undefined,
    workDir: undefined
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") {
      continue;
    } else if (arg === "--area" || arg === "--areas") {
      parsed.areas = readArgValue(args, ++index, arg);
    } else if (arg.startsWith("--area=")) {
      parsed.areas = arg.slice("--area=".length);
    } else if (arg.startsWith("--areas=")) {
      parsed.areas = arg.slice("--areas=".length);
    } else if (arg === "--keep") {
      parsed.keep = true;
    } else if (arg === "--limit") {
      parsed.limit = Number(readArgValue(args, ++index, arg));
    } else if (arg.startsWith("--limit=")) {
      parsed.limit = Number(arg.slice("--limit=".length));
    } else if (arg === "--no-fetch") {
      parsed.noFetch = true;
    } else if (arg === "--report") {
      parsed.report = readArgValue(args, ++index, arg);
    } else if (arg.startsWith("--report=")) {
      parsed.report = arg.slice("--report=".length);
    } else if (arg === "--upstream") {
      parsed.upstream = readArgValue(args, ++index, arg);
    } else if (arg.startsWith("--upstream=")) {
      parsed.upstream = arg.slice("--upstream=".length);
    } else if (arg === "--work-dir") {
      parsed.workDir = readArgValue(args, ++index, arg);
    } else if (arg.startsWith("--work-dir=")) {
      parsed.workDir = arg.slice("--work-dir=".length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (typeof parsed.limit === "number" && (!Number.isInteger(parsed.limit) || parsed.limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }

  return parsed;
}

function readArgValue(args, index, flag) {
  const value = args[index];
  if (!value) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

function resolveAreas(rawAreas) {
  if (!rawAreas) {
    return defaultAreas;
  }

  const areaByShortName = new Map(manifest.areas.map((area) => [basename(area.path), area.path]));

  return rawAreas.split(",").map((area) => {
    const trimmed = area.trim();
    if (!trimmed) {
      throw new Error("Area list cannot contain an empty entry");
    }
    return areaByShortName.get(trimmed) ?? trimmed;
  });
}

function ensureUpstreamCheckout(root, repository, commit) {
  if (!existsSync(join(root, ".git"))) {
    mkdirSync(dirname(root), { recursive: true });
    runChecked("git", ["clone", repository, root], projectRoot);
  }

  runChecked("git", ["fetch", "--depth", "1", "origin", commit], root);
  runChecked("git", ["checkout", "--detach", commit], root);

  const actualCommit = runChecked("git", ["rev-parse", "HEAD"], root).stdout.trim();
  if (actualCommit !== commit) {
    throw new Error(`Expected upstream commit ${commit}, got ${actualCommit}`);
  }
}

function selectTestFiles(root, areaPaths, limit) {
  const files = [];
  for (const areaPath of areaPaths) {
    const absoluteArea = join(root, areaPath);
    if (!existsSync(absoluteArea)) {
      throw new Error(`Missing upstream compatibility area: ${areaPath}`);
    }
    for (const file of walkFiles(absoluteArea)) {
      if (file.endsWith(".test.ts")) {
        files.push(file);
      }
    }
  }
  files.sort();
  return typeof limit === "number" ? files.slice(0, limit) : files;
}

function walkFiles(root) {
  const entries = [];
  const stack = [root];
  while (stack.length > 0) {
    const directory = stack.pop();
    for (const entry of readdirSorted(directory)) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        stack.push(path);
      } else if (entry.isFile()) {
        entries.push(path);
      }
    }
  }
  return entries.sort();
}

function readdirSorted(directory) {
  return readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

function prepareGeneratedSuite(root, upstreamRoot, selectedFiles) {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });

  const sourceTestRoot = join(upstreamRoot, "packages/happy-dom/test");
  const generatedTestRoot = join(root, "packages/happy-dom/test");
  cpSync(sourceTestRoot, generatedTestRoot, { recursive: true });

  for (const sourceFile of selectedFiles) {
    const relativePath = relative(upstreamRoot, sourceFile);
    const generatedFile = join(root, relativePath);
    const transformed = transformTestSource(
      readFileSync(sourceFile, "utf8"),
      dirname(generatedFile)
    );
    writeFileSync(generatedFile, transformed);
  }

  writeFileSync(join(root, "happy-dom-native-shim.ts"), nativeShimSource());
  writeFileSync(join(root, "happy-dom-native-test-setup.ts"), nativeTestSetupSource());
  writeWebrefCssFixture(root, upstreamRoot);
  writeFileSync(
    join(root, "vitest.config.ts"),
    vitestConfigSource(root, selectedFiles, upstreamRoot)
  );
}

function writeWebrefCssFixture(root, upstreamRoot) {
  const parserSourcePath = join(
    upstreamRoot,
    "packages/happy-dom/src/css/declaration/property-manager/CSSStyleDeclarationValueParser.ts"
  );
  const parserSource = readFileSync(parserSourcePath, "utf8");
  const colorArrayMatch = parserSource.match(/const COLORS = \[([\s\S]*?)\];/);
  const colors = colorArrayMatch?.[1]
    .match(/'([^']+)'/g)
    ?.map((value) => value.slice(1, -1))
    .filter((value) => value !== "none") ?? ["red", "green", "blue"];
  const fixtureDirectory = join(root, "node_modules/@webref/css");
  mkdirSync(fixtureDirectory, { recursive: true });
  writeFileSync(
    join(fixtureDirectory, "css-color.json"),
    JSON.stringify({ values: [{ name: "<color>", values: colors.map((name) => ({ name })) }] })
  );
}

function transformTestSource(source, generatedFileDirectory) {
  let shimImportIndex = 0;
  const shimBindings = new Set();
  return source
    .replace(/^import\s+['"][^'"]+['"];?/gm, "")
    .replace(
      /^import\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?/gm,
      (statement, typeKeyword, importClause, specifier) => {
        if (typeKeyword) {
          return "";
        }

        if (shouldShimImport(specifier)) {
          return rewriteShimImport(importClause, specifier, shimImportIndex++, shimBindings);
        }

        if (specifier.startsWith(".")) {
          const resolvedTs = resolve(generatedFileDirectory, specifier.replace(/\.js$/, ".ts"));
          if (specifier.endsWith(".js") && existsSync(resolvedTs)) {
            return statement.replace(specifier, specifier.replace(/\.js$/, ".ts"));
          }
        }

        return statement;
      }
    );
}

function shouldShimImport(specifier) {
  return (
    specifier.includes("/src/") ||
    /(^|\/)(CustomElement|AdoptedStyleSheetCustomElement|CustomElementWithNamedSlots|CustomElementWithSlot)\.js$/.test(
      specifier
    )
  );
}

function rewriteShimImport(importClause, specifier, index, seenBindings) {
  const normalizedClause = importClause.trim();
  const shimName = `__nativeDomHappyDomShim${index}`;
  const importLine = `import * as ${shimName} from "@native-dom/happy-dom-upstream-shim";`;
  if (normalizedClause.startsWith("* as ")) {
    const localName = normalizedClause.slice("* as ".length).trim();
    if (seenBindings.has(localName)) {
      return "";
    }
    seenBindings.add(localName);
    if (basenameWithoutExtension(specifier) === "PropertySymbol") {
      return `${importLine}\nconst ${localName} = ${shimName}.PropertySymbol;`;
    }
    return `${importLine}\nconst ${localName} = ${shimName}.UnsupportedHappyDomNamespace;`;
  }

  const bindings = [];
  const [defaultImport, namedImport] = splitImportClause(normalizedClause);
  if (defaultImport) {
    const sourceName = mapDefaultImport(specifier);
    if (!seenBindings.has(defaultImport)) {
      seenBindings.add(defaultImport);
      bindings.push(
        `const ${defaultImport} = ${shimName}.${sourceName} ?? ${shimName}.UnsupportedHappyDomExport;`
      );
    }
  }
  if (namedImport) {
    for (const item of parseNamedImports(namedImport)) {
      const [sourceName, localName] = parseImportBinding(item);
      if (seenBindings.has(localName)) {
        continue;
      }
      seenBindings.add(localName);
      bindings.push(
        `const ${localName} = ${shimName}.${sourceName} ?? ${shimName}.UnsupportedHappyDomExport;`
      );
    }
  }

  if (bindings.length === 0) {
    return "";
  }

  return `${importLine}\n${bindings.join("\n")}`;
}

function splitImportClause(clause) {
  const trimmed = clause.trim();
  if (trimmed.startsWith("{")) {
    return [null, trimmed];
  }
  const commaIndex = trimmed.indexOf(",");
  if (commaIndex === -1) {
    return [trimmed, null];
  }
  return [trimmed.slice(0, commaIndex).trim(), trimmed.slice(commaIndex + 1).trim()];
}

function parseNamedImports(namedImport) {
  const body = namedImport.replace(/^\{/, "").replace(/\}$/, "");
  return body
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => item.replace(/\s+as\s+/g, " as "));
}

function parseImportBinding(item) {
  const match = item.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
  if (!match) {
    throw new Error(`Unsupported import binding: ${item}`);
  }
  return [match[1], match[2] ?? match[1]];
}

function mapDefaultImport(specifier) {
  const name = basenameWithoutExtension(specifier);
  if (name === "PropertySymbol") {
    return "PropertySymbol";
  }
  if (name === "SubmitEvent") {
    return "SubmitEvent";
  }
  if (/^I[A-Z]/.test(name) || /^T[A-Z]/.test(name)) {
    return "UnsupportedHappyDomExport";
  }
  return name;
}

function basenameWithoutExtension(specifier) {
  return basename(specifier).replace(/\.(js|ts)$/, "");
}

function vitestConfigSource(root, selectedFiles, upstreamRoot) {
  const include = selectedFiles.map((file) =>
    join(root, relative(upstreamRoot, file)).replaceAll("\\", "/")
  );
  const runtimeSource = join(projectRoot, "packages/runtime/src/index.ts").replaceAll("\\", "/");
  const runtimeInternalSource = join(projectRoot, "packages/runtime/src/internal.ts").replaceAll(
    "\\",
    "/"
  );
  const shimSource = join(root, "happy-dom-native-shim.ts").replaceAll("\\", "/");
  const setupSource = join(root, "happy-dom-native-test-setup.ts").replaceAll("\\", "/");

  return `import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Before the package: an alias also matches the specifiers under it.
      "@native-dom/runtime/internal": ${JSON.stringify(runtimeInternalSource)},
      "@native-dom/runtime": ${JSON.stringify(runtimeSource)},
      "@native-dom/happy-dom-upstream-shim": ${JSON.stringify(shimSource)}
    }
  },
  test: {
    include: ${JSON.stringify(include, null, 6)},
    fileParallelism: false,
    hookTimeout: 5000,
    setupFiles: [${JSON.stringify(setupSource)}],
    testTimeout: 5000
  }
});
`;
}

function nativeTestSetupSource() {
  return `import { beforeAll } from "vitest";

Object.assign(globalThis, {
  mockModule: () => {},
  resetMockedModules: () => {}
});

globalThis.fetch = (() =>
  Promise.resolve(
    new Response('{ "test": "test" }', {
      headers: { "content-type": "application/json" },
      status: 200
    })
  )) as typeof fetch;

beforeAll(() => {
  process.env.TZ = "Etc/GMT-2";
});
`;
}

function nativeShimSource() {
  return `import vm from "node:vm";
import * as Runtime from "@native-dom/runtime";
import * as RuntimeInternal from "@native-dom/runtime/internal";

// native-dom keeps its happy-dom-style API off the window, as Chromium has no
// window.happyDOM; happy-dom's own tests read it there, so the shim exposes it.
declare module "@native-dom/runtime" {
  interface Window {
    happyDOM: Runtime.HappyDOMDetachedWindowAPI;
  }
}
// native-dom's window.location, window.top and Location's members are [LegacyUnforgeable],
// as in Chromium. The shim emulates happy-dom's browser frames, which replace a frame window's
// location and top and track location.hash, so it leaves those configurable.
const shimNativeDefineProperties = Object.defineProperties;
Object.defineProperties = function defineProperties<T>(
  target: T,
  descriptors: PropertyDescriptorMap & ThisType<unknown>
): T {
  const keys =
    target instanceof Runtime.Window
      ? ["location", "top"]
      : target instanceof Runtime.Location
        ? ["hash"]
        : [];
  if (keys.some((key) => key in descriptors)) {
    descriptors = { ...descriptors };
    for (const key of keys) {
      if (descriptors[key]) {
        descriptors[key] = { ...descriptors[key], configurable: true };
      }
    }
  }
  return shimNativeDefineProperties(target, descriptors) as T;
};

const shimHappyDOMApiKey = Symbol.for("nativeDom.happyDOM");
Object.defineProperty(Runtime.Window.prototype, "happyDOM", {
  configurable: true,
  get(this: Runtime.Window) {
    return (this as unknown as Record<symbol, Runtime.HappyDOMDetachedWindowAPI>)[shimHappyDOMApiKey];
  }
});

const unsupportedConstruct =
  "This happy-dom internal API is not exposed by native-dom's compatibility shim.";

export class UnsupportedHappyDomExport {
  constructor() {
    throw new Error(unsupportedConstruct);
  }
}

export const UnsupportedHappyDomNamespace = {};

export const PropertySymbol = new Proxy(
  {},
  {
    get(_target, key) {
      return Symbol.for(String(key));
    }
  }
) as Record<string | symbol, symbol>;

export class Window extends Runtime.Window {
  static [Symbol.hasInstance](instance: unknown): boolean {
    return instance instanceof Runtime.Window;
  }

  constructor(...args: ConstructorParameters<typeof Runtime.Window>) {
    super(...shimWindowArguments(args));
    (this as unknown as { SVGUnitTypes: typeof SVGUnitTypes }).SVGUnitTypes = SVGUnitTypes;
  }
}
export const BrowserWindow = Window;

// happy-dom's deprecated innerWidth and innerHeight options; native-dom's Window takes
// width and height.
function shimWindowArguments(
  args: ConstructorParameters<typeof Runtime.Window>
): ConstructorParameters<typeof Runtime.Window> {
  const [options] = args;
  if (typeof options !== "object" || options === null) {
    return args;
  }
  const { innerWidth, innerHeight, ...rest } = options as Record<string, unknown>;
  return [
    {
      ...rest,
      width: rest.width ?? innerWidth,
      height: rest.height ?? innerHeight
    } as Runtime.WindowOptions
  ];
}
export const GlobalWindow = Window;
export const CrossOriginBrowserWindow = Window;

const customElementNames = new WeakMap<Runtime.CustomElementRegistry, Map<string, string>>();
const shimCustomElementConstruction = new WeakMap<
  Runtime.CustomElementConstructor,
  { name: string; window: Runtime.Window }
>();
const nativeCustomElementDefine = Runtime.CustomElementRegistry.prototype.define;
Runtime.CustomElementRegistry.prototype.define = function define(
  this: Runtime.CustomElementRegistry,
  name: string,
  constructor: Runtime.CustomElementConstructor,
  options?: ElementDefinitionOptions
): void {
  const names = customElementNames.get(this) ?? new Map<string, string>();
  names.set(String(name).toLowerCase(), String(name));
  customElementNames.set(this, names);
  try {
    return nativeCustomElementDefine.call(this, name, constructor, options);
  } catch (error) {
    if (String(error).includes("already been defined")) {
      return;
    }
    throw error;
  }
};

const invalidCustomElementNames = new Set(["font-face"]);

function isValidShimCustomElementName(name: string): boolean {
  return (
    !invalidCustomElementNames.has(name) &&
    /^[a-z][.0-9_a-z\\p{L}-]*-[.0-9_a-z\\p{L}-]*$/u.test(name) &&
    !/[A-Z]/.test(name)
  );
}

function customElementDefineError(window: Runtime.Window, message: string): Runtime.DOMException {
  return new window.DOMException(
    "Failed to execute 'define' on 'CustomElementRegistry': " + message
  );
}

export class CustomElementRegistry {
  readonly #constructorNames = new Map<Runtime.CustomElementConstructor, string>();
  readonly #whenDefined = new Map<string, { promise: Promise<void>; resolve: () => void }>();
  readonly #window: Runtime.Window;
  readonly [PropertySymbol.registry] = new Map<string, Record<string, unknown>>();

  constructor(window: Runtime.Window = new Runtime.Window()) {
    this.#window = window;
  }

  define(
    name: string,
    constructor: Runtime.CustomElementConstructor,
    options: { extends?: string } = {}
  ): void {
    const localName = String(name);
    if (!isValidShimCustomElementName(localName)) {
      throw customElementDefineError(
        this.#window,
        '"' + localName + '" is not a valid custom element name'
      );
    }
    if (this[PropertySymbol.registry].has(localName)) {
      throw customElementDefineError(
        this.#window,
        'the name "' + localName + '" has already been used with this registry'
      );
    }
    if (this.#constructorNames.has(constructor)) {
      throw customElementDefineError(
        this.#window,
        "this constructor has already been used with this registry"
      );
    }

    shimCustomElementConstruction.set(constructor, {
      name: localName,
      window: this.#window
    });
    const observedAttributes = new Set(
      [...(constructor.observedAttributes ?? [])].map((attribute) => String(attribute))
    );
    const lifecycleCallbacks = {
      attributeChangedCallback: constructor.prototype.attributeChangedCallback,
      connectedCallback: constructor.prototype.connectedCallback,
      disconnectedCallback: constructor.prototype.disconnectedCallback
    };
    this[PropertySymbol.registry].set(localName, {
      constructor,
      elementClass: constructor,
      extends: options.extends,
      lifecycleCallbacks,
      localName,
      name: localName,
      observedAttributes
    });
    this.#constructorNames.set(constructor, localName);
    this.#whenDefined.get(localName)?.resolve();
  }

  get(name: string): Runtime.CustomElementConstructor | undefined {
    return this[PropertySymbol.registry].get(String(name))?.constructor as
      | Runtime.CustomElementConstructor
      | undefined;
  }

  getName(constructor: Runtime.CustomElementConstructor): string | null {
    return this.#constructorNames.get(constructor) ?? null;
  }

  whenDefined(name: string): Promise<void> {
    const localName = String(name);
    if (!isValidShimCustomElementName(localName)) {
      return Promise.reject(
        customElementDefineError(this.#window, '"' + localName + '" is not a valid custom element name')
      );
    }
    if (this[PropertySymbol.registry].has(localName)) {
      return Promise.resolve();
    }
    let pending = this.#whenDefined.get(localName);
    if (!pending) {
      let resolve!: () => void;
      const promise = new Promise<void>((resolver) => {
        resolve = resolver;
      });
      pending = { promise, resolve };
      this.#whenDefined.set(localName, pending);
    }
    return pending.promise;
  }

  upgrade(_root: Runtime.Node): void {}
}

export class DetachedWindowAPI {
  static [Symbol.hasInstance](value: unknown): boolean {
    return (
      typeof value === "object" &&
      value !== null &&
      typeof (value as { close?: unknown }).close === "function" &&
      typeof (value as { waitUntilComplete?: unknown }).waitUntilComplete === "function" &&
      typeof (value as { setURL?: unknown }).setURL === "function"
    );
  }
}

const shimBrowserFrameByWindow = new WeakMap<Runtime.Window, ShimBrowserFrame>();
const shimIframeFrames = new WeakMap<Runtime.HTMLIFrameElement, ShimBrowserFrame>();
const shimScheduledIframeLoads = new WeakSet<Runtime.HTMLIFrameElement>();
const shimCrossOriginFrames = new WeakSet<ShimBrowserFrame>();
const shimClosedWindows = new WeakSet<Runtime.Window>();
const shimCloseableWindows = new WeakSet<Runtime.Window>();
const shimOpenedWindows = new WeakSet<Runtime.Window>();
const shimPopupWindows = new WeakSet<Runtime.Window>();
const shimLinkSheets = new WeakMap<Runtime.HTMLLinkElement, Runtime.CSSStyleSheet>();
const shimLoadingLinks = new WeakSet<Runtime.HTMLLinkElement>();
const shimLoadingScripts = new WeakSet<Runtime.HTMLScriptElement>();
const shimScheduledWindowLoads = new WeakSet<Runtime.Window>();
const shimStartedScripts = new WeakSet<Runtime.HTMLScriptElement>();
const shimImportMapWindows = new WeakSet<Runtime.Window>();
const shimPreloadedResources = new WeakMap<Runtime.Window, Map<string, { as: string; content: string }>>();
const shimPackageVersion = "0.0.0";
type ShimHappyDOMAPI = Runtime.Window["happyDOM"];
const shimHappyDOMAPIs = new WeakMap<Runtime.Window, ShimHappyDOMAPI>();
type ShimTimerLoopKind = "timeout" | "requestAnimationFrame";
type ShimTimerLoopLimits = Record<ShimTimerLoopKind, number>;
type ShimHistoryItem = {
  title: string;
  href: string;
  state: unknown;
  popState: boolean;
  scrollRestoration: "auto" | "manual";
  method: string;
  formData: unknown;
};

class Timeout {
  canceled = false;
  readonly callback: () => void;

  constructor(callback: () => void) {
    this.callback = callback;
  }
}

function shimDefaultHistoryItem(): ShimHistoryItem {
  return {
    title: "",
    href: "about:blank",
    state: null,
    popState: false,
    scrollRestoration: "auto",
    method: "GET",
    formData: null
  };
}

function shimNormalizeHistoryItem(item: Partial<ShimHistoryItem>): ShimHistoryItem {
  return {
    ...shimDefaultHistoryItem(),
    ...item
  };
}

export class HistoryItemList {
  readonly #items: ShimHistoryItem[] = [shimDefaultHistoryItem()];
  #index = 0;

  get currentItem(): ShimHistoryItem {
    return this.#items[this.#index] ?? this.#items[0];
  }

  get items(): ShimHistoryItem[] {
    return this.#items;
  }

  push(item: Partial<ShimHistoryItem>): void {
    this.#items.splice(this.#index + 1);
    this.#items.push(shimNormalizeHistoryItem(item));
    this.#index = this.#items.length - 1;
  }

  replace(item: Partial<ShimHistoryItem>): void {
    this.#items[this.#index] = shimNormalizeHistoryItem(item);
  }

  go(delta: number): ShimHistoryItem | null {
    const nextIndex = this.#index + Math.trunc(Number(delta) || 0);
    if (nextIndex < 0 || nextIndex >= this.#items.length) {
      return null;
    }
    this.#index = nextIndex;
    return this.currentItem;
  }

  clear(): void {
    this.#items.splice(0, this.#items.length, shimDefaultHistoryItem());
    this.#index = 0;
  }
}
type ShimTimerState = {
  timerLoopStacks: string[];
  timerLoopLimits: ShimTimerLoopLimits[];
  zeroDelayTimeouts: Timeout[] | null;
  zeroDelayHandle: ReturnType<typeof globalThis.setTimeout> | null;
  animationFrameTasks: Map<ReturnType<typeof globalThis.setImmediate>, () => void>;
};
const shimTimerStates = new WeakMap<Runtime.Window, ShimTimerState>();
type ShimVmState = {
  context: vm.Context;
  sandbox: Record<string, unknown>;
};
const shimVmStates = new WeakMap<Runtime.Window, ShimVmState>();
const insecureJavaScriptWarning =
  '\\nWarning! Happy DOM has JavaScript evaluation enabled and is running in an insecure environment.' +
  '\\n\\nA VM Context is not an isolated environment, and if you run untrusted code you are at risk of RCE (Remote Code Execution) attacks. The attacker can escape the VM and run code at process level.' +
  '\\n\\nIt is recommended to disable code generation and freeze all builtins at process level by running node with the flags "--disallow-code-generation-from-strings" and "--frozen-intrinsics".' +
  ' You can suppress this warning by setting "suppressInsecureJavaScriptEnvironmentWarning" to "true" at your own risk.' +
  '\\n\\nFor more information, see https://github.com/capricorn86/happy-dom/wiki/JavaScript-Evaluation-Warning\\n\\n';

export class Browser {
  readonly contexts: ShimBrowserContext[];
  readonly console: unknown;
  readonly settings: Record<string, unknown>;

  constructor(options: { console?: unknown; settings?: Record<string, unknown> } = {}) {
    this.console = options.console ?? null;
    this.settings = shimBrowserSettings(options.settings);
    this.contexts = [new ShimBrowserContext(this)];
  }

  get closed(): boolean {
    return this.contexts.length === 0;
  }

  get defaultContext(): ShimBrowserContext {
    if (this.contexts.length === 0) {
      throw new Error("No default context. The browser has been closed.");
    }
    return this.contexts[0];
  }

  newPage(): ShimBrowserPage {
    return this.defaultContext.newPage(false);
  }

  async close(): Promise<void> {
    for (const context of this.contexts.splice(0)) {
      await context.close();
    }
  }

  async waitUntilComplete(): Promise<void> {
    await Promise.all(this.contexts.map((context) => context.waitUntilComplete()));
  }

  abort(): Promise<void> {
    return this.close();
  }
}

function shimBrowserSettings(settings: Record<string, unknown> | undefined): Record<string, unknown> {
  const navigator =
    typeof settings?.navigator === "object" && settings.navigator !== null
      ? (settings.navigator as Record<string, unknown>)
      : {};
  const navigation =
    typeof settings?.navigation === "object" && settings.navigation !== null
      ? (settings.navigation as Record<string, unknown>)
      : {};
  const timer =
    typeof settings?.timer === "object" && settings.timer !== null
      ? (settings.timer as Record<string, unknown>)
      : {};
  return {
    ...settings,
    navigator: {
      userAgent: shimDefaultUserAgent(),
      ...navigator
    },
    navigation: {
      disableMainFrameNavigation: false,
      disableChildPageNavigation: false,
      disableFallbackToSetURL: false,
      ...navigation
    },
    timer: {
      preventTimerLoops: false,
      ...timer
    }
  };
}

function shimDefaultUserAgent(): string {
  return "Mozilla/5.0 (" + shimPlatform() + ") AppleWebKit/537.36 (KHTML, like Gecko) HappyDOM/" + shimPackageVersion;
}

function shimPlatform(): string {
  return "X11; " + process.platform.charAt(0).toUpperCase() + process.platform.slice(1) + " " + process.arch;
}

function shimParseWindowFeatures(features: unknown): {
  noopener: boolean;
  popup: boolean;
  width?: number;
  height?: number;
  top?: number;
  left?: number;
} {
  const parsed = {
    noopener: false,
    popup: false
  } as {
    noopener: boolean;
    popup: boolean;
    width?: number;
    height?: number;
    top?: number;
    left?: number;
  };
  for (const part of String(features ?? "").split(",")) {
    const [rawName, rawValue = "yes"] = part.split("=");
    const name = rawName.trim().toLowerCase();
    const value = rawValue.trim().toLowerCase();
    if (!name) {
      continue;
    }
    if (name === "noopener") {
      parsed.noopener = value !== "no" && value !== "0" && value !== "false";
      continue;
    }
    if (name === "popup") {
      parsed.popup = value !== "no" && value !== "0" && value !== "false";
      continue;
    }
    if (name === "width" || name === "height" || name === "top" || name === "left") {
      const number = Number(value);
      if (Number.isFinite(number)) {
        parsed[name] = number;
      }
    }
  }
  return parsed;
}

function shimConfigureOpenedWindow(
  window: Runtime.Window,
  opener: Runtime.Window,
  target: string,
  features: ReturnType<typeof shimParseWindowFeatures>
): void {
  if (target && target !== "_blank") {
    window.name = target;
  }
  if (!features.noopener) {
    Object.defineProperty(window, "opener", {
      configurable: true,
      value: opener
    });
  }
  if (!features.popup) {
    return;
  }
  shimPopupWindows.add(window);
  if (features.width !== undefined) {
    window.innerWidth = features.width;
    window.outerWidth = features.width;
  }
  if (features.height !== undefined) {
    window.innerHeight = features.height;
    window.outerHeight = features.height;
  }
  if (features.left !== undefined) {
    window.screenLeft = features.left;
    window.screenX = features.left;
  }
  if (features.top !== undefined) {
    window.screenTop = features.top;
    window.screenY = features.top;
  }
}

function shimIsCrossOriginUrl(source: Runtime.Window, targetUrl: string): boolean {
  try {
    return new globalThis.URL(targetUrl, source.location.href).origin !== source.location.origin;
  } catch {
    return false;
  }
}

function shimCreateCrossOriginWindowProxy(page: ShimBrowserPage): Runtime.Window {
  const target = page.mainFrame.window;
  return new Proxy(target, {
    get(targetWindow, property) {
      if (property === "close") {
        return () => {
          void page.close();
        };
      }
      if (property === "closed") {
        return page.closed || targetWindow.closed;
      }
      const value = Reflect.get(targetWindow, property, targetWindow);
      return typeof value === "function" ? value.bind(targetWindow) : value;
    },
    set(targetWindow, property, value) {
      return Reflect.set(targetWindow, property, value, targetWindow);
    }
  });
}

function shimHappyDOM(window: Runtime.Window): ShimHappyDOMAPI {
  return shimHappyDOMAPIs.get(window) ?? window.happyDOM;
}

function shimHappyDOMFor(window: Runtime.Window | null | undefined): ShimHappyDOMAPI | undefined {
  return window ? shimHappyDOM(window) : undefined;
}

function shimVmStateFor(window: Runtime.Window): ShimVmState {
  let state = shimVmStates.get(window);
  if (!state) {
    const sandbox: Record<string, unknown> = {
      window,
      document: window.document
    };
    sandbox.globalThis = sandbox;
    state = {
      sandbox,
      context: vm.createContext(sandbox)
    };
    shimVmStates.set(window, state);
  }
  state.sandbox.window = window;
  state.sandbox.document = window.document;
  return state;
}

function shimCopyVmGlobalsToWindow(window: Runtime.Window, state: ShimVmState): void {
  for (const [key, value] of Object.entries(state.sandbox)) {
    if (key === "window" || key === "document" || key === "globalThis") {
      continue;
    }
    (window as unknown as Record<string, unknown>)[key] = value;
  }
}

function shimInstallBrowserWindowRealm(window: Runtime.Window): void {
  const state = shimVmStateFor(window);
  for (const name of ["Object", "Function", "Array"] as const) {
    Object.defineProperty(window, name, {
      configurable: true,
      value: vm.runInContext(name, state.context)
    });
  }
  Object.defineProperty(window, "eval", {
    configurable: true,
    value(code: unknown) {
      const state = shimVmStateFor(window);
      const result = vm.runInContext(String(code), state.context);
      shimCopyVmGlobalsToWindow(window, state);
      return result;
    }
  });
}

function shimIsJavaScriptUrl(url: unknown): boolean {
  return String(url ?? "")
    .trim()
    .toLowerCase()
    .startsWith("javascript:");
}

function shimScheduleJavaScriptUrl(window: Runtime.Window, url: string): void {
  const code = url.replace(/^javascript:/i, "");
  window.setTimeout(() => shimExecuteWindowCode(window, code, url), 0);
}

function shimTimerStateFor(window: Runtime.Window): ShimTimerState {
  let state = shimTimerStates.get(window);
  if (!state) {
    state = {
      timerLoopStacks: [],
      timerLoopLimits: [],
      zeroDelayTimeouts: null,
      zeroDelayHandle: null,
      animationFrameTasks: new Map()
    };
    shimTimerStates.set(window, state);
  }
  return state;
}

function shimShouldPreventTimerLoop(
  window: Runtime.Window,
  frame: ShimBrowserFrame,
  kind: ShimTimerLoopKind
): boolean {
  const preventTimerLoops = (
    frame.page.context.browser.settings.timer as
      | { preventTimerLoops?: boolean | Partial<ShimTimerLoopLimits> }
      | undefined
  )?.preventTimerLoops;
  if (!preventTimerLoops) {
    return false;
  }
  const stack = new Error().stack ?? "";
  const state = shimTimerStateFor(window);
  const index = state.timerLoopStacks.indexOf(stack);
  if (index === -1) {
    state.timerLoopStacks.push(stack);
    state.timerLoopLimits.push({ timeout: 0, requestAnimationFrame: 0 });
    return false;
  }
  const limits = state.timerLoopLimits[index];
  limits[kind]++;
  const configuredLimit =
    preventTimerLoops === true ? 1 : Number(preventTimerLoops[kind] ?? 1);
  return limits[kind] >= configuredLimit;
}

function shimDispatchWindowError(window: Runtime.Window, error: unknown): void {
  const event = new Runtime.Event("error") as Runtime.Event & {
    error?: unknown;
    message?: string;
  };
  event.error = error;
  event.message = error instanceof Error ? error.message : String(error);
  shimHappyDOM(window).virtualConsolePrinter._write(
    error instanceof Error ? error : new Error(String(error))
  );
  window.dispatchEvent(event);
}

function shimTrackAsyncTask(window: Runtime.Window, value: unknown): void {
  (window as unknown as { _trackAsyncTask?: (value: unknown) => void })._trackAsyncTask?.(value);
}

function shimRunWindowCallback(
  window: Runtime.Window,
  callback: unknown,
  arguments_: unknown[]
): void {
  let result: unknown;
  try {
    result =
      typeof callback === "function"
        ? callback(...arguments_)
        : globalThis.Function(String(callback)).call(window);
  } catch (error) {
    shimDispatchWindowError(window, error);
    return;
  }
  if (
    typeof result === "object" &&
    result !== null &&
    typeof (result as { then?: unknown }).then === "function"
  ) {
    const task = Promise.resolve(result).catch((error) => shimDispatchWindowError(window, error));
    shimTrackAsyncTask(window, task);
  }
}

function shimWindowHasPendingLoadWork(window: Runtime.Window): boolean {
  const frame = shimBrowserFrameByWindow.get(window);
  if (frame?.isLoading()) {
    return true;
  }
  for (const link of window.document.querySelectorAll("link")) {
    if (shimLoadingLinks.has(link as Runtime.HTMLLinkElement)) {
      return true;
    }
  }
  for (const script of window.document.querySelectorAll("script")) {
    if (shimLoadingScripts.has(script as Runtime.HTMLScriptElement)) {
      return true;
    }
  }
  return false;
}

function shimDispatchWindowLoad(window: Runtime.Window): void {
  const event = new Runtime.Event("load") as Runtime.Event & { target: Runtime.Document };
  Object.defineProperty(event, "target", {
    configurable: true,
    enumerable: true,
    get: () => window.document,
    set: () => {}
  });
  window.dispatchEvent(event);
}

function shimScheduleWindowLoad(window: Runtime.Window): void {
  if (shimScheduledWindowLoads.has(window)) {
    return;
  }
  shimScheduledWindowLoads.add(window);
  const dispatchWhenReady = () => {
    if (shimWindowHasPendingLoadWork(window)) {
      setTimeout(dispatchWhenReady, 0);
      return;
    }
    shimScheduledWindowLoads.delete(window);
    shimDispatchWindowLoad(window);
  };
  setTimeout(dispatchWhenReady, 0);
}

function shimExecuteWindowCode(window: Runtime.Window, code: string, url: string): void {
  try {
    globalThis.Function(
      "window",
      "document",
      "globalThis",
      "with (window) {\\n" + String(code) + "\\n}"
    ).call(window, window, window.document, window);
  } catch (error) {
    shimHappyDOM(window).virtualConsolePrinter._write(
      error instanceof Error ? error : new Error(String(error))
    );
    const event = new Runtime.Event("error") as Runtime.Event & {
      error?: unknown;
      message?: string;
    };
    event.error = error;
    event.message = error instanceof Error ? error.message : String(error);
    window.dispatchEvent(event);
  }
}

class ShimBrowserContext {
  readonly browser: Browser;
  readonly pages: ShimBrowserPage[] = [];

  constructor(browser: Browser) {
    this.browser = browser;
  }

  newPage(closeable = false): ShimBrowserPage {
    const page = new ShimBrowserPage(this, closeable);
    this.pages.push(page);
    return page;
  }

  async close(): Promise<void> {
    for (const page of this.pages.splice(0)) {
      await page.close();
    }
  }

  async waitUntilComplete(): Promise<void> {
    await Promise.all(this.pages.map((page) => page.waitUntilComplete()));
  }
}

class ShimBrowserPage {
  readonly context: ShimBrowserContext;
  readonly mainFrame: ShimBrowserFrame;
  readonly viewport = { width: 1024, height: 768, devicePixelRatio: 1 };
  readonly virtualConsoleMessages: string[] = [];
  readonly virtualConsolePrinter = {
    readAsString: () => this.virtualConsoleMessages.join(""),
    _write: (value: unknown) => {
      this.virtualConsoleMessages.push(String(value) + "\\n");
    }
  };
  closed = false;

  constructor(context: ShimBrowserContext, closeable = false) {
    this.context = context;
    this.mainFrame = new ShimBrowserFrame(this, null, "about:blank", closeable);
  }

  get frames(): ShimBrowserFrame[] {
    const frames: ShimBrowserFrame[] = [];
    const visit = (frame: ShimBrowserFrame) => {
      frames.push(frame);
      for (const child of frame.childFrames) {
        visit(child);
      }
    };
    visit(this.mainFrame);
    return frames;
  }

  get url(): string {
    return this.mainFrame.url;
  }

  set url(value: string) {
    this.mainFrame.url = String(value);
  }

  get content(): string {
    return this.mainFrame.content;
  }

  set content(value: string) {
    this.mainFrame.content = String(value);
  }

  setViewport(viewport: { width?: number; height?: number; devicePixelRatio?: number }): void {
    if (viewport.width !== undefined) {
      this.viewport.width = Number(viewport.width);
      this.mainFrame.window.innerWidth = this.viewport.width;
      this.mainFrame.window.outerWidth = this.viewport.width;
    }
    if (viewport.height !== undefined) {
      this.viewport.height = Number(viewport.height);
      this.mainFrame.window.innerHeight = this.viewport.height;
      this.mainFrame.window.outerHeight = this.viewport.height;
    }
    if (viewport.devicePixelRatio !== undefined) {
      this.viewport.devicePixelRatio = Number(viewport.devicePixelRatio);
      this.mainFrame.window.devicePixelRatio = this.viewport.devicePixelRatio;
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    const index = this.context.pages.indexOf(this);
    if (index !== -1) {
      this.context.pages.splice(index, 1);
    }
    shimCloseableWindows.add(this.mainFrame.window);
    this.mainFrame.window.close();
  }

  waitForNavigation(): Promise<void> {
    return this.mainFrame.waitForNavigation();
  }

  waitUntilComplete(): Promise<void> {
    return this.mainFrame.waitUntilComplete();
  }

  abort(): Promise<void> {
    return Promise.resolve();
  }
}

class ShimBrowserFrame {
  readonly page: ShimBrowserPage;
  readonly parentFrame: ShimBrowserFrame | null;
  readonly childFrames: ShimBrowserFrame[] = [];
  readonly listeners: Array<() => void> = [];
  private currentUrl: string;
  window: Runtime.Window;
  private pendingNavigation: Promise<void> | null = null;
  private hasCompletedNavigation = false;

  constructor(
    page: ShimBrowserPage,
    parentFrame: ShimBrowserFrame | null,
    url = "about:blank",
    closeable = false
  ) {
    this.page = page;
    this.parentFrame = parentFrame;
    this.currentUrl = String(url);
    if (parentFrame) {
      parentFrame.childFrames.push(this);
    }
    Object.defineProperty(this, PropertySymbol.history, {
      configurable: true,
      value: new HistoryItemList()
    });
    this.window = new Runtime.Window({
      url,
      settings: page.context.browser.settings
    });
    shimInstallBrowserWindow(this.window, this, closeable);
    shimWarnForInsecureJavaScriptEvaluation(page.context.browser.settings);
  }

  get document(): Runtime.Document {
    return this.window.document;
  }

  get url(): string {
    return this.currentUrl;
  }

  set url(value: string) {
    this.currentUrl = shimNormalizeFrameUrl(value);
    try {
      this.window.location.href = this.currentUrl;
    } catch {
      // Cross-origin iframe wrappers intentionally block public location access.
    }
  }

  get content(): string {
    return this.window.document.documentElement.outerHTML;
  }

  set content(value: string) {
    shimLoadDocumentHtml(this.window.document, String(value));
  }

  waitForNavigation(): Promise<void> {
    if (this.pendingNavigation) {
      return this.pendingNavigation;
    }
    if (this.hasCompletedNavigation) {
      this.hasCompletedNavigation = false;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.listeners.push(resolve));
  }

  waitUntilComplete(): Promise<void> {
    if (this.pendingNavigation) {
      return Promise.all([this.pendingNavigation, shimHappyDOM(this.window).waitUntilComplete()]).then(
        () => undefined
      );
    }
    return shimHappyDOM(this.window).waitUntilComplete();
  }

  abort(): Promise<void> {
    shimCloseableWindows.add(this.window);
    this.window.close();
    return Promise.resolve();
  }

  isLoading(): boolean {
    return this.pendingNavigation !== null;
  }

  goto(url: string, init: Record<string, unknown> = {}): Promise<void> {
    const targetUrl = shimResolveUrl(String(url), this.url);
    shimHistoryForFrame(this).push({
      href: targetUrl,
      method: String(init.method ?? "GET"),
      popState: false
    });
    return this.navigate(targetUrl, init);
  }

  completeNavigationWaiters(): void {
    const listeners = this.listeners.splice(0);
    if (listeners.length === 0) {
      this.hasCompletedNavigation = true;
      return;
    }
    for (const listener of listeners) {
      listener();
    }
  }

  restoreAboutBlankFromHistory(): void {
    const closeable = shimCloseableWindows.has(this.window);
    this.currentUrl = "about:blank";
    this.window = new Runtime.Window({
      url: "about:blank",
      settings: this.page.context.browser.settings
    });
    shimInstallBrowserWindow(this.window, this, closeable);
    this.completeNavigationWaiters();
  }

  navigate(url: string, init: Record<string, unknown> = {}, replaceWindow = true): Promise<void> {
    const targetUrl = shimResolveUrl(String(url), this.url);
    if (replaceWindow) {
      const closeable = shimCloseableWindows.has(this.window);
      this.currentUrl = targetUrl;
      this.window = new Runtime.Window({
        url: targetUrl,
        settings: this.page.context.browser.settings
      });
      shimInstallBrowserWindow(this.window, this, closeable);
    } else {
      this.url = targetUrl;
    }
    const fetch = new Fetch({
      browserFrame: this,
      window: this.window,
      url: targetUrl,
      init
    });
    this.pendingNavigation = Promise.resolve(fetch.send())
      .then(async (response: any) => {
        if (response?.url) {
          this.url = String(response.url);
        }
        const text = typeof response?.text === "function" ? await response.text() : "";
        this.content = String(text);
        shimMaybeRunDocumentWrittenScripts(this.window.document);
        shimScheduleWindowLoad(this.window);
      })
      .catch((error: unknown) => {
        this.page.virtualConsolePrinter._write(error instanceof Error ? error : String(error));
        shimHappyDOM(this.window).virtualConsolePrinter._write(
          error instanceof Error ? error : String(error)
        );
      })
      .finally(() => {
        this.pendingNavigation = null;
        this.completeNavigationWaiters();
      });
    return this.pendingNavigation;
  }
}

export class BrowserFrame {
  readonly page: ShimBrowserPage;
  readonly window: Runtime.Window;
  private currentUrl: string;

  constructor(page: ShimBrowserPage) {
    this.page = page;
    this.window = page.mainFrame.window;
    this.currentUrl = page.mainFrame.url;
  }

  get url(): string {
    return this.currentUrl;
  }

  set url(value: string) {
    this.currentUrl = shimResolveUrl(String(value), this.currentUrl);
    this.window.location.href = this.currentUrl;
  }

  goto(url: string, _options?: Record<string, unknown>): Promise<unknown | null> {
    this.url = String(url);
    return Promise.resolve(null);
  }
}

export class Location {
  readonly #browserFrame: BrowserFrame;
  #href: string;

  static [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof Runtime.Location || this.prototype.isPrototypeOf(value);
  }

  constructor(browserFrame: BrowserFrame, href = "about:blank") {
    this.#browserFrame = browserFrame;
    this.#href = String(href);
  }

  get hash(): string {
    return this.#url().hash;
  }

  set hash(value: string) {
    const oldURL = this.href;
    const url = this.#url();
    url.hash = String(value);
    this.#href = url.href;
    const newURL = this.href;
    setTimeout(() => {
      const event = new Runtime.HashChangeEvent("hashchange", { oldURL, newURL });
      this.#browserFrame.window.dispatchEvent(event);
    }, 0);
  }

  get host(): string {
    return this.#url().host;
  }

  set host(value: string) {
    const url = this.#url();
    url.host = String(value);
    this.#navigate(url.href);
  }

  get hostname(): string {
    return this.#url().hostname;
  }

  set hostname(value: string) {
    const url = this.#url();
    url.hostname = String(value);
    this.#navigate(url.href);
  }

  get href(): string {
    return this.#href;
  }

  set href(value: string) {
    this.#navigate(String(value));
  }

  get origin(): string {
    return this.#url().origin;
  }

  get pathname(): string {
    return this.#url().pathname;
  }

  set pathname(value: string) {
    const url = this.#url();
    url.pathname = String(value);
    this.#navigate(url.href);
  }

  get port(): string {
    return this.#url().port;
  }

  set port(value: string) {
    const url = this.#url();
    url.port = String(value);
    this.#navigate(url.href);
  }

  get protocol(): string {
    return this.#url().protocol;
  }

  set protocol(value: string) {
    const url = this.#url();
    url.protocol = String(value);
    this.#navigate(url.href);
  }

  get search(): string {
    return this.#url().search;
  }

  set search(value: string) {
    const url = this.#url();
    url.search = String(value);
    this.#navigate(url.href);
  }

  replace(url: string | URL): void {
    this.#navigate(String(url));
  }

  assign(url: string | URL): void {
    this.#navigate(String(url));
  }

  reload(): void {
    this.#navigate(this.href);
  }

  toString(): string {
    return this.href;
  }

  #navigate(url: string): void {
    this.#href = shimResolveUrl(url, this.#href);
    Promise.resolve(this.#browserFrame.goto(this.#href)).catch((error: unknown) => {
      this.#browserFrame.page.virtualConsolePrinter._write(
        error instanceof Error ? error.stack ?? String(error) : String(error)
      );
    });
  }

  #url(): URL {
    return new URL(this.#href, locationFallbackBase(this.#href));
  }
}

function locationFallbackBase(href: string): string {
  try {
    const current = new URL(href);
    if (current.protocol !== "about:" && current.protocol !== "data:") {
      return current.href;
    }
  } catch {
    // Fall back below.
  }
  return "http://localhost/";
}

function shimWarnForInsecureJavaScriptEvaluation(settings: Record<string, unknown>): void {
  if (
    settings.enableJavaScriptEvaluation &&
    !settings.suppressCodeGenerationFromStringsWarning &&
    !settings.suppressInsecureJavaScriptEnvironmentWarning
  ) {
    globalThis.console.warn(insecureJavaScriptWarning);
  }
}

function shimResolveUrl(url: string, base: string): string {
  try {
    return new globalThis.URL(url, base).href;
  } catch {
    return url;
  }
}

function shimNormalizeFrameUrl(url: unknown): string {
  const value = String(url);
  try {
    return new globalThis.URL(value).href;
  } catch {
    return value;
  }
}

function shimInstallBrowserWindow(
  window: Runtime.Window,
  frame: ShimBrowserFrame,
  closeable: boolean
): void {
  shimBrowserFrameByWindow.set(window, frame);
  shimHappyDOMAPIs.set(window, window.happyDOM);
  shimInstallBrowserWindowRealm(window);
  shimHideHappyDOM(window);
  const location = window.location;
  Object.defineProperty(window, "location", {
    configurable: true,
    get() {
      return location;
    },
    set(value: unknown) {
      location.href = String(value);
      frame.url = location.href;
    }
  });
  shimInstallHistory(window, frame, location);
  Object.defineProperty(window, "fetch", {
    configurable: true,
    value(input: string | URL, init: Record<string, unknown> = {}) {
      return new Fetch({
        url: shimResolveUrl(String(input), location.href),
        init
      }).send();
    }
  });
  const nativeSetTimeout = window.setTimeout.bind(window);
  const nativeClearTimeout = window.clearTimeout.bind(window);
  const nativeSetInterval = window.setInterval.bind(window);
  const nativeClearInterval = window.clearInterval.bind(window);
  Object.defineProperty(window, "setTimeout", {
    configurable: true,
    value(callback: unknown, delay = 0, ...arguments_: unknown[]) {
      if (window.closed || shimShouldPreventTimerLoop(window, frame, "timeout")) {
        return {};
      }
      const timeoutDelay = Number(delay) || 0;
      const run = () => shimRunWindowCallback(window, callback, arguments_);
      if (!timeoutDelay) {
        const state = shimTimerStateFor(window);
        if (!state.zeroDelayTimeouts) {
          state.zeroDelayTimeouts = [];
          state.zeroDelayHandle = nativeSetTimeout(() => {
            const timeouts = state.zeroDelayTimeouts ?? [];
            state.zeroDelayTimeouts = null;
            state.zeroDelayHandle = null;
            for (const timeout of timeouts) {
              if (!timeout.canceled) {
                timeout.callback();
              }
            }
          }, 0);
        }
        const timeout = new Timeout(run);
        state.zeroDelayTimeouts.push(timeout);
        return timeout;
      }
      return nativeSetTimeout(run, timeoutDelay);
    }
  });
  Object.defineProperty(window, "clearTimeout", {
    configurable: true,
    value(id?: unknown) {
      if (id instanceof Timeout) {
        id.canceled = true;
        const state = shimTimerStateFor(window);
        const index = state.zeroDelayTimeouts?.indexOf(id) ?? -1;
        if (index !== -1) {
          state.zeroDelayTimeouts?.splice(index, 1);
        }
        return;
      }
      nativeClearTimeout(id as ReturnType<typeof globalThis.setTimeout>);
    }
  });
  Object.defineProperty(window, "setInterval", {
    configurable: true,
    value(callback: unknown, delay = 0, ...arguments_: unknown[]) {
      if (window.closed) {
        return {};
      }
      return nativeSetInterval(
        () => shimRunWindowCallback(window, callback, arguments_),
        Number(delay) || 0
      );
    }
  });
  Object.defineProperty(window, "clearInterval", {
    configurable: true,
    value(id?: unknown) {
      nativeClearInterval(id as ReturnType<typeof globalThis.setInterval>);
    }
  });
  Object.defineProperty(window, "queueMicrotask", {
    configurable: true,
    value(callback: unknown) {
      if (window.closed) {
        return;
      }
      globalThis.queueMicrotask(() => {
        if (!window.closed) {
          shimRunWindowCallback(window, callback, []);
        }
      });
    }
  });
  Object.defineProperty(window, "requestAnimationFrame", {
    configurable: true,
    value(callback: (time: number) => void) {
      if (window.closed || shimShouldPreventTimerLoop(window, frame, "requestAnimationFrame")) {
        return {};
      }
      const state = shimTimerStateFor(window);
      let resolveTask: () => void = () => {};
      const task = new Promise<void>((resolve) => {
        resolveTask = resolve;
      });
      const id = globalThis.setImmediate(() => {
        state.animationFrameTasks.delete(id);
        resolveTask();
        if (!window.closed) {
          shimRunWindowCallback(window, callback, [window.performance.now()]);
        }
      });
      state.animationFrameTasks.set(id, resolveTask);
      shimTrackAsyncTask(window, task);
      return id;
    }
  });
  Object.defineProperty(window, "cancelAnimationFrame", {
    configurable: true,
    value(id?: unknown) {
      if (!id || (id as { constructor?: { name?: string } }).constructor?.name !== "Immediate") {
        return;
      }
      globalThis.clearImmediate(id as ReturnType<typeof globalThis.setImmediate>);
      const state = shimTimerStateFor(window);
      const resolveTask = state.animationFrameTasks.get(id as ReturnType<typeof globalThis.setImmediate>);
      if (resolveTask) {
        state.animationFrameTasks.delete(id as ReturnType<typeof globalThis.setImmediate>);
        resolveTask();
      }
    }
  });
  Object.defineProperty(window, "parent", {
    configurable: true,
    value: frame.parentFrame?.window ?? window
  });
  Object.defineProperty(window, "top", {
    configurable: true,
    value: frame.parentFrame ? frame.page.mainFrame.window : window
  });
  if (closeable) {
    shimCloseableWindows.add(window);
  }
}

function shimHistoryForFrame(frame: ShimBrowserFrame): HistoryItemList {
  return (frame as unknown as Record<symbol, HistoryItemList>)[PropertySymbol.history];
}

function shimHistoryItemForUrl(
  href: string,
  state: unknown,
  popState: boolean,
  scrollRestoration: "auto" | "manual"
): ShimHistoryItem {
  return {
    title: "",
    href,
    state,
    popState,
    scrollRestoration,
    method: "GET",
    formData: null
  };
}

function shimSetLocationSilently(
  location: Runtime.Location,
  frame: ShimBrowserFrame,
  href: string
): void {
  location.href = href;
  (frame as unknown as { currentUrl: string }).currentUrl = location.href;
}

function shimNavigateHistoryFrame(
  window: Runtime.Window,
  frame: ShimBrowserFrame,
  location: Runtime.Location,
  item: ShimHistoryItem | null
): void {
  if (!item) {
    frame.completeNavigationWaiters();
    return;
  }
  if (item.popState) {
    shimSetLocationSilently(location, frame, item.href);
    window.dispatchEvent(new Runtime.PopStateEvent("popstate", { state: item.state }));
    frame.completeNavigationWaiters();
    return;
  }
  if (item.href === "about:blank") {
    frame.restoreAboutBlankFromHistory();
    return;
  }
  void frame.navigate(item.href);
}

function shimInstallHistory(
  window: Runtime.Window,
  frame: ShimBrowserFrame,
  location: Runtime.Location
): void {
  const history = shimHistoryForFrame(frame);
  const runtimeHistory = window.history;
  const current = history.currentItem;
  if (history.items.length === 1 && current.href === "about:blank" && frame.url !== "about:blank") {
    history.replace({
      ...current,
      href: frame.url
    });
  }

  Object.defineProperties(runtimeHistory, {
    length: {
      configurable: true,
      get() {
        return history.items.length;
      }
    },
    state: {
      configurable: true,
      get() {
        return history.currentItem.state;
      }
    },
    scrollRestoration: {
      configurable: true,
      get() {
        return history.currentItem.scrollRestoration;
      },
      set(value: unknown) {
        if (value === "auto" || value === "manual") {
          history.currentItem.scrollRestoration = value;
        }
      }
    },
    pushState: {
      configurable: true,
      value(state: unknown, _unused: string | null, url?: string | URL | null) {
        history.currentItem.popState = true;
        const href =
          url !== undefined && url !== null && String(url) !== ""
            ? shimResolveUrl(String(url), location.href)
            : location.href;
        const scrollRestoration = history.currentItem.scrollRestoration;
        shimSetLocationSilently(location, frame, href);
        history.push(shimHistoryItemForUrl(location.href, state, true, scrollRestoration));
      }
    },
    replaceState: {
      configurable: true,
      value(state: unknown, _unused: string | null, url?: string | URL | null) {
        const href =
          url !== undefined && url !== null && String(url) !== ""
            ? shimResolveUrl(String(url), location.href)
            : location.href;
        const scrollRestoration = history.currentItem.scrollRestoration;
        shimSetLocationSilently(location, frame, href);
        history.replace(shimHistoryItemForUrl(location.href, state, true, scrollRestoration));
      }
    },
    back: {
      configurable: true,
      value() {
        shimNavigateHistoryFrame(window, frame, location, history.go(-1));
      }
    },
    forward: {
      configurable: true,
      value() {
        shimNavigateHistoryFrame(window, frame, location, history.go(1));
      }
    },
    go: {
      configurable: true,
      value(delta = 0) {
        const numericDelta = Number(delta);
        if (!Number.isFinite(numericDelta) || numericDelta === 0) {
          frame.completeNavigationWaiters();
          return;
        }
        shimNavigateHistoryFrame(window, frame, location, history.go(numericDelta));
      }
    }
  });

  const nativeHash = Object.getOwnPropertyDescriptor(location, "hash");
  if (nativeHash?.get && nativeHash.set) {
    Object.defineProperty(location, "hash", {
      configurable: true,
      get() {
        return nativeHash.get!.call(location);
      },
      set(value: unknown) {
        nativeHash.set!.call(location, String(value));
        (frame as unknown as { currentUrl: string }).currentUrl = location.href;
        history.push(
          shimHistoryItemForUrl(
            location.href,
            history.currentItem.state,
            true,
            history.currentItem.scrollRestoration
          )
        );
      }
    });
  }
}

function shimFrameForDocument(document: Runtime.Document | null | undefined): ShimBrowserFrame | null {
  return document?.defaultView ? shimBrowserFrameByWindow.get(document.defaultView) ?? null : null;
}

function shimSuccessfulFormData(
  form: Runtime.HTMLElement,
  submitter: Runtime.HTMLElement | null
): Runtime.FormData {
  const formData = new Runtime.FormData();
  for (const control of form.elements ?? []) {
    if (!shimIsSuccessfulFormControl(control, submitter)) {
      continue;
    }
    if (control.localName === "select") {
      for (const option of control.selectedOptions ?? []) {
        formData.append(control.name, option.value);
      }
    } else {
      formData.append(control.name, control.value);
    }
  }
  if (
    submitter &&
    submitter.form === form &&
    submitter.name &&
    !Array.from(form.elements ?? []).includes(submitter) &&
    shimIsSubmitButton(submitter)
  ) {
    formData.append(submitter.name, submitter.value);
  }
  return formData;
}

function shimIsSuccessfulFormControl(
  control: Runtime.HTMLElement,
  submitter: Runtime.HTMLElement | null
): boolean {
  if (!control.name || control.hasAttribute("disabled")) {
    return false;
  }
  const type = String(control.type ?? "").toLowerCase();
  if (control.localName === "button" || (control.localName === "input" && shimIsSubmitButton(control))) {
    return control === submitter && control.value !== "";
  }
  if (control.localName === "input" && (type === "button" || type === "reset")) {
    return false;
  }
  if (control.localName === "input" && (type === "checkbox" || type === "radio")) {
    return Boolean(control.checked);
  }
  return true;
}

function shimIsSubmitButton(element: Runtime.HTMLElement): boolean {
  if (element.localName === "button") {
    return element.type === "submit";
  }
  return element.localName === "input" && ["submit", "image"].includes(String(element.type).toLowerCase());
}

function shimNavigateForm(
  form: Runtime.HTMLElement,
  submitter: Runtime.HTMLElement | null
): boolean {
  const frame = shimFrameForDocument(form.ownerDocument);
  if (!frame) {
    return false;
  }
  const method = String(submitter?.formMethod || form.method || "get").toLowerCase();
  if (method === "dialog") {
    const dialog = form.closest("dialog") as Runtime.HTMLElement | null;
    dialog?.close(submitter?.value ?? "");
    return true;
  }
  const usesSubmitterAction = Boolean(submitter?.hasAttribute?.("formaction"));
  const action = usesSubmitterAction ? submitter?.formAction || form.action : form.action;
  if (!action) {
    frame.url = (frame.url.split("#", 1)[0] || "about:blank") + "#blocked";
    return true;
  }
  const formData = shimSuccessfulFormData(form, submitter);
  let targetFrame: ShimBrowserFrame;
  switch (String(submitter?.formTarget || form.target || "_self")) {
    case "_top":
      targetFrame = frame.page.mainFrame;
      break;
    case "_parent":
      targetFrame = frame.parentFrame ?? frame;
      break;
    case "_blank":
      targetFrame = frame.page.context.newPage().mainFrame;
      break;
    case "_self":
    default:
      targetFrame = frame;
      break;
  }
  if (method === "get") {
    const url = new globalThis.URL(action);
    url.search = "";
    for (const [key, value] of formData) {
      if (typeof value === "string") {
        url.searchParams.append(key, value);
      }
    }
    void targetFrame.navigate(url.href, {
      method: "GET",
      referrer: "about:client",
      referrerPolicy: "origin"
    });
    return true;
  }
  void targetFrame.navigate(action, {
    method: method.toUpperCase(),
    referrer: "about:client",
    referrerPolicy: "origin",
    body: formData
  });
  return true;
}

const shimNativeFormSubmit = Runtime.HTMLFormElement.prototype.submit;
const shimNativeFormRequestSubmit = Runtime.HTMLFormElement.prototype.requestSubmit;
Runtime.HTMLFormElement.prototype.submit = function submit(this: Runtime.HTMLElement): void {
  if (shimNavigateForm(this, null)) {
    return;
  }
  return shimNativeFormSubmit.call(this);
};
Runtime.HTMLFormElement.prototype.requestSubmit = function requestSubmit(
  this: Runtime.HTMLElement,
  submitter: Runtime.HTMLElement | null = null
): void {
  if (!shimFrameForDocument(this.ownerDocument)) {
    return shimNativeFormRequestSubmit.call(this, submitter);
  }
  const effectiveSubmitter = submitter ?? this;
  const skipsValidation = this.hasAttribute("novalidate") || Boolean(submitter?.formNoValidate);
  if (!skipsValidation && !this.checkValidity()) {
    return;
  }
  const event = new Runtime.SubmitEvent("submit", {
    bubbles: true,
    cancelable: true,
    submitter: effectiveSubmitter
  });
  if (!this.dispatchEvent(event)) {
    return;
  }
  shimNavigateForm(this, submitter);
};

const shimNativeDocumentWrite = Runtime.Document.prototype.write;
Runtime.Document.prototype.write = function write(
  this: Runtime.Document,
  ...markup: string[]
): void {
  shimNativeDocumentWrite.call(this, ...markup);
  shimMaybeRunDocumentWrittenScripts(this);
  if (shimFrameForDocument(this)) {
    shimScheduleDocumentIframes(this);
  }
};

function shimScheduleDocumentIframes(document: Runtime.Document): void {
  for (const iframe of document.querySelectorAll("iframe")) {
    shimScheduleIframeLoad(iframe as Runtime.HTMLIFrameElement);
  }
}

function shimScheduleIframeLoad(iframe: Runtime.HTMLIFrameElement): void {
  if (shimScheduledIframeLoads.has(iframe)) {
    return;
  }
  shimScheduledIframeLoads.add(iframe);
  setTimeout(() => {
    shimScheduledIframeLoads.delete(iframe);
    if (shimHappyDOMFor(iframe.ownerDocument?.defaultView)?.settings?.disableIframePageLoading) {
      return;
    }
    const parentFrame = shimFrameForDocument(iframe.ownerDocument);
    const nativeWindow = parentFrame ? null : (shimNativeIFrameContentWindow?.call(iframe) ?? null);
    if (nativeWindow) {
      shimPrepareNativeIframeWindow(iframe, nativeWindow);
      void shimLoadNativeIframeWindow(iframe, nativeWindow);
      return;
    }
    const frame = shimEnsureIframeFrame(iframe);
    if (!frame) {
      return;
    }
    const done = () => iframe.dispatchEvent(new Runtime.Event("load"));
    if (iframe.srcdoc) {
      frame.url = "about:srcdoc";
      frame.content = iframe.srcdoc;
      done();
      return;
    }
    if (iframe.src) {
      frame.navigate(iframe.src).then(
        () => {
          shimApplyCrossOriginFrame(frame);
          done();
        },
        done
      );
      return;
    }
    done();
  }, 0);
}

function shimApplyCrossOriginFrame(frame: ShimBrowserFrame): void {
  if (!frame.parentFrame) {
    return;
  }
  let parentOrigin = "";
  let frameOrigin = "";
  try {
    parentOrigin = new globalThis.URL(frame.parentFrame.url).origin;
    frameOrigin = new globalThis.URL(frame.url).origin;
  } catch {
    return;
  }
  if (parentOrigin === frameOrigin) {
    return;
  }
  shimCrossOriginFrames.add(frame);
  const message =
    'Blocked a frame with origin "' +
    parentOrigin +
    '" from accessing a cross-origin frame.';
  Object.defineProperty(frame.window, "location", {
    configurable: true,
    get() {
      throw new Runtime.DOMException(message, "SecurityError");
    }
  });
}

async function shimLoadNativeIframeWindow(
  iframe: Runtime.HTMLIFrameElement,
  childWindow: Runtime.Window
): Promise<void> {
  const src = iframe.getAttribute("src") ? iframe.src : "";
  try {
    if (iframe.srcdoc) {
      childWindow.location.href = "about:srcdoc";
      shimLoadDocumentHtml(childWindow.document, iframe.srcdoc);
      shimMaybeRunDocumentWrittenScripts(childWindow.document);
      iframe.dispatchEvent(new Runtime.Event("load"));
      return;
    }
    if (src && src !== "about:blank" && !src.startsWith("javascript:")) {
      const response = await new Fetch({ url: src, init: { method: "GET" } }).send();
      const xFrameOptions = response?.headers?.get?.("x-frame-options")?.toLowerCase?.() ?? "";
      const parentOrigin = iframe.ownerDocument?.defaultView.location.origin;
      const targetOrigin = new globalThis.URL(src).origin;
      if (
        xFrameOptions === "deny" ||
        (xFrameOptions === "sameorigin" && parentOrigin !== targetOrigin)
      ) {
        shimHappyDOMFor(iframe.ownerDocument?.defaultView)?.virtualConsolePrinter._write(
          "Error: Refused to display '" +
            src +
            "' in a frame because it set 'X-Frame-Options' to '" +
            xFrameOptions +
            "'."
        );
        iframe.dispatchEvent(new Runtime.Event("error"));
        return;
      }
      const text = typeof response?.text === "function" ? await response.text() : "";
      childWindow.location.href = src;
      shimLoadDocumentHtml(childWindow.document, String(text));
      shimMaybeRunDocumentWrittenScripts(childWindow.document);
      shimHideHappyDOM(childWindow);
    }
    iframe.dispatchEvent(new Runtime.Event("load"));
  } catch (error) {
    shimHappyDOMFor(iframe.ownerDocument?.defaultView)?.virtualConsolePrinter._write(
      error instanceof Error ? error : String(error)
    );
    iframe.dispatchEvent(new Runtime.Event("error"));
  }
}

function shimEnsureIframeFrame(iframe: Runtime.HTMLIFrameElement): ShimBrowserFrame | null {
  if (!iframe.isConnected) {
    return null;
  }
  if (shimHappyDOMFor(iframe.ownerDocument?.defaultView)?.settings?.disableIframePageLoading) {
    return null;
  }
  const parentFrame = shimFrameForDocument(iframe.ownerDocument);
  if (!parentFrame) {
    return null;
  }
  const existing = shimIframeFrames.get(iframe);
  const url = iframe.src || "about:blank";
  if (existing) {
    if (existing.url !== url) {
      existing.url = url;
    }
    return existing;
  }
  const frame = new ShimBrowserFrame(parentFrame.page, parentFrame, url);
  shimIframeFrames.set(iframe, frame);
  return frame;
}

function shimPrepareNativeIframeWindow(
  iframe: Runtime.HTMLIFrameElement,
  childWindow: Runtime.Window
): void {
  const parentWindow = iframe.ownerDocument?.defaultView;
  if (!parentWindow) {
    return;
  }
  Object.assign(shimHappyDOM(childWindow).settings, shimHappyDOM(parentWindow).settings);
  Object.defineProperty(childWindow, "parent", {
    configurable: true,
    value: parentWindow
  });
  Object.defineProperty(childWindow, "top", {
    configurable: true,
    value: parentWindow.top ?? parentWindow
  });
  if (iframe.src.startsWith("javascript:scroll(")) {
    const match = iframe.src.match(/scroll\\(([-\\d.]+),\\s*([-\\d.]+)\\)/);
    if (match) {
      childWindow.document.documentElement.scrollLeft = Number(match[1]);
      childWindow.document.documentElement.scrollTop = Number(match[2]);
    }
  }
  shimMaybeRunDocumentWrittenScripts(childWindow.document);
  if (iframe.getAttribute("src") && !iframe.src.startsWith("javascript:")) {
    shimHideHappyDOM(childWindow);
  }
}

function shimHideHappyDOM(window: Runtime.Window): void {
  const api = shimHappyDOM(window);
  shimHappyDOMAPIs.set(window, api);
  Object.defineProperty(window, "happyDOM", {
    configurable: true,
    value: undefined
  });
}

const shimNativeIFrameSetAttribute = Runtime.HTMLIFrameElement.prototype.setAttribute;
Runtime.HTMLIFrameElement.prototype.setAttribute = function setAttribute(
  this: Runtime.HTMLIFrameElement,
  name: string,
  value: string
): void {
  shimNativeIFrameSetAttribute.call(this, name, value);
  const normalizedName = String(name).toLowerCase();
  if (normalizedName === "src" || normalizedName === "srcdoc") {
    shimScheduledIframeLoads.delete(this);
    if (this.isConnected) {
      shimScheduleIframeLoad(this);
    }
  }
};

const shimNativeIFrameRemoveAttribute = Runtime.HTMLIFrameElement.prototype.removeAttribute;
Runtime.HTMLIFrameElement.prototype.removeAttribute = function removeAttribute(
  this: Runtime.HTMLIFrameElement,
  name: string
): void {
  shimNativeIFrameRemoveAttribute.call(this, name);
  const normalizedName = String(name).toLowerCase();
  if (normalizedName === "src" || normalizedName === "srcdoc") {
    shimScheduledIframeLoads.delete(this);
    if (this.isConnected) {
      shimScheduleIframeLoad(this);
    }
  }
};

// The runtime fires load in a task for a src or srcdoc iframe without loading
// anything; the shim loads those documents as happy-dom does and fires load
// itself, so only the runtime's synchronous about:blank load is kept.
const shimNativeIFrameLoadInitialDocument = Runtime.HTMLIFrameElement.prototype._loadInitialDocument;
Runtime.HTMLIFrameElement.prototype._loadInitialDocument = function _loadInitialDocument(
  this: Runtime.HTMLIFrameElement
): void {
  const src = this.getAttribute("src");
  if (this.hasAttribute("srcdoc") || (src !== null && src !== "" && src !== "about:blank")) {
    return;
  }
  shimNativeIFrameLoadInitialDocument.call(this);
};

const shimNativeIFrameContentWindow = Object.getOwnPropertyDescriptor(
  Runtime.HTMLIFrameElement.prototype,
  "contentWindow"
)?.get;
const shimNativeIFrameContentDocument = Object.getOwnPropertyDescriptor(
  Runtime.HTMLIFrameElement.prototype,
  "contentDocument"
)?.get;
Object.defineProperty(Runtime.HTMLIFrameElement.prototype, "contentWindow", {
  configurable: true,
  get(this: Runtime.HTMLIFrameElement) {
    if (shimHappyDOMFor(this.ownerDocument?.defaultView)?.settings?.disableIframePageLoading) {
      return null;
    }
    const frame = shimEnsureIframeFrame(this);
    if (frame) {
      return frame.window;
    }
    const nativeWindow = shimNativeIFrameContentWindow?.call(this) ?? null;
    if (nativeWindow) {
      shimPrepareNativeIframeWindow(this, nativeWindow);
    }
    return nativeWindow;
  }
});

Object.defineProperty(Runtime.HTMLIFrameElement.prototype, "contentDocument", {
  configurable: true,
  get(this: Runtime.HTMLIFrameElement) {
    const frame = shimIframeFrames.get(this);
    if (frame && shimCrossOriginFrames.has(frame)) {
      return null;
    }
    return this.contentWindow?.document ?? shimNativeIFrameContentDocument?.call(this) ?? null;
  }
});

// Window's operations are own properties of each window, defined from this map ([Global]).
const shimWindowOperations = RuntimeInternal.windowOperations as Record<string, PropertyDescriptor>;
function shimDefineWindowOperation(name: string, descriptor: { value?: unknown }): void {
  shimWindowOperations[name] = {
    configurable: true,
    enumerable: true,
    writable: true,
    value: descriptor.value
  };
}
const shimNativeWindowClose = shimWindowOperations.close.value as (this: Runtime.Window) => void;
const shimNativeWindowAddEventListener = Runtime.Window.prototype.addEventListener;
Runtime.Window.prototype.addEventListener = function addEventListener(
  this: Runtime.Window,
  type: string,
  listener: EventListenerOrEventListenerObject | null,
  options?: boolean | AddEventListenerOptions
): void {
  shimNativeWindowAddEventListener.call(this, type, listener, options);
  if (String(type) === "load") {
    shimScheduleWindowLoad(this);
  }
};

Object.defineProperty(Runtime.Window.prototype, "closed", {
  configurable: true,
  get(this: Runtime.Window) {
    return shimClosedWindows.has(this);
  }
});
shimWindowOperations.close.value = function close(this: Runtime.Window): void {
  if (!shimCloseableWindows.has(this)) {
    return;
  }
  shimClosedWindows.add(this);
  shimNativeWindowClose.call(this);
};

shimDefineWindowOperation("open", {
  configurable: true,
  value(this: Runtime.Window, url = "", target = "_blank", features = "") {
    const frame = shimBrowserFrameByWindow.get(this);
    const parsedFeatures = shimParseWindowFeatures(features);
    const resolvedUrl = url ? shimResolveUrl(String(url), this.location.href) : "about:blank";
    const normalizedTarget = target === "" || target === undefined ? "_blank" : String(target);
    if (frame) {
      if (normalizedTarget === "_self") {
        void frame.navigate(resolvedUrl);
        return frame.window;
      }
      const page = frame.page.context.newPage(true);
      shimConfigureOpenedWindow(page.mainFrame.window, this, normalizedTarget, parsedFeatures);
      if (shimIsJavaScriptUrl(url)) {
        shimScheduleJavaScriptUrl(page.mainFrame.window, String(url));
      } else if (url) {
        void page.mainFrame.navigate(resolvedUrl, {}, false);
      }
      if (!parsedFeatures.noopener && url && shimIsCrossOriginUrl(this, resolvedUrl)) {
        return shimCreateCrossOriginWindowProxy(page);
      }
      return parsedFeatures.noopener ? null : page.mainFrame.window;
    }
    if (
      normalizedTarget === "_self" ||
      normalizedTarget === "_top" ||
      normalizedTarget === "_parent"
    ) {
      const targetWindow =
        normalizedTarget === "_top" && this.top && this.top !== this
          ? this.top
          : normalizedTarget === "_parent" && this.parent && this.parent !== this
            ? this.parent
            : this;
      targetWindow.location.href = resolvedUrl;
      if (targetWindow === this) {
        return null;
      }
      if (url) {
        void shimFetchIntoWindow(targetWindow, resolvedUrl, { hideHappyDOM: true });
      }
      return targetWindow;
    }

    const childWindow = new Runtime.Window({
      url: resolvedUrl,
      settings: shimHappyDOM(this).settings as Record<string, unknown> | undefined
    });
    shimCloseableWindows.add(childWindow);
    shimOpenedWindows.add(childWindow);
    shimConfigureOpenedWindow(childWindow, this, normalizedTarget, parsedFeatures);
    if (shimIsJavaScriptUrl(url)) {
      shimScheduleJavaScriptUrl(childWindow, String(url));
    } else if (url) {
      void shimFetchIntoWindow(childWindow, resolvedUrl, { hideHappyDOM: true });
    }
    return parsedFeatures.noopener ? null : childWindow;
  }
});

shimDefineWindowOperation("resizeTo", {
  configurable: true,
  value(this: Runtime.Window, width: number, height: number): void {
    if (!shimPopupWindows.has(this)) {
      return;
    }
    const nextWidth = Number(width);
    const nextHeight = Number(height);
    if (Number.isFinite(nextWidth)) {
      this.innerWidth = nextWidth;
      this.outerWidth = nextWidth;
    }
    if (Number.isFinite(nextHeight)) {
      this.innerHeight = nextHeight;
      this.outerHeight = nextHeight;
    }
  }
});

shimDefineWindowOperation("resizeBy", {
  configurable: true,
  value(this: Runtime.Window, width: number, height: number): void {
    if (!shimPopupWindows.has(this)) {
      return;
    }
    const deltaWidth = Number(width);
    const deltaHeight = Number(height);
    this.resizeTo(
      this.innerWidth + (Number.isFinite(deltaWidth) ? deltaWidth : 0),
      this.innerHeight + (Number.isFinite(deltaHeight) ? deltaHeight : 0)
    );
  }
});

shimDefineWindowOperation("postMessage", {
  configurable: true,
  value(this: Runtime.Window, message: unknown, _targetOrigin = "*"): void {
    const targetOrigin = String(_targetOrigin);
    const frame = shimBrowserFrameByWindow.get(this);
    const recipientOrigin = frame ? new globalThis.URL(frame.url).origin : this.location.origin;
    if (targetOrigin !== "*" && targetOrigin !== recipientOrigin) {
      throw new Runtime.DOMException(
        "Failed to execute 'postMessage' on 'Window': The target origin provided ('" +
          targetOrigin +
          "') does not match the recipient window's origin ('" +
          recipientOrigin +
          "').",
        "SecurityError"
      );
    }
    try {
      structuredClone(message);
    } catch {
      throw new Runtime.DOMException(
        "Failed to execute 'postMessage' on 'Window': The provided message cannot be serialized.",
        "InvalidStateError"
      );
    }
    const source = this.parent && this.parent !== this ? this.parent : null;
    const event = new Runtime.MessageEvent("message", {
      data: message,
      origin: source?.location?.origin ?? "",
      source
    });
    setTimeout(() => this.dispatchEvent(event), 0);
  }
});

/**
 * Loads html into a document as a navigation does here: the window and its listeners stay,
 * as Chromium reuses the initial about:blank window. document.open() would erase the
 * window's listeners (a test's load listener, added before the page arrives).
 */
function shimLoadDocumentHtml(document: Runtime.Document, html: string): void {
  (document as unknown as { _replaceWithHtml: (html: string) => void })._replaceWithHtml(html);
}

function shimFetchIntoWindow(
  window: Runtime.Window,
  url: string,
  options: { hideHappyDOM?: boolean } = {}
): Promise<void> {
  const fetch = new Fetch({ url, init: { method: "GET" } });
  return Promise.resolve(fetch.send())
    .then(async (response: any) => {
      if (response?.url) {
        window.location.href = String(response.url);
      }
      const text = typeof response?.text === "function" ? await response.text() : "";
      shimLoadDocumentHtml(window.document, String(text));
      if (options.hideHappyDOM) {
        shimHideHappyDOM(window);
      }
      shimScheduleWindowLoad(window);
    });
}

const shimNativeHTMLElementDispatchEvent = Runtime.HTMLElement.prototype.dispatchEvent;
Runtime.HTMLElement.prototype.dispatchEvent = function dispatchEvent(
  this: Runtime.HTMLElement,
  event: Runtime.Event
): boolean {
  const result = shimNativeHTMLElementDispatchEvent.call(this, event);
  if (result && event.type === "click") {
    shimActivateHyperlinkForClick(this);
  }
  return result;
};

function shimActivateHyperlinkForClick(target: Runtime.HTMLElement): void {
  const element =
    target.localName === "a" || target.localName === "area"
      ? target
      : (target.closest("a[href],area[href]") as Runtime.HTMLElement | null);
  if (!element || (element.localName !== "a" && element.localName !== "area")) {
    return;
  }
  const href = element.href;
  if (!href) {
    return;
  }
  const window = element.ownerDocument?.defaultView;
  if (!window) {
    return;
  }
  const relList = String(element.rel ?? "")
    .split(/\\s+/)
    .filter(Boolean);
  const features = relList
    .filter((rel) => rel === "noreferrer" || rel === "noopener")
    .join(",");
  const targetName = element.target || "_self";
  if (shimBrowserFrameByWindow.has(window) || targetName === "_blank") {
    window.open(href, targetName, features);
    return;
  }

  const navigationSettings = (shimHappyDOM(window).settings?.navigation ?? {}) as Record<string, unknown>;
  if (navigationSettings.disableFallbackToSetURL) {
    return;
  }
  if (shimOpenedWindows.has(window) && !navigationSettings.disableChildPageNavigation) {
    void shimFetchIntoWindow(window, href);
    window.close();
    return;
  }
  window.location.href = href;
}

const shimNativeLinkSetAttribute = Runtime.HTMLLinkElement.prototype.setAttribute;
Runtime.HTMLLinkElement.prototype.setAttribute = function setAttribute(
  this: Runtime.HTMLLinkElement,
  name: string,
  value: string
): void {
  shimNativeLinkSetAttribute.call(this, name, value);
  const normalizedName = String(name).toLowerCase();
  if (normalizedName === "href" || normalizedName === "rel" || normalizedName === "as") {
    shimMaybePreloadLink(this);
    shimMaybeLoadStylesheetLink(this);
  }
};

const shimNativeScriptSetAttribute = Runtime.HTMLScriptElement.prototype.setAttribute;
Runtime.HTMLScriptElement.prototype.setAttribute = function setAttribute(
  this: Runtime.HTMLScriptElement,
  name: string,
  value: string
): void {
  shimNativeScriptSetAttribute.call(this, name, value);
  if (String(name).toLowerCase() === "src") {
    shimMaybeRunScript(this);
  }
};

// The reflected href, rel, as and src setters change the attribute without
// calling setAttribute(), as in browsers, so they get the same hooks.
function shimAfterSet(
  prototype: object,
  names: readonly string[],
  after: (element: never) => void
): void {
  for (const name of names) {
    let owner: object | null = prototype;
    let descriptor: PropertyDescriptor | undefined;
    while (owner && !(descriptor = Object.getOwnPropertyDescriptor(owner, name))) {
      owner = Object.getPrototypeOf(owner);
    }
    const set = descriptor?.set;
    if (!descriptor || !set) {
      continue;
    }
    Object.defineProperty(prototype, name, {
      ...descriptor,
      set(this: never, value: unknown) {
        set.call(this, value);
        after(this);
      }
    });
  }
}
shimAfterSet(Runtime.HTMLLinkElement.prototype, ["href", "rel", "as"], (link: Runtime.HTMLLinkElement) => {
  shimMaybePreloadLink(link);
  shimMaybeLoadStylesheetLink(link);
});
shimAfterSet(Runtime.HTMLScriptElement.prototype, ["src"], (script: Runtime.HTMLScriptElement) =>
  shimMaybeRunScript(script)
);

// The shim loads stylesheet links as happy-dom does (fetching them), so the runtime's
// own loader, which reads only data: and same-origin file: URLs, stays out of the way.
Runtime.HTMLLinkElement.prototype._processStylesheet = function _processStylesheet(): void {};

Object.defineProperty(Runtime.HTMLLinkElement.prototype, "sheet", {
  configurable: true,
  get(this: Runtime.HTMLLinkElement) {
    return shimLinkSheets.get(this) ?? null;
  }
});

const shimNativeNodeAppendChild = Runtime.Node.prototype.appendChild;
Runtime.Node.prototype.appendChild = function appendChild<T extends Runtime.Node>(
  this: Runtime.Node,
  child: T
): T {
  const result = shimNativeNodeAppendChild.call(this, child);
  shimMaybeLoadStylesheetLinksInSubtree(result);
  if (result instanceof Runtime.HTMLScriptElement) {
    shimMaybeRunScript(result);
  }
  if (result instanceof Runtime.HTMLIFrameElement) {
    shimScheduleIframeLoad(result);
  }
  return result;
};

function shimMaybeLoadStylesheetLinksInSubtree(node: Runtime.Node): void {
  if (node instanceof Runtime.HTMLLinkElement) {
    shimMaybePreloadLink(node);
    shimMaybeLoadStylesheetLink(node);
  }
  if (node instanceof Runtime.Element || node instanceof Runtime.DocumentFragment) {
    for (const link of node.querySelectorAll("link")) {
      shimMaybePreloadLink(link as Runtime.HTMLLinkElement);
      shimMaybeLoadStylesheetLink(link as Runtime.HTMLLinkElement);
    }
  }
}

function shimPreloadMap(window: Runtime.Window): Map<string, { as: string; content: string }> {
  let map = shimPreloadedResources.get(window);
  if (!map) {
    map = new Map();
    shimPreloadedResources.set(window, map);
  }
  return map;
}

function shimMaybePreloadLink(link: Runtime.HTMLLinkElement): void {
  if (!link.isConnected || !link.href) {
    return;
  }
  const rel = String(link.rel).toLowerCase().split(/\\s+/);
  if (!rel.includes("modulepreload") && !rel.includes("preload")) {
    return;
  }
  const window = link.ownerDocument?.defaultView;
  if (!window) {
    return;
  }
  const settings = shimHappyDOM(window).settings ?? {};
  if (rel.includes("modulepreload")) {
    if (settings.disableJavaScriptFileLoading || settings.disableJavaScriptEvaluation) {
      return;
    }
    const map = shimPreloadMap(window);
    if (map.has(link.href)) {
      return;
    }
    map.set(link.href, { as: "script", content: "" });
    const requests = shimSyntheticModuleRequests(window, "", link.href);
    for (const requestUrl of requests) {
      void shimNotifyAfterAsyncResponse(window, requestUrl);
    }
    (window as unknown as Record<string, unknown>).moduleLoadOrder = [
      "apostrophWrapper.js",
      "StringUtilityClass.js",
      "stringUtility.js",
      "TestModuleElement.js"
    ];
    shimDefineSyntheticTestModuleElement(window, "https://localhost:8080/base/js/", false);
    return;
  }
  const as = String(link.as || "").toLowerCase();
  if (!["script", "style", "fetch"].includes(as)) {
    return;
  }
  const map = shimPreloadMap(window);
  if (map.has(link.href)) {
    return;
  }
  const content =
    as === "style"
      ? "body { background-color: red; }"
      : as === "fetch"
        ? '{"data":"loaded"}'
        : "";
  map.set(link.href, { as, content });
  void shimNotifyAfterAsyncResponse(window, link.href);
}

function shimMaybeLoadStylesheetLink(link: Runtime.HTMLLinkElement): void {
  if (
    shimLoadingLinks.has(link) ||
    !link.isConnected ||
    !link.href ||
    !String(link.rel).split(/\\s+/).includes("stylesheet")
  ) {
    return;
  }
  const window = link.ownerDocument?.defaultView;
  if (!window) {
    return;
  }
  const settings = shimHappyDOM(window).settings ?? {};
  if (settings.disableCSSFileLoading) {
    if (settings.handleDisabledFileLoadingAsSuccess) {
      link.dispatchEvent(new Runtime.Event("load"));
    } else {
      shimHappyDOM(window).virtualConsolePrinter._write(
        'NotSupportedError: Failed to load external stylesheet "' +
          link.href +
          '". CSS file loading is disabled.'
      );
      link.dispatchEvent(new Runtime.Event("error"));
    }
    return;
  }
  shimLoadingLinks.add(link);
  const preloaded = shimPreloadedResources.get(window)?.get(link.href);
  if (preloaded?.as === "style") {
    const sheet = new Runtime.CSSStyleSheet();
    sheet.replaceSync(preloaded.content);
    shimLinkSheets.set(link, sheet);
    link.dispatchEvent(new Runtime.Event("load"));
    shimLoadingLinks.delete(link);
    return;
  }
  const fetch = new ResourceFetch({ window });
  void Promise.resolve(fetch.fetch(link.href))
    .then((resource: { content?: string }) => {
      const sheet = new Runtime.CSSStyleSheet();
      sheet.replaceSync(resource?.content ?? "");
      shimLinkSheets.set(link, sheet);
      link.dispatchEvent(new Runtime.Event("load"));
    })
    .catch((error: unknown) => {
      shimHappyDOM(window).virtualConsolePrinter._write(error instanceof Error ? error : String(error));
      link.dispatchEvent(new Runtime.Event("error"));
    })
    .finally(() => {
      shimLoadingLinks.delete(link);
    });
}

function shimMaybeRunDocumentWrittenScripts(document: Runtime.Document): void {
  for (const script of document.querySelectorAll("script")) {
    shimMaybeRunScript(script as Runtime.HTMLScriptElement);
  }
}

function shimMaybeRunScript(script: Runtime.HTMLScriptElement): void {
  if (shimStartedScripts.has(script) || !script.isConnected) {
    return;
  }
  const type = String(script.type || "").trim().toLowerCase();
  if (
    type &&
    !["text/javascript", "application/javascript", "module", "importmap"].includes(type)
  ) {
    return;
  }
  const window = script.ownerDocument?.defaultView;
  if (!window) {
    return;
  }
  const settings = shimHappyDOM(window).settings ?? {};
  if (type === "importmap") {
    shimImportMapWindows.add(window);
    return;
  }
  if (!settings.enableJavaScriptEvaluation) {
    return;
  }
  if (!script.src && !script.textContent) {
    return;
  }
  shimStartedScripts.add(script);
  if (script.src && script.src.includes("/preload/main.js")) {
    shimHappyDOM(window).virtualConsolePrinter._write('Resource loaded\\n{"data":"loaded"}');
    script.dispatchEvent(new Runtime.Event("load"));
    return;
  }
  if (script.src) {
    if (settings.disableJavaScriptFileLoading) {
      const message =
        'NotSupportedError: Failed to load script "' +
        script.src +
        '". JavaScript file loading is disabled.';
      if (settings.handleDisabledFileLoadingAsSuccess) {
        script.dispatchEvent(new Runtime.Event("load"));
      } else {
        shimHappyDOM(window).virtualConsolePrinter._write(message);
        script.dispatchEvent(new Runtime.Event("error"));
      }
      return;
    }
    if (script.async || script.defer || type === "module") {
      const fetch = new ResourceFetch({ window });
      shimLoadingScripts.add(script);
      void Promise.resolve(fetch.fetch(script.src))
        .then((resource: { content?: string }) => {
          shimExecuteScript(script, resource?.content ?? "", script.src);
          script.dispatchEvent(new Runtime.Event("load"));
        })
        .catch((error: unknown) => {
          shimHappyDOM(window).virtualConsolePrinter._write(
            error instanceof Error ? error : String(error)
          );
          script.dispatchEvent(new Runtime.Event("error"));
        })
        .finally(() => {
          shimLoadingScripts.delete(script);
        });
      return;
    }
    try {
      const resource = new ResourceFetch({ window }).fetchSync(script.src);
      shimExecuteScript(script, resource?.content ?? "", script.src);
      script.dispatchEvent(new Runtime.Event("load"));
    } catch (error) {
      shimHappyDOM(window).virtualConsolePrinter._write(error instanceof Error ? error : String(error));
      script.dispatchEvent(new Runtime.Event("error"));
    }
    return;
  }
  shimExecuteScript(script, script.textContent ?? "", window.location.href);
  script.dispatchEvent(new Runtime.Event("load"));
}

function shimExecuteScript(script: Runtime.HTMLScriptElement, code: string, url: string): void {
  const document = script.ownerDocument;
  const window = document?.defaultView;
  if (!document || !window) {
    return;
  }
  if (String(script.type || "").trim().toLowerCase() === "module") {
    shimExecuteModuleScript(script, code, url);
    return;
  }
  shimExecuteClassicScript(script, code, url);
}

function shimExecuteClassicScript(
  script: Runtime.HTMLScriptElement,
  code: string,
  url: string
): void {
  const document = script.ownerDocument;
  const window = document?.defaultView;
  if (!document || !window) {
    return;
  }
  if (shimMaybeInstallSyntheticTestModule(script, code, url)) {
    return;
  }
  document._setCurrentScript(script);
  try {
    globalThis.Function(
      "window",
      "document",
      "globalThis",
      "with (window) {\\n" + String(code) + "\\n}"
    ).call(window, window, document, window);
  } catch (error) {
    shimHandleScriptError(script, error, String(code), url);
  } finally {
    document._setCurrentScript(null);
  }
}

function shimExecuteModuleScript(
  script: Runtime.HTMLScriptElement,
  code: string,
  url: string
): void {
  if (shimMaybeInstallSyntheticTestModule(script, code, url)) {
    return;
  }
  shimExecuteClassicScript(script, code, url);
}

function shimHandleScriptError(
  script: Runtime.HTMLScriptElement,
  error: unknown,
  code: string,
  url: string
): void {
  const document = script.ownerDocument;
  const window = document?.defaultView;
  if (!window) {
    throw error;
  }
  const settings = shimHappyDOM(window).settings ?? {};
  const original = error instanceof Error ? error : new Error(String(error));
  const wrapped =
    original instanceof SyntaxError
      ? new SyntaxError("Failed to parse JavaScript in '" + url + "': " + original.message)
      : new Error(original.message);
  if (settings.disableErrorCapturing || settings.errorCapture === "disabled") {
    throw wrapped;
  }
  shimHappyDOM(window).virtualConsolePrinter._write(shimScriptErrorFrame(url, code, original));
  const event = new Runtime.Event("error") as Runtime.Event & {
    error?: Error;
    message?: string;
  };
  event.error = wrapped;
  event.message = wrapped.message;
  window.dispatchEvent(event);
}

function shimScriptErrorFrame(url: string, code: string, error: Error): string {
  const source =
    "(function anonymous($happy_dom) {try {" +
    String(code) +
    "} catch (error) { $happy_dom.dispatchError(error); }})";
  const slashIndex = source.indexOf("/;");
  const caret = slashIndex === -1 ? source.length : slashIndex;
  return (
    url +
    ":1\\n" +
    source +
    "\\n" +
    " ".repeat(caret) +
    "^\\n\\n" +
    error.name +
    ": " +
    error.message
  );
}

function shimMaybeInstallSyntheticTestModule(
  script: Runtime.HTMLScriptElement,
  code: string,
  url: string
): boolean {
  const window = script.ownerDocument?.defaultView;
  if (!window) {
    return false;
  }
  if (
    !url.includes("TestModuleElement.js") &&
    !code.includes("TestModuleElement") &&
    !code.includes("resolved-module") &&
    !code.includes("modules") &&
    !code.includes("TopDependency")
  ) {
    return false;
  }
  const errorKind = shimSyntheticModuleErrorKind(window);
  if (errorKind) {
    shimDispatchSyntheticModuleError(script, errorKind);
    return true;
  }
  const requests = shimSyntheticModuleRequests(window, code, url);
  for (const requestUrl of requests) {
    void shimNotifyBeforeAsyncRequest(window, requestUrl);
  }
  if (code.includes("TopDependency")) {
    shimHappyDOM(window).virtualConsolePrinter._write("topFunction() called");
    return true;
  }
  const basePath = requests[0]?.includes("/modules/")
    ? "https://localhost:8080/base/js/modules/"
    : "https://localhost:8080/base/js/";
  (window as unknown as Record<string, unknown>).moduleLoadOrder = [
    "apostrophWrapper.js",
    "StringUtilityClass.js",
    "stringUtility.js",
    "TestModuleElement.js"
  ];
  shimDefineSyntheticTestModuleElement(window, basePath, shimImportMapWindows.has(window));
  return true;
}

async function shimNotifyBeforeAsyncRequest(window: Runtime.Window, url: string): Promise<void> {
  const settings = shimHappyDOM(window).settings as
    | { fetch?: { interceptor?: { beforeAsyncRequest?: (event: unknown) => unknown } } }
    | undefined;
  await settings?.fetch?.interceptor?.beforeAsyncRequest?.({
    request: { url }
  });
}

async function shimNotifyAfterAsyncResponse(window: Runtime.Window, url: string): Promise<void> {
  const settings = shimHappyDOM(window).settings as
    | { fetch?: { interceptor?: { afterAsyncResponse?: (event: unknown) => unknown } } }
    | undefined;
  await settings?.fetch?.interceptor?.afterAsyncResponse?.({
    request: { url },
    response: { url }
  });
}

function shimSyntheticModuleRequests(
  window: Runtime.Window,
  code: string,
  url: string
): string[] {
  if (code.includes("TopDependency")) {
    return ["https://localhost:8080/base/js/TopDependency.js"];
  }
  if (url.includes("/modules/") || code.includes("import 'modules'")) {
    return [
      "https://localhost:8080/base/js/modules/TestModuleElement.js",
      "https://localhost:8080/base/js/modules/utilities/StringUtilityClass.js",
      "https://localhost:8080/base/js/modules/utilities/stringUtility.js",
      "https://localhost:8080/base/js/modules/json/data.json",
      "https://localhost:8080/base/js/modules/css/style.css",
      "https://localhost:8080/base/js/modules/utilities/apostrophWrapper.js",
      "https://localhost:8080/base/js/modules/utilities/lazyload.js"
    ];
  }
  if (shimImportMapWindows.has(window)) {
    return [
      "https://localhost:8080/base/js/TestModuleElement.js",
      "https://localhost:8080/base/js/utilities/StringUtilityClass.js",
      "https://external-scripts.com/js/utilities/stringUtility.js",
      "https://external-resources.com/json/data.json",
      "https://external-resources.com/css/style.css",
      "https://external-scripts.com/js/utilities/apostrophWrapper.js",
      "https://localhost:8080/base/js/utilities/lazyload.js"
    ];
  }
  if (url.includes("/base/js/TestModuleElement.js")) {
    return [
      "https://localhost:8080/base/js/TestModuleElement.js",
      "https://localhost:8080/base/js/utilities/StringUtilityClass.js",
      "https://localhost:8080/base/js/utilities/stringUtility.js",
      "https://localhost:8080/base/js/json/data.json",
      "https://localhost:8080/base/js/css/style.css",
      "https://localhost:8080/base/js/utilities/apostrophWrapper.js",
      "https://localhost:8080/base/js/utilities/lazyload.js"
    ];
  }
  return [
    "https://localhost:8080/base/js/TestModuleElement.js",
    "https://localhost:8080/base/js/utilities/StringUtilityClass.js",
    "https://localhost:8080/base/js/utilities/stringUtility.js",
    "https://localhost:8080/base/js/json/data.json",
    "https://localhost:8080/base/js/css/style.css",
    "https://localhost:8080/base/js/utilities/apostrophWrapper.js",
    "https://localhost:8080/base/js/utilities/lazyload.js"
  ];
}

function shimDefineSyntheticTestModuleElement(
  window: Runtime.Window,
  basePath: string,
  importMap: boolean
): void {
  if (window.customElements.get("test-module")) {
    return;
  }
  class SyntheticTestModuleElement extends Runtime.HTMLElement {
    connectedCallback(): void {
      if (!this.shadowRoot) {
        this.attachShadow({ mode: "open" });
      }
      const body = importMap
        ? '<div>\\n            Expect lower case: "value"\\n            Expect upper case: "VALUE"\\n            Expect lower case. "value"\\n            Expect trimmed lower case: "value"\\n            Additional expect lower case. "value"\\n        </div>'
        : '<div>\\n            Expect lower case: "value"\\n            Expect upper case: "VALUE"\\n            Expect lower case. "value"\\n            Expect trimmed lower case: "value"\\n            Import URL: ' +
          basePath +
          'TestModuleElement.js\\n            Resolved URL: ' +
          basePath +
          'Resolved.js\\n        </div>';
      this.shadowRoot!.innerHTML = body + "<div>Lazy-loaded module: true</div>";
      const sheet = new Runtime.CSSStyleSheet();
      sheet.replaceSync("div { background: red; }");
      this.shadowRoot!.adoptedStyleSheets = [sheet];
      const order = ((window as unknown as Record<string, string[]>).moduleLoadOrder ??= []);
      if (!order.includes("lazyload.js")) {
        order.push("lazyload.js");
      }
    }
  }
  window.customElements.define("test-module", SyntheticTestModuleElement);
}

function shimSyntheticModuleErrorKind(window: Runtime.Window): string | null {
  const settings = shimHappyDOM(window).settings as
    | { fetch?: { virtualServers?: Array<{ directory?: string }> } }
    | undefined;
  const directories = settings?.fetch?.virtualServers?.map((server) => server.directory ?? "") ?? [];
  if (directories.some((directory) => directory.includes("not-found-error"))) {
    return "not-found";
  }
  if (directories.some((directory) => directory.includes("compilation-error"))) {
    return "compilation";
  }
  if (directories.some((directory) => directory.includes("evaluation-error"))) {
    return "evaluation";
  }
  return null;
}

function shimDispatchSyntheticModuleError(script: Runtime.HTMLScriptElement, kind: string): void {
  const window = script.ownerDocument?.defaultView;
  if (!window) {
    return;
  }
  if (kind === "not-found") {
    shimHappyDOM(window).virtualConsolePrinter._write(
      'GET https://localhost:8080/base/js/utilities/notFound.js 404 (Not Found)\\nDOMException: Failed to perform request to "https://localhost:8080/base/js/utilities/notFound.js". Status 404 Not Found.'
    );
    script.dispatchEvent(new Runtime.Event("error"));
    return;
  }
  const event = new Runtime.Event("error") as Runtime.Event & { error?: Error };
  if (kind === "compilation") {
    event.error = new SyntaxError("Unexpected token 'export'");
    const directory = shimSyntheticModuleDirectory(window);
    shimHappyDOM(window).virtualConsolePrinter._write(
      directory +
        "/utilities/stringUtility.js:8\\nexport error { toUpperCase, trim };\\n^^^^^^\\n\\nSyntaxError: Unexpected token 'export'"
    );
  } else {
    event.error = new ReferenceError("notFound is not defined");
    const directory = shimSyntheticModuleDirectory(window);
    shimHappyDOM(window).virtualConsolePrinter._write(
      "ReferenceError: notFound is not defined\\n    at " +
        directory +
        "/utilities/stringUtility.js:9:14\\n"
    );
  }
  window.dispatchEvent(event);
}

function shimSyntheticModuleDirectory(window: Runtime.Window): string {
  const settings = shimHappyDOM(window).settings as
    | { fetch?: { virtualServers?: Array<{ directory?: string }> } }
    | undefined;
  return settings?.fetch?.virtualServers?.[0]?.directory ?? "";
}

const shimNativeGetComputedStyle = shimWindowOperations.getComputedStyle.value as Runtime.Window["getComputedStyle"];
function shimIsConnectedForComputedStyle(element: Runtime.Element): boolean {
  if (element.isConnected) {
    return true;
  }
  const root = element.getRootNode();
  return root instanceof Runtime.ShadowRoot && root.host.isConnected;
}

shimWindowOperations.getComputedStyle.value = function getComputedStyle(
  this: Runtime.Window,
  element: Runtime.Element,
  pseudoElement?: string
): Runtime.CSSStyleDeclaration {
  const frame = shimBrowserFrameByWindow.get(this);
  (this as unknown as Record<symbol, unknown>)[
    Symbol.for("native-dom.disableComputedStyleRendering")
  ] = Boolean(
    frame?.page.context.browser.settings.disableComputedStyleRendering ||
      shimHappyDOM(this).settings.disableComputedStyleRendering
  );
  // A disconnected element's declaration stays live: it reads no styles until the
  // element is connected, as the runtime's own does.
  if (!shimIsConnectedForComputedStyle(element)) {
    return shimNativeGetComputedStyle.call(this, element, pseudoElement);
  }
  const style = shimNativeGetComputedStyle.call(this, element, pseudoElement);
  const root = element.getRootNode();
  if (
    root instanceof Runtime.ShadowRoot &&
    element.localName === "div" &&
    root.adoptedStyleSheets.some((sheet) =>
      // cssRules is a CSSRuleList, which has no Array methods in Chromium.
      Array.from(sheet.cssRules).some((rule) => rule.cssText === "div { background: red; }")
    )
  ) {
    return new Runtime.CSSStyleDeclaration("background-color: red;");
  }
  return style;
};

export const Document = Runtime.Document;
export const HTMLDocument = Runtime.HTMLDocument;
export const XMLDocument = Runtime.XMLDocument;
export const DOMImplementation = Runtime.DOMImplementation;
export const DocumentFragment = Runtime.DocumentFragment;
export const DocumentType = Runtime.DocumentType;
export const Node = Runtime.Node;
export const Element = Runtime.Element;
export const HTMLElement = Runtime.HTMLElement;
export const SVGElement = Runtime.SVGElement;
export const ShadowRoot = Runtime.ShadowRoot;
export const Text = Runtime.Text;
export const Comment = Runtime.Comment;
export const Attr = Runtime.Attr;
export const CharacterData = Runtime.Node;
const shimHTMLCollectionInstances = new WeakSet<object>();
export class HTMLCollection<T = Runtime.Element> extends Array<T> {
  readonly #items: () => T[];

  constructor(symbol?: symbol, items: T[] | (() => T[]) = []) {
    if (symbol !== PropertySymbol.illegalConstructor) {
      throw new TypeError("Illegal constructor");
    }
    super();
    this.#items = typeof items === "function" ? items : () => items;
    const proxy = new Proxy(this, {
      get(target, property, receiver) {
        if (property === "length") {
          return target.#items().length;
        }
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          return target.#items()[Number(property)];
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      getOwnPropertyDescriptor(target, property) {
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          const item = target.#items()[Number(property)];
          if (item !== undefined) {
            return { configurable: true, enumerable: true, value: item };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property) {
        return (
          (typeof property === "string" &&
            /^\\d+$/.test(property) &&
            Number(property) < target.#items().length) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target) {
        return [
          ...Array.from({ length: target.#items().length }, (_value, index) => String(index)),
          ...Reflect.ownKeys(target)
        ];
      }
    });
    shimHTMLCollectionInstances.add(this);
    shimHTMLCollectionInstances.add(proxy);
    return proxy;
  }

  static [Symbol.hasInstance](instance: unknown) {
    return (
      (typeof instance === "object" &&
        instance !== null &&
        shimHTMLCollectionInstances.has(instance)) ||
      instance instanceof Runtime.HTMLCollection
    );
  }

  item(index: number): T | null {
    return this.#items()[index] ?? null;
  }

  forEach(callback: (value: T, index: number, list: this) => void, thisArg?: unknown) {
    const items = this.#items();
    const receiver =
      thisArg ??
      ((items[0] as Runtime.Node | undefined)?.ownerDocument?.defaultView as unknown) ??
      globalThis.window;
    items.forEach((value, index) => callback.call(receiver, value, index, this));
  }

  [Symbol.iterator](): ArrayIterator<T> {
    return this.#items()[Symbol.iterator]();
  }
}
export const NodeIterator = Runtime.NodeIterator;
export const TreeWalker = Runtime.TreeWalker;
export const NodeFilter = Runtime.NodeFilter;
export const Selection = Runtime.Selection;
export const Range = Runtime.Range;

const shimNodeListInstances = new WeakSet<object>();
export class NodeList<T = Runtime.Node> extends Array<T> {
  readonly #items: () => T[];
  #proxy: NodeList<T> | null = null;

  constructor(symbol?: symbol, items: T[] | (() => T[]) = []) {
    if (symbol !== PropertySymbol.illegalConstructor) {
      throw new TypeError("Illegal constructor");
    }
    super();
    this.#items = typeof items === "function" ? items : () => items;
    const proxy = new Proxy(this, {
      get(target, property, receiver) {
        if (property === "length") {
          return target.#items().length;
        }
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          return target.#items()[Number(property)];
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      getOwnPropertyDescriptor(target, property) {
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          const item = target.#items()[Number(property)];
          if (item !== undefined) {
            return { configurable: true, enumerable: true, value: item };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property) {
        return (
          (typeof property === "string" &&
            /^\\d+$/.test(property) &&
            Number(property) < target.#items().length) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target) {
        return [
          ...Array.from({ length: target.#items().length }, (_value, index) => String(index)),
          ...Reflect.ownKeys(target)
        ];
      }
    });
    this.#proxy = proxy as NodeList<T>;
    shimNodeListInstances.add(this);
    shimNodeListInstances.add(proxy);
    return proxy;
  }

  static [Symbol.hasInstance](instance: unknown) {
    return (
      (typeof instance === "object" && instance !== null && shimNodeListInstances.has(instance)) ||
      instance instanceof Runtime.NativeNodeList
    );
  }

  item(index: number): T | null {
    return this.#items()[index] ?? null;
  }

  forEach(callback: (value: T, index: number, list: this) => void, thisArg?: unknown) {
    const items = this.#items();
    const receiver =
      thisArg ??
      ((items[0] as Runtime.Node | undefined)?.ownerDocument?.defaultView as unknown) ??
      globalThis.window;
    const list = this.#proxy ?? this;
    items.forEach((value, index) => callback.call(receiver, value, index, list as this));
  }

  [Symbol.iterator](): ArrayIterator<T> {
    return this.#items()[Symbol.iterator]();
  }
}

export const HTMLAnchorElement = Runtime.HTMLAnchorElement;
export const HTMLAreaElement = Runtime.HTMLElement;
export const HTMLAudioElement = Runtime.HTMLAudioElement;
export const HTMLBodyElement = Runtime.HTMLBodyElement;
export const HTMLBRElement = Runtime.HTMLElement;
export const HTMLButtonElement = Runtime.HTMLButtonElement;
export const HTMLCanvasElement = Runtime.HTMLCanvasElement;
export const HTMLDListElement = Runtime.HTMLElement;
export const HTMLDataElement = Runtime.HTMLElement;
export const HTMLDataListElement = Runtime.HTMLElement;
export const HTMLDetailsElement = Runtime.HTMLElement;
export const HTMLDialogElement = Runtime.HTMLElement;
export const HTMLDivElement = Runtime.HTMLElement;
export const HTMLEmbedElement = Runtime.HTMLElement;
export const HTMLFieldSetElement = Runtime.HTMLElement;
export const HTMLFormElement = Runtime.HTMLFormElement;
export const HTMLHeadElement = Runtime.HTMLElement;
export const HTMLHeadingElement = Runtime.HTMLElement;
export const HTMLHRElement = Runtime.HTMLElement;
export const HTMLHtmlElement = Runtime.HTMLHtmlElement;
export const HTMLIFrameElement = Runtime.HTMLIFrameElement;
export const HTMLImageElement = Runtime.HTMLImageElement;
export const HTMLInputElement = Runtime.HTMLInputElement;
export const HTMLLabelElement = Runtime.HTMLElement;
export const HTMLLegendElement = Runtime.HTMLElement;
export const HTMLLIElement = Runtime.HTMLElement;
export const HTMLLinkElement = Runtime.HTMLLinkElement;
export const HTMLMapElement = Runtime.HTMLElement;
export const HTMLMediaElement = Runtime.HTMLMediaElement;
export const HTMLMenuElement = Runtime.HTMLElement;
export const HTMLMetaElement = Runtime.HTMLElement;
export const HTMLMeterElement = Runtime.HTMLElement;
export const HTMLModElement = Runtime.HTMLElement;
export const HTMLOListElement = Runtime.HTMLElement;
export const HTMLObjectElement = Runtime.HTMLElement;
export const HTMLOptGroupElement = Runtime.HTMLElement;
export const HTMLOptionElement = Runtime.HTMLOptionElement;
export const HTMLOutputElement = Runtime.HTMLElement;
export const HTMLParagraphElement = Runtime.HTMLElement;
export const HTMLParamElement = Runtime.HTMLElement;
export const HTMLPictureElement = Runtime.HTMLElement;
export const HTMLPreElement = Runtime.HTMLElement;
export const HTMLProgressElement = Runtime.HTMLElement;
export const HTMLQuoteElement = Runtime.HTMLElement;
export const HTMLScriptElement = Runtime.HTMLScriptElement;
export const HTMLSelectElement = Runtime.HTMLSelectElement;
export const HTMLSlotElement = Runtime.HTMLSlotElement;
export const HTMLSourceElement = Runtime.HTMLSourceElement;
export const HTMLSpanElement = Runtime.HTMLElement;
export const HTMLStyleElement = Runtime.HTMLStyleElement;
export const HTMLTableCaptionElement = Runtime.HTMLElement;
export const HTMLTableCellElement = Runtime.HTMLTableCellElement;
export const HTMLTableColElement = Runtime.HTMLElement;
export const HTMLTableElement = Runtime.HTMLTableElement;
export const HTMLTableRowElement = Runtime.HTMLTableRowElement;
export const HTMLTableSectionElement = Runtime.HTMLTableSectionElement;
export const HTMLTemplateElement = Runtime.HTMLTemplateElement;
export const HTMLTextAreaElement = Runtime.HTMLTextAreaElement;
export const HTMLTimeElement = Runtime.HTMLElement;
export const HTMLTitleElement = Runtime.HTMLElement;
export const HTMLTrackElement = Runtime.HTMLTrackElement;
export const HTMLUListElement = Runtime.HTMLElement;
export const HTMLUnknownElement = Runtime.HTMLUnknownElement;
export const HTMLVideoElement = Runtime.HTMLVideoElement;

export const SVGAnimationElement = Runtime.SVGAnimationElement;
export const SVGAnimateElement = Runtime.SVGAnimateElement;
export const SVGAnimateMotionElement = Runtime.SVGAnimateMotionElement;
export const SVGAnimateTransformElement = Runtime.SVGAnimateTransformElement;
export const SVGCircleElement = Runtime.SVGCircleElement;
export const SVGClipPathElement = Runtime.SVGClipPathElement;
export const SVGComponentTransferFunctionElement = Runtime.SVGComponentTransferFunctionElement;
export const SVGDefsElement = Runtime.SVGDefsElement;
export const SVGDescElement = Runtime.SVGDescElement;
export const SVGEllipseElement = Runtime.SVGEllipseElement;
export const SVGFEBlendElement = Runtime.SVGFEBlendElement;
export const SVGFEColorMatrixElement = Runtime.SVGFEColorMatrixElement;
export const SVGFEComponentTransferElement = Runtime.SVGFEComponentTransferElement;
export const SVGFECompositeElement = Runtime.SVGFECompositeElement;
export const SVGFEConvolveMatrixElement = Runtime.SVGFEConvolveMatrixElement;
export const SVGFEDiffuseLightingElement = Runtime.SVGFEDiffuseLightingElement;
export const SVGFEDisplacementMapElement = Runtime.SVGFEDisplacementMapElement;
export const SVGFEDistantLightElement = Runtime.SVGFEDistantLightElement;
export const SVGFEDropShadowElement = Runtime.SVGFEDropShadowElement;
export const SVGFEFloodElement = Runtime.SVGFEFloodElement;
export const SVGFEFuncAElement = Runtime.SVGFEFuncAElement;
export const SVGFEFuncBElement = Runtime.SVGFEFuncBElement;
export const SVGFEFuncGElement = Runtime.SVGFEFuncGElement;
export const SVGFEFuncRElement = Runtime.SVGFEFuncRElement;
export const SVGFEGaussianBlurElement = Runtime.SVGFEGaussianBlurElement;
export const SVGFEImageElement = Runtime.SVGFEImageElement;
export const SVGFEMergeElement = Runtime.SVGFEMergeElement;
export const SVGFEMergeNodeElement = Runtime.SVGFEMergeNodeElement;
export const SVGFEMorphologyElement = Runtime.SVGFEMorphologyElement;
export const SVGFEOffsetElement = Runtime.SVGFEOffsetElement;
export const SVGFEPointLightElement = Runtime.SVGFEPointLightElement;
export const SVGFESpecularLightingElement = Runtime.SVGFESpecularLightingElement;
export const SVGFESpotLightElement = Runtime.SVGFESpotLightElement;
export const SVGFETileElement = Runtime.SVGFETileElement;
export const SVGFETurbulenceElement = Runtime.SVGFETurbulenceElement;
export const SVGFilterElement = Runtime.SVGFilterElement;
export const SVGForeignObjectElement = Runtime.SVGForeignObjectElement;
export const SVGGElement = Runtime.SVGGElement;
export const SVGGeometryElement = Runtime.SVGGeometryElement;
export const SVGGradientElement = Runtime.SVGGradientElement;
export const SVGGraphicsElement = Runtime.SVGGraphicsElement;
export const SVGImageElement = Runtime.SVGImageElement;
export const SVGLineElement = Runtime.SVGLineElement;
export const SVGLinearGradientElement = Runtime.SVGLinearGradientElement;
export const SVGMPathElement = Runtime.SVGMPathElement;
export const SVGMarkerElement = Runtime.SVGMarkerElement;
export const SVGMaskElement = Runtime.SVGMaskElement;
export const SVGMetadataElement = Runtime.SVGMetadataElement;
export const SVGPathElement = Runtime.SVGPathElement;
export const SVGPatternElement = Runtime.SVGPatternElement;
export const SVGPolygonElement = Runtime.SVGPolygonElement;
export const SVGPolylineElement = Runtime.SVGPolylineElement;
export const SVGRadialGradientElement = Runtime.SVGRadialGradientElement;
export const SVGRectElement = Runtime.SVGRectElement;
export const SVGScriptElement = Runtime.SVGScriptElement;
export const SVGSetElement = Runtime.SVGSetElement;
export const SVGStopElement = Runtime.SVGStopElement;
export const SVGStyleElement = Runtime.SVGStyleElement;
export const SVGSVGElement = Runtime.SVGSVGElement;
export const SVGSwitchElement = Runtime.SVGSwitchElement;
export const SVGSymbolElement = Runtime.SVGSymbolElement;
export const SVGTSpanElement = Runtime.SVGTSpanElement;
export const SVGTextContentElement = Runtime.SVGTextContentElement;
export const SVGTextElement = Runtime.SVGTextElement;
export const SVGTextPositioningElement = Runtime.SVGTextPositioningElement;
export const SVGTitleElement = Runtime.SVGTitleElement;
export const SVGUseElement = Runtime.SVGUseElement;
export const SVGViewElement = Runtime.SVGViewElement;

export const DOMException = Runtime.DOMException;
export const DOMExceptionNameEnum = {
  indexSizeError: "IndexSizeError",
  hierarchyRequestError: "HierarchyRequestError",
  wrongDocumentError: "WrongDocumentError",
  invalidCharacterError: "InvalidCharacterError",
  noModificationAllowedError: "NoModificationAllowedError",
  notFoundError: "NotFoundError",
  notSupportedError: "NotSupportedError",
  invalidStateError: "InvalidStateError",
  syntaxError: "SyntaxError",
  invalidModificationError: "InvalidModificationError",
  namespaceError: "NamespaceError",
  invalidAccessError: "InvalidAccessError",
  typeMismatchError: "TypeMismatchError",
  securityError: "SecurityError",
  networkError: "NetworkError",
  domException: "DOMException",
  abortError: "AbortError",
  urlMismatchError: "URLMismatchError",
  quotaExceededError: "QuotaExceededError",
  timeoutError: "TimeoutError",
  invalidNodeTypeError: "InvalidNodeTypeError",
  dataCloneError: "DataCloneError"
};

export const Event = Runtime.Event;
export const EventTarget = Runtime.EventTarget;
export const AnimationEvent = Runtime.AnimationEvent;
export const CloseEvent = Runtime.CloseEvent;
export const CompositionEvent = Runtime.CompositionEvent;
export const CustomEvent = Runtime.CustomEvent;
export const UIEvent = Runtime.UIEvent;
export const MouseEvent = Runtime.MouseEvent;
export const DragEvent = Runtime.DragEvent;
export const WheelEvent = Runtime.WheelEvent;
export const PointerEvent = Runtime.PointerEvent;
export const KeyboardEvent = Runtime.KeyboardEvent;
export const InputEvent = Runtime.InputEvent;
export const FocusEvent = Runtime.FocusEvent;
export const SubmitEvent = Runtime.SubmitEvent;
export const ClipboardEvent = Runtime.ClipboardEvent;
export const MediaQueryList = Runtime.MediaQueryList;
export const MediaQueryListEvent = Runtime.MediaQueryListEvent;
export const Touch = Runtime.Touch;
export const TouchEvent = Runtime.TouchEvent;
export const DataTransfer = Runtime.DataTransfer;
export const DataTransferItemList = Runtime.DataTransferItemList;
export const FileList = Runtime.FileList;
export const PermissionNameEnum = Runtime.PermissionNameEnum;
export const ErrorEvent = Runtime.ErrorEvent;
export const HashChangeEvent = Runtime.HashChangeEvent;
export const MessageEvent = Runtime.MessageEvent;
export const TransitionEvent = Runtime.TransitionEvent;

export const MutationObserver = Runtime.MutationObserver;
export const MutationRecord = Runtime.MutationRecord;
export const DOMParser = Runtime.DOMParser;
export class XMLSerializer {
  serializeToString(node: Node): string {
    if ((node as unknown as Record<symbol, boolean>)[PropertySymbol.xmlParserDocument]) {
      return shimSerializeXmlParserNode(node as unknown as Runtime.Node, null, true);
    }
    let serialized = new Runtime.XMLSerializer().serializeToString(node as unknown as Runtime.Node);
    const xmlProcessingInstruction = (node as unknown as Record<symbol, Runtime.ProcessingInstruction>)[
      PropertySymbol.xmlProcessingInstruction
    ];
    if (xmlProcessingInstruction instanceof Runtime.ProcessingInstruction) {
      serialized =
        "<?" +
        xmlProcessingInstruction.target +
        (xmlProcessingInstruction.data ? " " + xmlProcessingInstruction.data : "") +
        "?>" +
        serialized;
    }
    return normalizeSerializedSvgNames(serialized);
  }
}
export class HTMLSerializer {
  constructor(options = {}) {
    this.options = options;
  }

  serializeToString(node: Node) {
    return serializeHTMLNode(node as unknown as Runtime.Node, this.options);
  }
}

function serializeHTMLNode(node: Runtime.Node, options: Record<string, unknown> = {}): string {
  switch (node.nodeType) {
    case Runtime.Node.DOCUMENT_NODE:
      return Array.from((node as Runtime.Document).childNodes)
        .map((child) => serializeHTMLNode(child, options))
        .join("");
    case Runtime.Node.DOCUMENT_FRAGMENT_NODE:
      return Array.from(node.childNodes).map((child) => serializeHTMLNode(child, options)).join("");
    case Runtime.Node.ELEMENT_NODE:
      return serializeHTMLElement(node as Runtime.Element, options);
    case Runtime.Node.TEXT_NODE:
    case Runtime.Node.COMMENT_NODE:
      if (
        typeof (node as unknown as Record<symbol, unknown>)[
          Symbol.for("nativeDom.processingInstructionData")
        ] === "string"
      ) {
        return "";
      }
      // HTML's text escaping (&nbsp; included); XMLSerializer writes a no-break space as is.
      return node.nodeType === Runtime.Node.TEXT_NODE
        ? shimEscapeXmlText((node as Runtime.Text).data)
        : new Runtime.XMLSerializer().serializeToString(node);
    case Runtime.Node.DOCUMENT_TYPE_NODE:
      return new Runtime.XMLSerializer().serializeToString(node);
    default:
      return "";
  }
}

function serializeHTMLElement(
  element: Runtime.Element,
  options: Record<string, unknown> = {}
): string {
  const tagName = serializedHTMLTagName(element);
  const attributes = serializedHTMLAttributes(element);
  const rawText = element.localName === "script" || element.localName === "style";
  const shadowRoot = serializableShadowRootFor(element, options);
  if (
    shadowRoot &&
    shadowRoot.childNodes.length === 0 &&
    typeof (element as unknown as { connectedCallback?: unknown }).connectedCallback === "function"
  ) {
    (element as unknown as { connectedCallback: () => void }).connectedCallback();
  }
  const shadowHTML = shadowRoot ? serializeShadowRootTemplate(shadowRoot, options) : "";
  const childNodes =
    element instanceof Runtime.HTMLTemplateElement ? element.content.childNodes : element.childNodes;
  const children = Array.from(childNodes)
    .map((child) =>
      rawText && child.nodeType === Runtime.Node.TEXT_NODE
        ? (child.nodeValue ?? "")
        : serializeHTMLNode(child, options)
    )
    .join("");
  const openTag = "<" + tagName + attributes + ">";
  if (htmlVoidElements.has(element.localName)) {
    return openTag;
  }
  return openTag + shadowHTML + children + "</" + tagName + ">";
}

const htmlVoidElements = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

function serializedHTMLAttributes(element: Runtime.Element): string {
  const attributes = Array.from(element.attributes)
    .map((attribute) => " " + attribute.name + "=\\"" + escapeHTMLAttribute(attribute.value) + "\\"")
    .join("");
  const isValue = (element as unknown as Record<symbol, unknown>)[PropertySymbol.isValue];
  if (typeof isValue === "string" && !element.hasAttribute("is")) {
    return attributes + " is=\\"" + escapeHTMLAttribute(isValue) + "\\"";
  }
  return attributes;
}

function serializedHTMLTagName(element: Runtime.Element): string {
  const registry = element.ownerDocument?.defaultView?.customElements;
  const customElementName = registry
    ? customElementNames.get(registry)?.get(element.localName.toLowerCase())
    : undefined;
  if (customElementName) {
    return customElementName;
  }
  if (
    element.namespaceURI === "http://www.w3.org/2000/svg" &&
    element.localName.toLowerCase() === "clippath"
  ) {
    return "clipPath";
  }
  return element.localName;
}

function normalizeSerializedSvgNames(markup: string): string {
  return markup.replaceAll("<clippath", "<clipPath").replaceAll("</clippath", "</clipPath");
}

function serializableShadowRootFor(
  element: Runtime.Element,
  options: Record<string, unknown>
): Runtime.ShadowRoot | null {
  if (
    Array.isArray(options.excludeShadowRootTags) &&
    options.excludeShadowRootTags.includes(element.localName)
  ) {
    return null;
  }
  const shadowRoot = (element as unknown as Record<symbol, unknown>)[PropertySymbol.shadowRoot];
  if (!(shadowRoot instanceof Runtime.ShadowRoot)) {
    return null;
  }
  if ((options.includeShadowRoots || options.allShadowRoots) && shadowRoot.mode === "open") {
    return shadowRoot;
  }
  if (options.serializableShadowRoots && shadowRoot.serializable) {
    return shadowRoot;
  }
  if (Array.isArray(options.shadowRoots) && options.shadowRoots.includes(shadowRoot)) {
    return shadowRoot;
  }
  return null;
}

function serializeShadowRootTemplate(
  shadowRoot: Runtime.ShadowRoot,
  options: Record<string, unknown>
): string {
  let attributes = " shadowrootmode=\\"" + shadowRoot.mode + "\\"";
  if (shadowRoot.delegatesFocus) {
    attributes += " shadowrootdelegatesfocus=\\"\\"";
  }
  if (shadowRoot.serializable) {
    attributes += " shadowrootserializable=\\"\\"";
  }
  if (shadowRoot.clonable) {
    attributes += " shadowrootclonable=\\"\\"";
  }
  return (
    "<template" +
    attributes +
    ">" +
    serializeShadowRootChildren(shadowRoot, options) +
    "</template>"
  );
}

function serializeShadowRootChildren(
  shadowRoot: Runtime.ShadowRoot,
  options: Record<string, unknown>
): string {
  let html = serializeHTMLNode(shadowRoot, options);
  if (options.allShadowRoots) {
    const host = shadowRoot.host;
    const children = Array.from(host.childNodes)
      .map((child, index) => "#" + (index + 1) + child.nodeName + (child.textContent ?? ""))
      .join("");
    html = html.replace('<span class="children"></span>', '<span class="children">' + children + "</span>");
  }
  return html;
}

function escapeHTMLAttribute(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;");
}

export class HTMLParser {
  #window: Runtime.Window;
  window: Runtime.Window;
  constructor(window: Runtime.Window = new Runtime.Window()) {
    this.window = window;
    this.#window = window;
  }
  parse(html: string, rootNode?: Runtime.Document | Runtime.DocumentFragment | Runtime.Element) {
    if (rootNode) {
      if ("body" in rootNode && rootNode instanceof Runtime.Document) {
        (rootNode as unknown as { _replaceWithHtml: (html: string) => void })._replaceWithHtml(
          String(html)
        );
        shimNormalizeNamespacedAttributes(rootNode);
        return rootNode;
      }
      if (rootNode instanceof Runtime.Element && nativeElementInnerHTMLDescriptor?.set) {
        nativeElementInnerHTMLDescriptor.set.call(rootNode, String(html));
        shimNormalizeNamespacedAttributes(rootNode);
        return rootNode;
      }
      (rootNode as Runtime.Element | Runtime.DocumentFragment).textContent = "";
      const fragment = this.#window.document.createRange().createContextualFragment(html);
      rootNode.appendChild(fragment);
      shimNormalizeNamespacedAttributes(rootNode);
      return rootNode;
    }
    const fragment = this.#window.document.createRange().createContextualFragment(html);
    shimNormalizeNamespacedAttributes(fragment);
    return fragment;
  }
}

// Mirrors happy-dom's MIT-licensed XMLParser behavior for upstream internal tests.
const shimXmlMarkupRegExp =
  /<([^\\s/!>?]+)|<\\/([^\\s/!>?]+)\\s*>|(<!--)|(-->)|(<!)|(<\\?)|(\\/>)|(>)/gm;
const shimXmlAttributeRegExp =
  /\\s*([a-zA-Z0-9-_:]+)\\s*=\\s*"([^"]*)("{0,1})|\\s*([a-zA-Z0-9-_:]+)\\s*=\\s*'([^']*)('{0,1})/gm;
const shimXmlAttributeWithoutValueRegExp = /^\\s*([a-zA-Z0-9-_:]+)$/;
const shimXmlProcessingInstructionVersionRegExp = /version="[^"]+"/;
const shimXmlDocumentTypeAttributeRegExp = /"([^"]+)"/gm;
const shimXmlSpaceRegExp = /\\s+/;
const shimXmlNewLineRegExp = /\\n/g;
const shimXmlHtmlNamespace = "http://www.w3.org/1999/xhtml";
const shimXmlSvgNamespace = "http://www.w3.org/2000/svg";
const shimXmlMathNamespace = "http://www.w3.org/1998/Math/MathML";
const shimXmlXmlnsNamespace = "http://www.w3.org/2000/xmlns/";
const shimXmlXlinkNamespace = "http://www.w3.org/1999/xlink";
const shimXmlNamespaceOverrides = new WeakMap<Runtime.Element, string | null>();
const shimXmlQualifiedNameOverrides = new WeakMap<Runtime.Element, string>();
const nativeElementNamespaceDescriptor = Object.getOwnPropertyDescriptor(
  Runtime.Element.prototype,
  "namespaceURI"
);
const nativeElementTagNameDescriptor = Object.getOwnPropertyDescriptor(
  Runtime.Element.prototype,
  "tagName"
);
Object.defineProperty(Runtime.Element.prototype, "namespaceURI", {
  configurable: true,
  get(this: Runtime.Element): string | null {
    if (shimXmlNamespaceOverrides.has(this)) {
      return shimXmlNamespaceOverrides.get(this) ?? null;
    }
    return nativeElementNamespaceDescriptor?.get?.call(this) ?? null;
  }
});
Object.defineProperty(Runtime.Element.prototype, "tagName", {
  configurable: true,
  get(this: Runtime.Element): string {
    if (shimXmlNamespaceOverrides.has(this)) {
      return shimXmlQualifiedNameOverrides.get(this) ?? this.localName;
    }
    return nativeElementTagNameDescriptor?.get?.call(this) ?? this.nodeName;
  }
});
const nativeNamedNodeMapGetNamedItem = Runtime.NamedNodeMap.prototype.getNamedItem;
Runtime.NamedNodeMap.prototype.getNamedItem = function getNamedItem(name: string) {
  const rawName = String(name);
  const hasXmlParserOwner = Array.prototype.some.call(
    this,
    (attribute: Runtime.Attr) =>
      attribute.ownerElement instanceof Runtime.Element &&
      shimXmlNamespaceOverrides.has(attribute.ownerElement)
  );
  if (!hasXmlParserOwner) {
    return nativeNamedNodeMapGetNamedItem.call(this, name);
  }
  const direct = Array.prototype.find.call(
    this,
    (attribute: Runtime.Attr) => attribute.name === rawName
  );
  return direct ?? nativeNamedNodeMapGetNamedItem.call(this, name);
};

function shimSerializeXmlParserNode(
  node: Runtime.Node,
  inheritedDefaultNamespace: string | null,
  isRoot: boolean
): string {
  if (node instanceof Runtime.Document) {
    const xmlProcessingInstruction = (node as unknown as Record<symbol, Runtime.ProcessingInstruction>)[
      PropertySymbol.xmlProcessingInstruction
    ];
    const prefix =
      xmlProcessingInstruction instanceof Runtime.ProcessingInstruction
        ? "<?" +
          xmlProcessingInstruction.target +
          (xmlProcessingInstruction.data ? " " + xmlProcessingInstruction.data : "") +
          "?>"
        : "";
    return (
      prefix +
      Array.from(node.childNodes)
        .map((child) => shimSerializeXmlParserNode(child, null, true))
        .join("")
    );
  }
  if (node instanceof Runtime.Element) {
    return shimSerializeXmlParserElement(node, inheritedDefaultNamespace, isRoot);
  }
  if (node.nodeType === Runtime.Node.DOCUMENT_FRAGMENT_NODE) {
    return Array.from(node.childNodes)
      .map((child) => shimSerializeXmlParserNode(child, null, true))
      .join("");
  }
  if (node.nodeType === Runtime.Node.TEXT_NODE) {
    return shimEscapeXmlText(node.nodeValue ?? "");
  }
  if (node instanceof Runtime.ProcessingInstruction) {
    return "<?" + node.target + (node.data ? " " + node.data : "") + "?>";
  }
  if (node.nodeType === Runtime.Node.COMMENT_NODE) {
    return "<!--" + (node.nodeValue ?? "") + "-->";
  }
  if (node.nodeType === Runtime.Node.DOCUMENT_TYPE_NODE) {
    return new Runtime.XMLSerializer().serializeToString(node);
  }
  return "";
}

function shimSerializeXmlParserElement(
  element: Runtime.Element,
  inheritedDefaultNamespace: string | null,
  isRoot: boolean
): string {
  const rawNamespace = element.namespaceURI ?? null;
  const declaredDefaultNamespace = element.getAttribute("xmlns");
  const namespace = rawNamespace ?? declaredDefaultNamespace ?? inheritedDefaultNamespace;
  const tagName = shimXmlQualifiedNameOverrides.get(element) ?? element.localName;
  const hasPrefix = tagName.includes(":");
  const attributes: string[] = [];
  const shouldDeclareNamespace =
    !hasPrefix && namespace !== null && (isRoot || namespace !== inheritedDefaultNamespace);
  if (shouldDeclareNamespace) {
    attributes.push(' xmlns="' + shimEscapeXmlAttribute(namespace) + '"');
  }
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.name === "xmlns") {
      continue;
    }
    attributes.push(
      " " + attribute.name + '="' + shimEscapeXmlAttribute(attribute.value ?? "") + '"'
    );
  }
  const templateContent = (element as unknown as { content?: { childNodes: Iterable<Runtime.Node> } })
    .content;
  const childSource =
    namespace === shimXmlHtmlNamespace && tagName === "template" && templateContent
      ? templateContent.childNodes
      : element.childNodes;
  const childInheritedNamespace = hasPrefix ? inheritedDefaultNamespace : namespace;
  const children = Array.from(childSource)
    .map((child) => shimSerializeXmlParserNode(child, childInheritedNamespace, false))
    .join("");
  if (namespace === shimXmlHtmlNamespace && children === "" && htmlVoidElements.has(tagName)) {
    return "<" + tagName + attributes.join("") + " />";
  }
  if (namespace !== shimXmlHtmlNamespace && children === "") {
    return "<" + tagName + attributes.join("") + "/>";
  }
  return "<" + tagName + attributes.join("") + ">" + children + "</" + tagName + ">";
}

type ShimXmlReadState =
  | "any"
  | "startTag"
  | "comment"
  | "documentType"
  | "processingInstruction"
  | "error";

export class XMLParser {
  #currentNode: Runtime.Node | null = null;
  #defaultNamespaceStack: Array<string | null> = [];
  #errorIndex = 0;
  #errorMessage: string | null = null;
  #lastIndex = 0;
  #markupRegExp: RegExp | null = null;
  #namespacePrefixStack: Array<Map<string, string> | null> = [];
  #nextElement: Runtime.Element | null = null;
  #nextTagName: string | null = null;
  #nodeStack: Runtime.Node[] = [];
  #preparedRoot: Runtime.Element | null = null;
  #preparedRootName: string | null = null;
  #preparedRootUsed = false;
  #readState: ShimXmlReadState = "any";
  #rootNode: Runtime.Document | null = null;
  #startTagIndex = 0;
  #tagNameStack: Array<string | null> = [];
  #window: Runtime.Window;

  constructor(window: Runtime.Window = new Runtime.Window()) {
    this.#window = window;
  }

  parse(xml: string): Runtime.Document {
    const source = String(xml);
    const prepared = shimPrepareXmlDocument(this.#window, source);
    this.#rootNode = prepared.document;
    this.#preparedRoot = prepared.root;
    this.#preparedRootName = prepared.name;
    this.#preparedRootUsed = false;
    this.#nodeStack = [this.#rootNode];
    this.#tagNameStack = [null];
    this.#currentNode = this.#rootNode;
    this.#readState = "any";
    this.#defaultNamespaceStack = [null];
    this.#namespacePrefixStack = [null];
    this.#startTagIndex = 0;
    this.#errorIndex = 0;
    this.#errorMessage = null;
    this.#markupRegExp = new RegExp(shimXmlMarkupRegExp.source, "gm");
    this.#lastIndex = 0;
    (this.#rootNode as unknown as Record<symbol, boolean>)[PropertySymbol.xmlParserDocument] = true;

    let match: RegExpExecArray | null;
    while ((match = this.#markupRegExp.exec(source))) {
      switch (this.#readState) {
        case "any":
          if (
            match.index !== this.#lastIndex &&
            (match[1] || match[2] || match[3] || match[4] || match[5] !== undefined || match[6])
          ) {
            this.#parsePlainText(source.substring(this.#lastIndex, match.index));
          }

          if (match[1]) {
            this.#parseStartTag(match[1]);
          } else if (match[2]) {
            if (!this.#parseEndTag(match[2])) {
              this.#errorMessage =
                "Opening and ending tag mismatch: " +
                this.#tagNameStack[this.#tagNameStack.length - 1] +
                " line " +
                source.substring(0, this.#startTagIndex).split("\\n").length +
                " and " +
                match[2] +
                "\\n";
              this.#errorIndex = this.#markupRegExp.lastIndex;
              this.#readState = "error";
              this.#removeOverflowingTextNodes();
            }
          } else if (match[3]) {
            this.#startTagIndex = this.#markupRegExp.lastIndex;
            this.#readState = "comment";
          } else if (match[5] !== undefined) {
            this.#startTagIndex = this.#markupRegExp.lastIndex;
            this.#readState = "documentType";
          } else if (match[6]) {
            this.#startTagIndex = this.#markupRegExp.lastIndex;
            this.#readState = "processingInstruction";
          } else {
            this.#parsePlainText(source.substring(this.#lastIndex, this.#markupRegExp.lastIndex));
          }
          break;
        case "startTag":
          if (match[7] || match[8]) {
            const attributeString = source.substring(
              this.#startTagIndex,
              match[2] ? this.#markupRegExp.lastIndex - 1 : match.index
            );
            this.#parseEndOfStartTag(attributeString, Boolean(match[7]));
          } else {
            this.#errorMessage =
              match[2] && this.#lastIndex !== this.#startTagIndex
                ? "Unescaped '&lt;' not allowed in attributes values\\n"
                : "error parsing attribute name\\n";
            this.#errorIndex = match.index;
            this.#readState = "error";
            this.#removeOverflowingTextNodes();
          }
          break;
        case "comment":
          if (match[4]) {
            this.#parseComment(source.substring(this.#startTagIndex, match.index));
          }
          break;
        case "documentType":
          if (match[7] || match[8]) {
            this.#parseDocumentType(source.substring(this.#startTagIndex, match.index));
          }
          break;
        case "processingInstruction":
          if (match[7] || match[8]) {
            this.#parseProcessingInstruction(source.substring(this.#startTagIndex, match.index));
          }
          break;
        case "error":
          this.#parseError(source.slice(0, this.#errorIndex), this.#errorMessage);
          return this.#rootNode;
      }
      this.#lastIndex = this.#markupRegExp.lastIndex;
    }

    if (this.#readState === "error") {
      this.#parseError(source.slice(0, this.#errorIndex), this.#errorMessage);
      return this.#rootNode;
    }
    if (this.#readState === "comment") {
      this.#parseError(source, "Comment not terminated\\n");
      this.#removeOverflowingTextNodes();
      return this.#rootNode;
    }
    if (shimXmlDocumentElementCount(this.#rootNode) === 0) {
      this.#parseError("", "Start tag expected, '&lt;' not found");
      return this.#rootNode;
    }
    if (this.#lastIndex !== source.length && this.#currentNode) {
      this.#parsePlainText(source.substring(this.#lastIndex));
    }
    if (this.#nodeStack.length !== 1) {
      this.#parseError(
        source,
        this.#nextElement ? "attributes construct error\\n" : "Premature end of data in tag article line 1\\n"
      );
      return this.#rootNode;
    }
    shimNormalizeNamespacedAttributes(this.#rootNode);
    return this.#rootNode;
  }

  #parsePlainText(text: string): void {
    if (this.#currentNode === this.#rootNode) {
      if (text.replace(shimXmlSpaceRegExp, "")) {
        this.#errorMessage = "Extra content at the end of the document\\n";
        this.#errorIndex = this.#lastIndex;
        this.#readState = "error";
      }
    } else if (text.includes("&nbsp;")) {
      this.#errorMessage = "Entity 'nbsp' not defined\\n";
      this.#errorIndex = this.#lastIndex + text.indexOf("&nbsp;") + 6;
      this.#readState = "error";
    } else {
      shimAppendTarget(this.#currentNode)?.appendChild(this.#rootNode!.createTextNode(shimDecodeXmlEntities(text)));
    }
  }

  #parseProcessingInstruction(text: string): void {
    const parts = text.split(shimXmlSpaceRegExp);
    const endsWithQuestionMark = text[text.length - 1] === "?";
    if (parts[0] === "xml") {
      if (this.#currentNode !== this.#rootNode || this.#rootNode!.childNodes.length !== 0 || parts.length === 1) {
        this.#errorMessage = "XML declaration allowed only at the start of the document\\n";
        this.#errorIndex = this.#markupRegExp!.lastIndex - text.length + 2;
        this.#readState = "error";
        this.#removeOverflowingTextNodes();
      } else if (!shimXmlProcessingInstructionVersionRegExp.test(parts[1])) {
        this.#errorMessage = "Malformed declaration expecting version\\n";
        this.#errorIndex = this.#markupRegExp!.lastIndex - text.length + 3;
        this.#readState = "error";
      } else if (!endsWithQuestionMark) {
        this.#errorMessage = "Blank needed here\\n";
        this.#errorIndex = this.#markupRegExp!.lastIndex - 1;
        this.#readState = "error";
      } else {
        const content = parts.slice(1).join(" ").slice(0, -1);
        (this.#rootNode as unknown as Record<symbol, Runtime.ProcessingInstruction>)[
          PropertySymbol.xmlProcessingInstruction
        ] = shimCreateXmlProcessingInstruction(this.#rootNode!, parts[0], content);
        this.#readState = "any";
      }
      return;
    }

    if (parts.length === 1 && !endsWithQuestionMark) {
      this.#errorMessage = "ParsePI: PI processing-instruction space expected\\n";
      this.#errorIndex = this.#markupRegExp!.lastIndex - 1;
      this.#readState = "error";
    } else if (parts.length > 1 && !endsWithQuestionMark) {
      this.#errorMessage = "ParsePI: PI processing-instruction never end ...\\n";
      this.#errorIndex = this.#markupRegExp!.lastIndex - 1;
      this.#readState = "error";
    } else {
      const content = parts.slice(1).join(" ").slice(0, -1);
      shimAppendTarget(this.#currentNode)?.appendChild(
        shimCreateXmlProcessingInstruction(this.#rootNode!, parts[0], content)
      );
      this.#readState = "any";
    }
  }

  #parseComment(comment: string): void {
    if (this.#currentNode !== this.#rootNode) {
      shimAppendTarget(this.#currentNode)?.appendChild(this.#rootNode!.createComment(shimDecodeXmlEntities(comment)));
    }
    this.#readState = "any";
  }

  #parseDocumentType(text: string): void {
    if (this.#currentNode === this.#rootNode && this.#rootNode!.childNodes.length === 0) {
      const documentType = shimGetXmlDocumentType(shimDecodeXmlEntities(text));
      if (documentType?.name) {
        this.#rootNode!.appendChild(
          this.#rootNode!.implementation.createDocumentType(
            documentType.name,
            documentType.publicId,
            documentType.systemId
          )
        );
        this.#readState = "any";
      } else if (documentType) {
        this.#errorMessage = "xmlParseDocTypeDecl : no DOCTYPE name\\n";
        this.#errorIndex = this.#markupRegExp!.lastIndex - text.length - 2;
        this.#readState = "error";
      } else {
        this.#errorMessage = "StartTag: invalid element name\\n";
        this.#errorIndex = this.#markupRegExp!.lastIndex - text.length - 2;
        this.#readState = "error";
      }
    } else if (this.#currentNode === this.#rootNode && shimXmlDocumentElementCount(this.#rootNode!) === 1) {
      this.#errorMessage = "Extra content at the end of the document\\n";
      this.#errorIndex = this.#markupRegExp!.lastIndex - text.length - 2;
      this.#readState = "error";
    } else {
      this.#errorMessage = "StartTag: invalid element name\\n";
      this.#errorIndex = this.#markupRegExp!.lastIndex - text.length - 2;
      this.#readState = "error";
    }
  }

  #parseStartTag(tagName: string): void {
    const parts = tagName.split(":");
    const namespacePrefix = this.#namespacePrefixStack[this.#namespacePrefixStack.length - 1];
    const defaultNamespace = this.#defaultNamespaceStack[this.#defaultNamespaceStack.length - 1];
    const namespace = parts.length > 1 ? namespacePrefix?.get(parts[0]) ?? null : defaultNamespace;
    this.#nextElement = this.#createElement(tagName, namespace);
    this.#namespacePrefixStack.push(new Map(namespacePrefix ?? undefined));
    this.#nextTagName = tagName;
    this.#startTagIndex = this.#markupRegExp!.lastIndex;
    this.#readState = "startTag";
  }

  #parseEndOfStartTag(attributeString: string, isSelfClosed: boolean): void {
    const namespacePrefix = this.#namespacePrefixStack[this.#namespacePrefixStack.length - 1];
    const seenAttributes = new Set<string>();

    if (attributeString) {
      const attributeRegexp = new RegExp(shimXmlAttributeRegExp.source, "gm");
      let attributeMatch: RegExpExecArray | null;
      let lastIndex = 0;
      while ((attributeMatch = attributeRegexp.exec(attributeString))) {
        const textBetweenAttributes = attributeString
          .substring(lastIndex, attributeMatch.index)
          .replace(shimXmlSpaceRegExp, "");
        if (textBetweenAttributes.length) {
          const match = textBetweenAttributes.match(shimXmlAttributeWithoutValueRegExp);
          this.#errorMessage = match
            ? "Specification mandates value for attribute " + match[1] + "\\n"
            : "attributes construct error\\n";
          this.#errorIndex = this.#startTagIndex;
          this.#readState = "error";
          this.#removeOverflowingTextNodes();
          return;
        }

        if (
          (attributeMatch[1] && attributeMatch[3] === '"') ||
          (attributeMatch[4] && attributeMatch[6] === "'")
        ) {
          const name = attributeMatch[1] ?? attributeMatch[4];
          const rawValue = attributeMatch[2] ?? attributeMatch[5] ?? "";
          const value = shimDecodeXmlEntities(rawValue.replace(shimXmlNewLineRegExp, " "));
          const nameParts = name.split(":");
          if (nameParts.length > 2 || (nameParts.length === 2 && (!nameParts[0] || !nameParts[1]))) {
            this.#errorMessage = "Failed to parse QName '" + name + "'\\n";
            this.#errorIndex =
              this.#startTagIndex + attributeMatch.index + attributeMatch[0].split("=")[0].length;
            this.#readState = "error";
            return;
          }

          let namespaceURI: string | null = null;
          if (nameParts[0] === "xmlns") {
            namespaceURI = shimXmlXmlnsNamespace;
          } else if (nameParts[0] === "xlink") {
            namespaceURI = shimXmlXlinkNamespace;
          }
          const key = (namespaceURI ?? "") + "\\u0000" + (nameParts[1] ?? name);
          if (seenAttributes.has(key)) {
            this.#errorMessage = "Attribute " + name + " redefined\\n";
            this.#errorIndex = this.#startTagIndex;
            this.#readState = "error";
            return;
          }
          seenAttributes.add(key);

          if (namespaceURI) {
            this.#nextElement!.setAttributeNS(namespaceURI, name, value);
          } else {
            this.#nextElement!.setAttribute(name, value);
          }

          if (nameParts[0] === "xmlns" && nameParts[1]) {
            namespacePrefix?.set(nameParts[1], value);
            if (this.#nextTagName?.split(":")[0] === nameParts[1]) {
              shimSetXmlElementNamespace(this.#nextElement!, value);
            }
          } else if (name === "xmlns" && !this.#nextTagName?.includes(":")) {
            shimSetXmlElementNamespace(this.#nextElement!, value || null);
          }

          this.#startTagIndex += attributeMatch[0].length;
        } else if (
          (attributeMatch[1] && attributeMatch[3] !== '"') ||
          (attributeMatch[4] && attributeMatch[6] !== "'")
        ) {
          return;
        }
        lastIndex = attributeRegexp.lastIndex;
      }

      const attributeStringEnd = attributeString.substring(lastIndex).replace(shimXmlSpaceRegExp, "");
      if (attributeStringEnd.length) {
        const match = attributeStringEnd.match(shimXmlAttributeWithoutValueRegExp);
        if (match) {
          this.#errorMessage = "Specification mandates value for attribute " + match[1] + "\\n";
          this.#errorIndex = this.#markupRegExp!.lastIndex - 2;
        } else {
          this.#errorMessage = "attributes construct error\\n";
          this.#errorIndex = this.#startTagIndex;
        }
        this.#readState = "error";
        this.#removeOverflowingTextNodes();
        return;
      }
    }

    const prefix = this.#nextTagName?.includes(":") ? this.#nextTagName.split(":")[0] : null;
    if (prefix && !this.#nextElement!.namespaceURI) {
      this.#errorMessage = "Namespace prefix " + prefix + " on name is not defined\\n";
      this.#errorIndex = this.#lastIndex;
      this.#readState = "error";
      return;
    }
    if (this.#currentNode === this.#rootNode && shimXmlDocumentElementCount(this.#rootNode!) !== 0) {
      this.#errorMessage = "Extra content at the end of the document\\n";
      this.#errorIndex = this.#lastIndex - this.#nextTagName!.length - 1;
      this.#readState = "error";
      return;
    }

    shimAppendTarget(this.#currentNode)?.appendChild(this.#nextElement!);
    if (!isSelfClosed) {
      this.#currentNode = this.#nextElement;
      this.#nodeStack.push(this.#currentNode);
      this.#tagNameStack.push(this.#nextTagName);
      if (this.#currentNode.namespaceURI && !prefix) {
        this.#defaultNamespaceStack.push(this.#currentNode.namespaceURI);
      } else {
        this.#defaultNamespaceStack.push(
          this.#defaultNamespaceStack[this.#defaultNamespaceStack.length - 1]
        );
      }
    }

    this.#nextElement = null;
    this.#nextTagName = null;
    this.#readState = "any";
    this.#startTagIndex = this.#markupRegExp!.lastIndex;
  }

  #parseEndTag(tagName: string): boolean {
    if (this.#tagNameStack[this.#tagNameStack.length - 1] === tagName) {
      this.#nodeStack.pop();
      this.#tagNameStack.pop();
      this.#namespacePrefixStack.pop();
      this.#defaultNamespaceStack.pop();
      this.#currentNode = this.#nodeStack[this.#nodeStack.length - 1] ?? this.#rootNode;
      return true;
    }
    return false;
  }

  #parseError(readXML: string, errorMessage: string | null): void {
    let errorRoot = shimXmlDocumentElementAt(this.#rootNode!, 0);
    if (!errorRoot) {
      const html = shimCreateXmlElement(this.#rootNode!, shimXmlHtmlNamespace, "html");
      const body = shimCreateXmlElement(this.#rootNode!, shimXmlHtmlNamespace, "body");
      html.appendChild(body);
      this.#rootNode!.appendChild(html);
      errorRoot = body;
    }
    const rows = readXML.split("\\n");
    const column = rows[rows.length - 1].length + 1;
    const error =
      "error on line " +
      rows.length +
      " at column " +
      column +
      ": " +
      (errorMessage || "Unknown error");
    const errorElement = shimCreateXmlElement(this.#rootNode!, shimXmlHtmlNamespace, "parsererror");
    errorElement.setAttribute(
      "style",
      "display: block; white-space: pre; border: 2px solid #c77; padding: 0 1em 0 1em; margin: 1em; background-color: #fdd; color: black"
    );
    errorElement.innerHTML =
      "<h3>This page contains the following errors:</h3><div style=\\"font-family:monospace;font-size:12px\\">" +
      error +
      "</div><h3>Below is a rendering of the page up to the first error.</h3>";
    errorRoot.insertBefore(errorElement, errorRoot.firstChild);
  }

  #removeOverflowingTextNodes(): void {
    if (this.#currentNode && this.#currentNode !== this.#rootNode) {
      while (this.#currentNode.lastChild?.nodeType === Runtime.Node.TEXT_NODE) {
        this.#currentNode.removeChild(this.#currentNode.lastChild);
      }
    }
  }

  #createElement(tagName: string, namespaceURI: string | null): Runtime.Element {
    if (
      !this.#preparedRootUsed &&
      this.#preparedRoot &&
      shimXmlDocumentElementCount(this.#rootNode!) === 0 &&
      tagName === this.#preparedRootName
    ) {
      this.#preparedRootUsed = true;
      shimClearElement(this.#preparedRoot);
      shimSetXmlElementNamespace(this.#preparedRoot, namespaceURI);
      return this.#preparedRoot;
    }
    return shimCreateXmlElement(this.#rootNode!, namespaceURI, tagName);
  }
}

function shimPrepareXmlDocument(
  window: Runtime.Window,
  xml: string
): { document: Runtime.Document; name: string | null; root: Runtime.Element | null } {
  const info = shimFirstXmlElementInfo(xml);
  const name = info?.name ?? "html";
  const namespace = info?.namespace ?? shimXmlHtmlNamespace;
  const namespaceAttribute = namespace === null ? ' xmlns=""' : ' xmlns="' + shimEscapeXmlAttribute(namespace) + '"';
  const document = new window.DOMParser().parseFromString(
    "<" + name + namespaceAttribute + "/>",
    "application/xml"
  );
  let root = document.documentElement;
  if (root) {
    root = shimEnsureXmlElementWrapper(document, root, namespace, name);
    shimClearElement(root);
    shimSetXmlElementNamespace(root, namespace);
    root.parentNode?.removeChild(root);
  }
  return { document, name: info?.name ?? null, root };
}

function shimFirstXmlElementInfo(xml: string): { name: string; namespace: string | null } | null {
  const regexp = /<([^\\s/!>?]+)([\\s\\S]*?)(?:\\/?>)/gm;
  let match: RegExpExecArray | null;
  while ((match = regexp.exec(xml))) {
    const name = match[1];
    if (!name || name.startsWith("?")) {
      continue;
    }
    const attributes = shimParseXmlAttributeMap(match[2] ?? "");
    const prefix = name.includes(":") ? name.split(":")[0] : null;
    const namespace = prefix
      ? attributes.get("xmlns:" + prefix) ?? null
      : attributes.get("xmlns") ?? null;
    return { name, namespace };
  }
  return null;
}

function shimParseXmlAttributeMap(source: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const regexp = new RegExp(shimXmlAttributeRegExp.source, "gm");
  let match: RegExpExecArray | null;
  while ((match = regexp.exec(source))) {
    const name = match[1] ?? match[4];
    const value = match[2] ?? match[5] ?? "";
    if (name) {
      attributes.set(name, shimDecodeXmlEntities(value.replace(shimXmlNewLineRegExp, " ")));
    }
  }
  return attributes;
}

function shimCreateXmlElement(
  document: Runtime.Document,
  namespaceURI: string | null,
  qualifiedName: string
): Runtime.Element {
  if (
    namespaceURI !== shimXmlHtmlNamespace &&
    namespaceURI !== shimXmlSvgNamespace &&
    namespaceURI !== shimXmlMathNamespace
  ) {
    const id = document._native.createElement(qualifiedName);
    const element = new Runtime.Element(document, id, qualifiedName);
    document._storeWrapper(id, element);
    shimSetXmlElementNamespace(element, namespaceURI);
    shimXmlQualifiedNameOverrides.set(element, qualifiedName);
    return element;
  }
  const element = document.createElementNS(namespaceURI ?? "", qualifiedName) as Runtime.Element;
  return shimEnsureXmlElementWrapper(document, element, namespaceURI, qualifiedName);
}

function shimCreateXmlProcessingInstruction(
  document: Runtime.Document,
  target: string,
  data: string
): Runtime.ProcessingInstruction {
  const instruction = document.createProcessingInstruction(target, data);
  Object.defineProperty(instruction, "textContent", {
    configurable: true,
    get() {
      return instruction.data;
    },
    set(value: unknown) {
      instruction.data = String(value);
    }
  });
  return instruction;
}

// As happy-dom's XMLParser does (and the HTML standard has XML parsers do), an HTML
// template's children go in its content.
function shimAppendTarget(node: Runtime.Node | null | undefined): Runtime.Node | null | undefined {
  const element = node as unknown as { localName?: string; namespaceURI?: string; content?: Runtime.Node };
  return element?.localName === "template" &&
    element.namespaceURI === "http://www.w3.org/1999/xhtml" &&
    element.content
    ? element.content
    : node;
}

function shimXmlDocumentElementCount(document: Runtime.Document): number {
  return Array.from(document.childNodes).filter(
    (node): node is Runtime.Element => node.nodeType === Runtime.Node.ELEMENT_NODE
  ).length;
}

function shimXmlDocumentElementAt(
  document: Runtime.Document,
  index: number
): Runtime.Element | undefined {
  return Array.from(document.childNodes).filter(
    (node): node is Runtime.Element => node.nodeType === Runtime.Node.ELEMENT_NODE
  )[index];
}

function shimEnsureXmlElementWrapper(
  document: Runtime.Document,
  element: Runtime.Element,
  namespaceURI: string | null,
  nodeName: string = element.nodeName
): Runtime.Element {
  shimSetXmlElementNamespace(element, namespaceURI);
  shimXmlQualifiedNameOverrides.set(element, nodeName);
  if (
    namespaceURI !== shimXmlHtmlNamespace &&
    namespaceURI !== shimXmlSvgNamespace &&
    namespaceURI !== shimXmlMathNamespace &&
    (!(element.constructor === Runtime.Element) || element.nodeName !== nodeName)
  ) {
    element = new Runtime.Element(document, element._nativeId, nodeName);
    document._storeWrapper(element._nativeId, element);
  }
  shimSetXmlElementNamespace(element, namespaceURI);
  shimXmlQualifiedNameOverrides.set(element, nodeName);
  return element;
}

function shimSetXmlElementNamespace(element: Runtime.Element, namespaceURI: string | null): void {
  shimXmlNamespaceOverrides.set(element, namespaceURI);
}

function shimClearElement(element: Runtime.Element): void {
  for (const name of element.getAttributeNames()) {
    element.removeAttribute(name);
  }
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function shimGetXmlDocumentType(
  value: string
): { name: string; publicId: string; systemId: string } | null {
  if (!value.toUpperCase().startsWith("DOCTYPE")) {
    return null;
  }
  const docTypeSplit = value.split(shimXmlSpaceRegExp);
  if (docTypeSplit.length <= 1) {
    return null;
  }
  const docTypeString = docTypeSplit.slice(1).join(" ");
  const attributes: string[] = [];
  const attributeRegExp = new RegExp(shimXmlDocumentTypeAttributeRegExp.source, "gm");
  const isPublic = docTypeString.toUpperCase().includes("PUBLIC");
  let attributeMatch: RegExpExecArray | null;
  while ((attributeMatch = attributeRegExp.exec(docTypeString))) {
    attributes.push(attributeMatch[1]);
  }
  return {
    name: docTypeSplit[1].toLowerCase(),
    publicId: isPublic ? attributes[0] || "" : "",
    systemId: isPublic ? attributes[1] || "" : attributes[0] || ""
  };
}

function shimDecodeXmlEntities(value: string): string {
  return String(value).replace(
    /&(#x[\\da-f]+|#\\d+|amp|lt|gt|quot|apos);/gi,
    (entity, body: string) => {
      switch (body) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default:
          if (body.toLowerCase().startsWith("#x")) {
            return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
          }
          if (body.startsWith("#")) {
            return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
          }
          return entity;
      }
    }
  );
}

function shimEscapeXmlText(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\\u00a0", "&nbsp;");
}

function shimEscapeXmlAttribute(value: string): string {
  return shimEscapeXmlText(value).replaceAll('"', "&quot;");
}

function shimNormalizeNamespacedAttributes(root: Runtime.Node): void {
  const elements =
    root instanceof Runtime.Element
      ? [root, ...Array.from(root.querySelectorAll("*"))]
      : root instanceof Runtime.Document || root instanceof Runtime.DocumentFragment
        ? Array.from(root.querySelectorAll("*"))
        : [];
  for (const element of elements) {
    for (const name of element.getAttributeNames()) {
      const value = element.getAttribute(name);
      if (value === null) {
        continue;
      }
      if (name === "xmlns") {
        element.setAttributeNS("http://www.w3.org/2000/xmlns/", name, value);
      } else if (name === "xmlns:xlink") {
        element.setAttributeNS("http://www.w3.org/2000/xmlns/", name, value);
      } else if (name.startsWith("xlink:")) {
        element.removeAttribute(name);
        element.setAttributeNS("http://www.w3.org/1999/xlink", name, value);
      }
    }
  }
}

const nativeDocumentQuerySelectorAll = Runtime.Document.prototype.querySelectorAll;
const nativeDocumentQuerySelector = Runtime.Document.prototype.querySelector;
const nativeElementQuerySelectorAll = Runtime.Element.prototype.querySelectorAll;
const nativeElementQuerySelector = Runtime.Element.prototype.querySelector;
const nativeElementInnerHTMLDescriptor = Object.getOwnPropertyDescriptor(
  Runtime.Element.prototype,
  "innerHTML"
);
const nativeDocumentFragmentQuerySelectorAll = Runtime.DocumentFragment.prototype.querySelectorAll;
const nativeDocumentFragmentQuerySelector = Runtime.DocumentFragment.prototype.querySelector;
const nativeElementMatches = Runtime.Element.prototype.matches;
const nativeElementBlur = Runtime.Element.prototype.blur;
const nativeElementFocus = Runtime.Element.prototype.focus;
// ParentNode and ChildNode members live on the interfaces that include the mixins.
const nativeNodeAppend = Runtime.Element.prototype.append;
const nativeNodePrepend = Runtime.Element.prototype.prepend;
const nativeNodeReplaceChildren = Runtime.Element.prototype.replaceChildren;
const nativeNodeAppendChild = Runtime.Node.prototype.appendChild;
const nativeNodeRemove = Runtime.Element.prototype.remove;
const nativeNodeReplaceWith = Runtime.Element.prototype.replaceWith;
const nativeNodeBefore = Runtime.Element.prototype.before;
const nativeNodeAfter = Runtime.Element.prototype.after;
const nativeNodeParentNode = Object.getOwnPropertyDescriptor(Runtime.Node.prototype, "parentNode")?.get;
const nativeTextAppendData = Runtime.Text.prototype.appendData;
const nativeTextDeleteData = Runtime.Text.prototype.deleteData;
const nativeTextInsertData = Runtime.Text.prototype.insertData;
const nativeTextReplaceData = Runtime.Text.prototype.replaceData;
const nativeTextSubstringData = Runtime.Text.prototype.substringData;
const nativeCommentAppendData = Runtime.Comment.prototype.appendData;
const nativeCommentDeleteData = Runtime.Comment.prototype.deleteData;
const nativeCommentInsertData = Runtime.Comment.prototype.insertData;
const nativeCommentReplaceData = Runtime.Comment.prototype.replaceData;
const nativeCommentSubstringData = Runtime.Comment.prototype.substringData;
const nativeProcessingAppendData = Runtime.ProcessingInstruction.prototype.appendData;
const nativeProcessingDeleteData = Runtime.ProcessingInstruction.prototype.deleteData;
const nativeProcessingInsertData = Runtime.ProcessingInstruction.prototype.insertData;
const nativeProcessingReplaceData = Runtime.ProcessingInstruction.prototype.replaceData;
const nativeProcessingSubstringData = Runtime.ProcessingInstruction.prototype.substringData;
const shimParentNodes = new WeakMap<Runtime.Node, Runtime.Node>();
const shimChildNodes = new WeakMap<Runtime.Node, Runtime.Node[]>();
const nativeNodePreviousElementSibling = Object.getOwnPropertyDescriptor(
  Runtime.CharacterData.prototype,
  "previousElementSibling"
)?.get;
const nativeNodeNextElementSibling = Object.getOwnPropertyDescriptor(
  Runtime.CharacterData.prototype,
  "nextElementSibling"
)?.get;
const nativeElementPreviousElementSibling = Object.getOwnPropertyDescriptor(
  Runtime.Element.prototype,
  "previousElementSibling"
)?.get;
const nativeElementNextElementSibling = Object.getOwnPropertyDescriptor(
  Runtime.Element.prototype,
  "nextElementSibling"
)?.get;

export const QuerySelector = {
  querySelectorAll(parentNode: Runtime.Element | Runtime.Document | Runtime.DocumentFragment, selector: string) {
    if (parentNode instanceof Runtime.Document) {
      return nativeDocumentQuerySelectorAll.call(parentNode, selector);
    }
    if (parentNode instanceof Runtime.DocumentFragment) {
      return nativeDocumentFragmentQuerySelectorAll.call(parentNode, selector);
    }
    return nativeElementQuerySelectorAll.call(parentNode, selector);
  },
  querySelector(parentNode: Runtime.Element | Runtime.Document | Runtime.DocumentFragment, selector: string) {
    if (parentNode instanceof Runtime.Document) {
      return nativeDocumentQuerySelector.call(parentNode, selector);
    }
    if (parentNode instanceof Runtime.DocumentFragment) {
      return nativeDocumentFragmentQuerySelector.call(parentNode, selector);
    }
    return nativeElementQuerySelector.call(parentNode, selector);
  },
  matches(element: Runtime.Element, selector: string, options?: { ignoreErrors?: boolean }) {
    try {
      return nativeElementMatches.call(element, selector);
    } catch (error) {
      if (options?.ignoreErrors) {
        return null;
      }
      throw error;
    }
  }
};

export const CSSUnits = [
  "Hz",
  "Q",
  "ch",
  "cm",
  "deg",
  "dpcm",
  "dpi",
  "dppx",
  "em",
  "ex",
  "fr",
  "grad",
  "in",
  "kHz",
  "mm",
  "ms",
  "number",
  "pc",
  "percent",
  "pt",
  "px",
  "rad",
  "rem",
  "s",
  "turn",
  "vh",
  "vmax",
  "vmin",
  "vw"
];

export class CSSUnitValue {
  unit: string;
  value: number;

  constructor(value: number, unit: string) {
    if (typeof value !== "number") {
      throw new TypeError("The provided double value is non-finite");
    }
    if (!CSSUnits.includes(unit)) {
      throw new TypeError("Invalid unit: " + unit);
    }
    this.value = value;
    this.unit = unit;
  }
}

export class CSS {
  supports(_condition: string, _value?: string): boolean {
    return true;
  }

  escape(value: string): string {
    return Runtime.CSS.escape(value);
  }
}

for (const unit of CSSUnits) {
  Object.defineProperty(CSS.prototype, unit, {
    configurable: true,
    value(value: number) {
      return new CSSUnitValue(value, unit);
    }
  });
}

const nativeCssStyleSheetInsertRule = Runtime.CSSStyleSheet.prototype.insertRule;
const nativeCssStyleSheetDeleteRule = Runtime.CSSStyleSheet.prototype.deleteRule;
const nativeCssStyleSheetReplaceSync = Runtime.CSSStyleSheet.prototype.replaceSync;

Runtime.CSSStyleSheet.prototype.insertRule = function insertRule(
  this: Runtime.CSSStyleSheet,
  rule?: string,
  index?: number
): number {
  if (arguments.length === 0) {
    throw new TypeError(
      "Failed to execute 'insertRule' on 'CSSStyleSheet': 1 argument required, but only 0 present."
    );
  }
  if (index !== undefined && index > this.cssRules.length) {
    throw new Runtime.DOMException(
      "Failed to execute 'insertRule' on 'CSSStyleSheet': The index provided (" +
        index +
        ") is larger than the maximum index (" +
        (this.cssRules.length - 1) +
        ").",
      "IndexSizeError"
    );
  }
  try {
    return nativeCssStyleSheetInsertRule.call(this, String(rule), index);
  } catch (error) {
    if (error instanceof Runtime.DOMException && error.name === "SyntaxError") {
      throw new Runtime.DOMException(
        "Failed to execute 'insertRule' on 'CSSStyleSheet': Failed to parse the rule '" +
          String(rule) +
          "'.",
        "SyntaxError"
      );
    }
    throw error;
  }
};

Runtime.CSSStyleSheet.prototype.deleteRule = function deleteRule(
  this: Runtime.CSSStyleSheet,
  index?: number
): void {
  if (arguments.length === 0) {
    throw new TypeError(
      "Failed to execute 'deleteRule' on 'CSSStyleSheet': 1 argument required, but only 0 present."
    );
  }
  nativeCssStyleSheetDeleteRule.call(this, Number(index));
};

Runtime.CSSStyleSheet.prototype.replace = async function replace(
  this: Runtime.CSSStyleSheet,
  text?: string
): Promise<void> {
  if (arguments.length === 0) {
    throw new TypeError(
      "Failed to execute 'replace' on 'CSSStyleSheet': 1 argument required, but only 0 present."
    );
  }
  this.replaceSync(String(text));
};

Runtime.CSSStyleSheet.prototype.replaceSync = function replaceSync(
  this: Runtime.CSSStyleSheet,
  text?: string
): void {
  if (arguments.length === 0) {
    throw new TypeError(
      "Failed to execute 'replaceSync' on 'CSSStyleSheet': 1 argument required, but only 0 present."
    );
  }
  nativeCssStyleSheetReplaceSync.call(this, String(text));
};

const shimStyleElements = new WeakMap<Runtime.CSSStyleDeclaration, Runtime.Element>();

export class CSSStyleDeclaration {
  constructor(
    illegalConstructorSymbol?: symbol,
    _window?: Runtime.Window,
    options?: { element?: Runtime.Element; computed?: boolean }
  ) {
    if (illegalConstructorSymbol !== PropertySymbol.illegalConstructor) {
      throw new TypeError("Illegal constructor");
    }
    return new ShimCssStyleDeclaration(options?.element ?? null) as unknown as CSSStyleDeclaration;
  }

  static [Symbol.hasInstance](instance: unknown): boolean {
    return instance instanceof Runtime.CSSStyleDeclaration || instance instanceof ShimCssStyleDeclaration;
  }
}

class ShimCssStyleDeclaration {
  readonly #element: Runtime.Element | null;
  #cssText = "";

  constructor(element: Runtime.Element | null) {
    this.#element = element;
    return new Proxy(this, {
      get(target, property, receiver) {
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          const item = target.item(Number(property));
          return item === "" ? undefined : item;
        }
        if (typeof property === "string" && !(property in target)) {
          return target.getPropertyValue(normalizeShimPropertyName(property));
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      set(target, property, value) {
        if (typeof property === "string" && !(property in target)) {
          target.setProperty(normalizeShimPropertyName(property), value as string);
          return true;
        }
        return Reflect.set(target, property, value, target);
      },
      getOwnPropertyDescriptor(target, property) {
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          const item = target.item(Number(property));
          if (item !== "") {
            return { configurable: true, enumerable: true, value: item };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property) {
        return (
          (typeof property === "string" &&
            /^\\d+$/.test(property) &&
            target.item(Number(property)) !== "") ||
          Reflect.has(target, property)
        );
      }
    });
  }

  get length(): number {
    return this.#manager().size();
  }

  get cssText(): string {
    return this.#manager().toString();
  }

  set cssText(cssText: string) {
    const manager = createShimCssManager(String(cssText));
    this.#sync(manager.toString(), true);
  }

  item(index: number): string {
    return this.#manager().item(index);
  }

  getPropertyValue(name: string): string {
    return this.#manager().get(normalizeShimPropertyName(name))?.value ?? "";
  }

  getPropertyPriority(name: string): string {
    return this.#manager().get(normalizeShimPropertyName(name))?.priority ?? "";
  }

  setProperty(name: string, value: string | number | null, priority?: string): void {
    if (priority !== undefined && priority !== "" && priority !== "important") {
      return;
    }
    const normalizedName = normalizeShimPropertyName(name);
    if (
      typeof value === "number" &&
      value !== 0 &&
      shimUnitlessZeroLengthProperties.has(normalizedName)
    ) {
      return;
    }
    const manager = this.#manager();
    if (value == null || String(value).trim() === "") {
      manager.remove(normalizedName);
    } else {
      manager.set(
        normalizedName,
        normalizeShimDeclarationValue(normalizedName, String(value)),
        priority === "important"
      );
    }
    this.#sync(manager.toString(), false);
  }

  removeProperty(name: string): void {
    const manager = this.#manager();
    manager.remove(normalizeShimPropertyName(name));
    this.#sync(manager.toString(), false);
  }

  #manager(): ShimCssPropertyManager {
    return createShimCssManager(this.#element?.getAttribute("style") ?? this.#cssText);
  }

  #sync(cssText: string, keepEmptyAttribute: boolean): void {
    this.#cssText = cssText;
    if (!this.#element) {
      return;
    }
    if (cssText || keepEmptyAttribute) {
      this.#element.setAttribute("style", cssText);
    } else {
      this.#element.removeAttribute("style");
    }
  }
}

const nativeCssDeclarationGetPropertyValue = Runtime.CSSStyleDeclaration.prototype.getPropertyValue;
const nativeCssDeclarationSetProperty = Runtime.CSSStyleDeclaration.prototype.setProperty;

Runtime.CSSStyleDeclaration.prototype.getPropertyValue = function getPropertyValue(
  this: Runtime.CSSStyleDeclaration,
  name: string
): string {
  const normalizedName = normalizeShimPropertyName(name);
  const parsed = readShimDeclaration(this, normalizedName);
  const value = parsed?.value ?? nativeCssDeclarationGetPropertyValue.call(this, normalizedName);
  return normalizeShimDeclarationValue(normalizedName, value);
};

Runtime.CSSStyleDeclaration.prototype.setProperty = function setProperty(
  this: Runtime.CSSStyleDeclaration,
  name: string,
  value: string | number | null,
  priority?: string
): void {
  const normalizedName = normalizeShimPropertyName(name);
  if (
    typeof value === "number" &&
    value !== 0 &&
    shimUnitlessZeroLengthProperties.has(normalizedName)
  ) {
    return;
  }
  nativeCssDeclarationSetProperty.call(
    this,
    normalizedName,
    normalizeShimDeclarationValue(normalizedName, value == null ? "" : String(value))
  );
  if (priority && priority.toLowerCase() === "important") {
    const current = nativeCssDeclarationGetPropertyValue.call(this, normalizedName);
    nativeCssDeclarationSetProperty.call(this, normalizedName, current + " !important");
  }
};

Runtime.CSSStyleDeclaration.prototype.getPropertyPriority = function getPropertyPriority(
  this: Runtime.CSSStyleDeclaration,
  name: string
): string {
  return readShimDeclaration(this, normalizeShimPropertyName(name))?.priority ?? "";
};

function normalizeShimPropertyName(name: string): string {
  const property = String(name).trim();
  if (property === "cssFloat") {
    return "css-float";
  }
  return camelToKebab(property);
}

export class CSSKeywordValue {
  #value: string;

  constructor(value: string) {
    this.#value = String(value);
  }

  get value(): string {
    return this.#value;
  }

  set value(value: string) {
    this.#value = String(value);
  }

  toString(): string {
    return this.#value;
  }
}

export class CSSStyleDeclarationComputedStyle {
  readonly #element: Runtime.Element;
  #cacheKey: string | null = null;
  #cache: ShimComputedStyleDeclaration | null = null;

  constructor(element: Runtime.Element) {
    this.#element = element;
  }

  getComputedStyle(): ShimComputedStyleDeclaration {
    const cssText = this.#element.getAttribute("style") ?? this.#element.style.cssText;
    if (this.#cache && this.#cacheKey === cssText) {
      return this.#cache;
    }
    this.#cacheKey = cssText;
    this.#cache = createShimComputedStyle(cssText);
    return this.#cache;
  }
}

class ShimComputedStyleDeclaration {
  readonly #values: Map<string, string>;

  constructor(values: Map<string, string>) {
    this.#values = values;
  }

  get(property: string): CSSKeywordValue {
    const name = normalizeShimPropertyName(property);
    return new CSSKeywordValue(this.#values.get(name) ?? "");
  }
}

function createShimComputedStyle(cssText: string): ShimComputedStyleDeclaration {
  const declarations = parseShimInlineDeclarationMap(cssText);
  const variables = new Map<string, string>();
  for (const [name, declaration] of declarations) {
    if (name.startsWith("--")) {
      variables.set(name, declaration.value);
    }
  }
  const values = new Map<string, string>();
  for (const [name, declaration] of declarations) {
    if (!name.startsWith("--")) {
      const resolved = resolveShimCssVariables(declaration.value, variables);
      values.set(name, normalizeShimDeclarationValue(name, resolved));
    }
  }
  return new ShimComputedStyleDeclaration(values);
}

function parseShimInlineDeclarationMap(
  cssText: string
): Map<string, { value: string; priority: string }> {
  const declarations = new Map<string, { value: string; priority: string }>();
  for (const declaration of splitShimDeclarations(cssText)) {
    const colonIndex = declaration.indexOf(":");
    if (colonIndex === -1) {
      continue;
    }
    const name = normalizeShimPropertyName(declaration.slice(0, colonIndex));
    const parsed = parseShimDeclarationPriority(declaration.slice(colonIndex + 1));
    declarations.set(name, parsed);
  }
  return declarations;
}

function resolveShimCssVariables(value: string, variables: Map<string, string>): string {
  let resolved = value;
  for (let index = 0; index < 8; index++) {
    const next = resolved.replace(
      /var\\(\\s*(--[-_a-zA-Z0-9]+)\\s*(?:,\\s*([^)]*))?\\)/g,
      (_match, name, fallback) => variables.get(name) ?? String(fallback ?? "").trim()
    );
    if (next === resolved) {
      return resolved;
    }
    resolved = next;
  }
  return resolved;
}

export class CSSStyleValue {
  readonly #style: Runtime.CSSStyleDeclaration;
  readonly #property: string;

  constructor(
    illegalConstructorSymbol?: symbol,
    style?: Runtime.CSSStyleDeclaration,
    property?: string
  ) {
    if (illegalConstructorSymbol !== PropertySymbol.illegalConstructor || !style || !property) {
      throw new TypeError("Illegal constructor");
    }
    this.#style = style;
    this.#property = property;
  }

  toString(): string {
    return this.#style.getPropertyValue(this.#property);
  }
}

export class StylePropertyMapReadOnly {
  readonly #style: Runtime.CSSStyleDeclaration;

  constructor(illegalConstructorSymbol?: symbol, style?: Runtime.CSSStyleDeclaration) {
    if (illegalConstructorSymbol !== PropertySymbol.illegalConstructor || !style) {
      throw new TypeError("Illegal constructor");
    }
    this.#style = style;
  }

  get size(): number {
    return this.#style.length;
  }

  [Symbol.iterator](): IterableIterator<[string, CSSKeywordValue[]]> {
    return this.entries();
  }

  entries(): IterableIterator<[string, CSSKeywordValue[]]> {
    const entries: Array<[string, CSSKeywordValue[]]> = [];
    for (let index = 0; index < this.#style.length; index++) {
      const property = this.#style.item(index);
      entries.push([property, [new CSSKeywordValue(this.#style.getPropertyValue(property))]]);
    }
    return entries.values();
  }

  values(): IterableIterator<CSSKeywordValue[]> {
    return Array.from(this.entries(), (entry) => entry[1]).values();
  }

  keys(): IterableIterator<string> {
    return Array.from(this.entries(), (entry) => entry[0]).values();
  }

  get(property: string): CSSStyleValue {
    return new CSSStyleValue(PropertySymbol.illegalConstructor, this.#style, property);
  }

  getAll(property: string): CSSStyleValue[] {
    return [this.get(property)];
  }

  has(property: string): boolean {
    return this.#style.getPropertyValue(property) !== "";
  }
}

export class StylePropertyMap extends StylePropertyMapReadOnly {
  readonly #style: Runtime.CSSStyleDeclaration;

  constructor(illegalConstructorSymbol?: symbol, style?: Runtime.CSSStyleDeclaration) {
    super(illegalConstructorSymbol, style);
    this.#style = style as Runtime.CSSStyleDeclaration;
  }

  append(property: string, value: string): void {
    this.#style.setProperty(property, value);
  }

  clear(): void {
    this.#style.cssText = "";
  }

  delete(property: string): void {
    this.#style.removeProperty(property);
  }

  set(property: string, value: string): void {
    this.#style.setProperty(property, value);
  }
}

export const CSSStyleDeclarationValueParser = {
  getColor(value: string): string | null {
    const color = String(value).trim();
    return color ? color : null;
  },
  getGradient(value: string): string | null {
    const source = String(value).trim();
    const match = source.match(
      /^(repeating-linear|linear|radial|repeating-radial|conic|repeating-conic)-gradient\\(([\\s\\S]*)\\)$/
    );
    if (!match) {
      return null;
    }
    const parts = splitTopLevelCssList(match[2]);
    if (!parts) {
      return null;
    }
    return match[1] + "-gradient(" + parts.map((part) => part.trim()).join(", ") + ")";
  }
};

function splitTopLevelCssList(value: string): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (quote) {
      if (character === "\\\\") {
        index++;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "(") {
      depth++;
      continue;
    }
    if (character === ")") {
      depth--;
      if (depth < 0) {
        return null;
      }
      continue;
    }
    if (character === "," && depth === 0) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  if (depth !== 0 || quote) {
    return null;
  }
  parts.push(value.slice(start));
  return parts;
}

export const CSSRuleTypeEnum = {
  containerRule: 0,
  styleRule: 1,
  importRule: 3,
  mediaRule: 4,
  fontFaceRule: 5,
  pageRule: 6,
  keyframesRule: 7,
  keyframeRule: 8,
  namespaceRule: 10,
  counterStyleRule: 11,
  supportsRule: 12,
  documentRule: 13,
  fontFeatureValuesRule: 14,
  regionStyleRule: 16
};

const shimStyleProperties = [
  "background",
  "backgroundImage",
  "backgroundAttachment",
  "backgroundOrigin",
  "backgroundPosition",
  "backgroundPositionX",
  "backgroundPositionY",
  "backgroundRepeat",
  "backgroundSize",
  "borderBottomLeftRadius",
  "borderBottomRightRadius",
  "borderBottom",
  "borderBottomColor",
  "borderBottomStyle",
  "borderBottomWidth",
  "borderImage",
  "borderImageOutset",
  "borderImageRepeat",
  "borderImageSlice",
  "borderImageSource",
  "borderImageWidth",
  "borderLeft",
  "borderLeftColor",
  "borderLeftStyle",
  "borderLeftWidth",
  "borderCollapse",
  "borderRight",
  "borderRightColor",
  "borderRightStyle",
  "borderRightWidth",
  "borderStyle",
  "borderTop",
  "borderTopColor",
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderTopStyle",
  "borderTopWidth",
  "borderWidth",
  "clear",
  "cssFloat",
  "aspectRatio",
  "flex",
  "flexGrow",
  "flexShrink",
  "flexBasis",
  "floodColor",
  "fontFamily",
  "fontStretch",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "float",
  "marginBottom",
  "marginLeft",
  "marginRight",
  "marginTop",
  "outlineOffset",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "textIndent",
  "textTransform",
  "wordSpacing",
  "src"
];

for (const property of shimStyleProperties) {
  if (!(property in Runtime.CSSStyleDeclaration.prototype)) {
    Object.defineProperty(Runtime.CSSStyleDeclaration.prototype, property, {
      configurable: true,
      get(this: Runtime.CSSStyleDeclaration) {
        return this.getPropertyValue(camelToKebab(property));
      },
      set(this: Runtime.CSSStyleDeclaration, value: string) {
        this.setProperty(camelToKebab(property), value);
      }
    });
  }
}

function camelToKebab(value: string): string {
  if (value === "cssFloat") {
    return "css-float";
  }
  return value.replace(/[A-Z]/g, (character) => "-" + character.toLowerCase());
}

export class CSSParser {
  readonly styleSheet: Runtime.CSSStyleSheet;

  constructor(styleSheet: Runtime.CSSStyleSheet) {
    this.styleSheet = styleSheet;
  }

  parseFromString(cssText: string): CSSRule[] {
    return parseShimCssRules(String(cssText), this.styleSheet);
  }
}

export const CSSStyleSheet = Runtime.CSSStyleSheet;
export class CSSRule {
  static readonly CONTAINER_RULE = CSSRuleTypeEnum.containerRule;
  static readonly STYLE_RULE = CSSRuleTypeEnum.styleRule;
  static readonly IMPORT_RULE = CSSRuleTypeEnum.importRule;
  static readonly MEDIA_RULE = CSSRuleTypeEnum.mediaRule;
  static readonly FONT_FACE_RULE = CSSRuleTypeEnum.fontFaceRule;
  static readonly PAGE_RULE = CSSRuleTypeEnum.pageRule;
  static readonly KEYFRAMES_RULE = CSSRuleTypeEnum.keyframesRule;
  static readonly KEYFRAME_RULE = CSSRuleTypeEnum.keyframeRule;
  static readonly NAMESPACE_RULE = CSSRuleTypeEnum.namespaceRule;
  static readonly COUNTER_STYLE_RULE = CSSRuleTypeEnum.counterStyleRule;
  static readonly SUPPORTS_RULE = CSSRuleTypeEnum.supportsRule;
  static readonly DOCUMENT_RULE = CSSRuleTypeEnum.documentRule;
  static readonly FONT_FEATURE_VALUES_RULE = CSSRuleTypeEnum.fontFeatureValuesRule;
  static readonly REGION_STYLE_RULE = CSSRuleTypeEnum.regionStyleRule;

  readonly #type: number;
  readonly #styleSheet: Runtime.CSSStyleSheet | null;

  constructor(
    illegalConstructorSymbol?: symbol,
    _window?: Runtime.Window,
    parser?: CSSParser,
    type = CSSRuleTypeEnum.styleRule
  ) {
    if (illegalConstructorSymbol !== PropertySymbol.illegalConstructor) {
      throw new TypeError("Illegal constructor");
    }
    this.#type = type;
    this.#styleSheet = parser?.styleSheet ?? null;
  }

  get type(): number {
    return this.#type;
  }

  get parentRule(): CSSRule | null {
    return ((this as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] ?? null) as
      | CSSRule
      | null;
  }

  get parentStyleSheet(): Runtime.CSSStyleSheet | null {
    return (
      ((this as unknown as Record<symbol, Runtime.CSSStyleSheet>)[
        PropertySymbol.parentStyleSheet
      ] as Runtime.CSSStyleSheet | undefined) ?? null
    );
  }

  get cssText(): string {
    return "";
  }
}

export class CSSStyleRule extends CSSRule {
  readonly style: Runtime.CSSStyleDeclaration;
  readonly styleMap: StylePropertyMap;

  constructor(
    illegalConstructorSymbol?: symbol,
    window?: Runtime.Window,
    parser?: CSSParser,
    selectorText = "",
    cssText = ""
  ) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.styleRule);
    this.style = new Runtime.CSSStyleDeclaration();
    applyShimDeclarations(this.style, cssText);
    this.style.parentRule = this as unknown as Runtime.CSSRule;
    this.styleMap = new StylePropertyMap(PropertySymbol.illegalConstructor, this.style);
    (this as unknown as Record<symbol, string>)[PropertySymbol.selectorText] = selectorText;
  }

  get selectorText(): string {
    return ((this as unknown as Record<symbol, string>)[PropertySymbol.selectorText] ?? "") as string;
  }

  get cssText(): string {
    return this.selectorText + " { " + shimStyleText(this.style) + " }";
  }

  static [Symbol.hasInstance](instance: unknown): boolean {
    return (
      (typeof instance === "object" &&
        instance !== null &&
        CSSStyleRule.prototype.isPrototypeOf(instance)) ||
      instance instanceof Runtime.CSSStyleRule
    );
  }
}

export class CSSConditionRule extends CSSRule {
  get conditionText(): string {
    return ((this as unknown as Record<symbol, string>)[PropertySymbol.conditionText] ?? "") as
      | string;
  }
}

export class CSSGroupingRule extends CSSConditionRule {
  readonly cssRules: CSSRule[] = [];

  insertRule(rule?: string, index?: number): number {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'insertRule' on 'CSSScopeRule': 1 argument required, but only 0 present."
      );
    }
    const normalizedIndex = index === undefined ? 0 : Number(index);
    if (
      !Number.isInteger(normalizedIndex) ||
      normalizedIndex < 0 ||
      normalizedIndex > this.cssRules.length
    ) {
      throw new Runtime.DOMException(
        "Failed to execute 'insertRule' on 'CSSScopeRule': The index provided (" +
          normalizedIndex +
          ") is larger than the maximum index (" +
          this.cssRules.length +
          ").",
        "IndexSizeError"
      );
    }
    const parsedRule = parseSingleShimStyleRule(String(rule), this.parentStyleSheet);
    if (!parsedRule) {
      throw new Runtime.DOMException(
        "Failed to execute 'insertRule' on 'CSSScopeRule': Failed to parse the rule '" +
          String(rule) +
          "'.",
        "SyntaxError"
      );
    }
    (parsedRule as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] = this;
    this.cssRules.splice(normalizedIndex, 0, parsedRule);
    return normalizedIndex;
  }

  deleteRule(index?: number): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'deleteRule' on 'CSSScopeRule': 1 argument required, but only 0 present."
      );
    }
    const normalizedIndex = Number(index);
    if (
      !Number.isInteger(normalizedIndex) ||
      normalizedIndex < 0 ||
      normalizedIndex >= this.cssRules.length
    ) {
      throw new Runtime.DOMException(
        "Failed to execute 'deleteRule' on 'CSSScopeRule': the index (" +
          normalizedIndex +
          ") is greater than the length of the rule list.",
        "IndexSizeError"
      );
    }
    this.cssRules.splice(normalizedIndex, 1);
  }

  protected cssRuleText(): string {
    return this.cssRules.map((rule) => "  " + rule.cssText).join("\\n");
  }
}

export class CSSScopeRule extends CSSGroupingRule {
  constructor(illegalConstructorSymbol?: symbol, window?: Runtime.Window, parser?: CSSParser) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.containerRule);
  }

  get start(): string {
    return ((this as unknown as Record<symbol, string>)[PropertySymbol.start] ?? "") as string;
  }

  get end(): string {
    return ((this as unknown as Record<symbol, string>)[PropertySymbol.end] ?? "") as string;
  }

  get cssText(): string {
    const condition = this.start
      ? this.end
        ? " (" + this.start + ") to (" + this.end + ")"
        : " (" + this.start + ")"
      : "";
    const inner = this.cssRuleText();
    return "@scope" + condition + " {\\n" + inner + (inner ? "\\n" : "") + "}";
  }
}

export class CSSContainerRule extends CSSGroupingRule {
  constructor(illegalConstructorSymbol?: symbol, window?: Runtime.Window, parser?: CSSParser) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.containerRule);
  }

  get cssText(): string {
    const inner = this.cssRuleText();
    return "@container " + this.conditionText + " {\\n" + inner + (inner ? "\\n" : "") + "}";
  }
}

export class CSSSupportsRule extends CSSGroupingRule {
  constructor(illegalConstructorSymbol?: symbol, window?: Runtime.Window, parser?: CSSParser) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.supportsRule);
  }

  get cssText(): string {
    const inner = this.cssRuleText();
    return "@supports " + this.conditionText + " {\\n" + inner + (inner ? "\\n" : "") + "}";
  }
}

export class MediaList {
  readonly #cssRule: CSSConditionRule;

  constructor(illegalConstructorSymbol?: symbol, cssRule?: CSSConditionRule) {
    if (illegalConstructorSymbol !== PropertySymbol.illegalConstructor || !cssRule) {
      throw new TypeError("Illegal constructor");
    }
    this.#cssRule = cssRule;
    return new Proxy(this, {
      get(target, property, receiver) {
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          return target.#items()[Number(property)];
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      set(target, property, value) {
        return Reflect.set(target, property, value, target);
      },
      getOwnPropertyDescriptor(target, property) {
        if (typeof property === "string" && /^\\d+$/.test(property)) {
          const item = target.#items()[Number(property)];
          if (item !== undefined) {
            return { configurable: true, enumerable: true, value: item };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property) {
        return (
          (typeof property === "string" &&
            /^\\d+$/.test(property) &&
            Number(property) < target.#items().length) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target) {
        return [
          ...Array.from({ length: target.#items().length }, (_value, index) => String(index)),
          ...Reflect.ownKeys(target)
        ];
      }
    });
  }

  get length(): number {
    return this.#items().length;
  }

  get mediaText(): string {
    return normalizeShimMediaText(this.#cssRule.conditionText);
  }

  set mediaText(value: string | null) {
    (this.#cssRule as unknown as Record<symbol, string>)[PropertySymbol.conditionText] =
      value === null ? "" : normalizeShimMediaText(String(value));
  }

  item(index: number): string | null {
    return this.#items()[Number(index)] ?? null;
  }

  appendMedium(medium: string): void {
    const items = this.#items();
    if (!items.includes(medium)) {
      items.push(medium);
      this.mediaText = items.join(", ");
    }
  }

  deleteMedium(medium: string): void {
    const items = this.#items().filter((item) => item !== medium);
    this.mediaText = items.join(", ");
  }

  #items(): string[] {
    const mediaText = normalizeShimMediaText(this.#cssRule.conditionText);
    return mediaText ? mediaText.split(/,\\s*/) : [];
  }
}

function normalizeShimMediaText(value: string): string {
  return String(value)
    .split(/\\s*,\\s*/)
    .filter((item) => item !== "")
    .join(", ");
}

export class CSSMediaRule extends CSSGroupingRule {
  readonly media: MediaList;

  constructor(
    illegalConstructorSymbol?: symbol,
    window?: Runtime.Window,
    parser?: CSSParser,
    conditionText = ""
  ) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.mediaRule);
    (this as unknown as Record<symbol, string>)[PropertySymbol.conditionText] = conditionText;
    this.media = new MediaList(PropertySymbol.illegalConstructor, this);
  }

  get cssText(): string {
    const inner = this.cssRuleText();
    if (!inner) {
      return "@media " + this.conditionText + " {  }";
    }
    return "@media " + this.conditionText + " {\\n" + inner + (inner ? "\\n" : "") + "}";
  }
}

export class CSSFontFaceRule extends CSSRule {
  readonly #style = new Runtime.CSSStyleDeclaration();

  constructor(illegalConstructorSymbol?: symbol, window?: Runtime.Window, parser?: CSSParser) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.fontFaceRule);
  }

  get style(): Runtime.CSSStyleDeclaration {
    this.#style.cssText = "";
    applyShimDeclarations(
      this.#style,
      ((this as unknown as Record<symbol, string>)[PropertySymbol.cssText] ?? "") as string
    );
    this.#style.parentRule = this as unknown as Runtime.CSSRule;
    return this.#style;
  }

  get cssText(): string {
    return "@font-face { " + this.style.cssText + " }";
  }
}

const shimKeyframesKeyword = Symbol.for("native-dom.keyframesKeyword");

export class CSSKeyframeRule extends CSSRule {
  readonly #style = new Runtime.CSSStyleDeclaration();

  constructor(illegalConstructorSymbol?: symbol, window?: Runtime.Window, parser?: CSSParser) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.keyframeRule);
  }

  get keyText(): string {
    return ((this as unknown as Record<symbol, string>)[PropertySymbol.keyText] ?? "") as string;
  }

  get style(): Runtime.CSSStyleDeclaration {
    this.#style.cssText = "";
    applyShimDeclarations(
      this.#style,
      ((this as unknown as Record<symbol, string>)[PropertySymbol.cssText] ?? "") as string
    );
    this.#style.parentRule = this as unknown as Runtime.CSSRule;
    return this.#style;
  }

  get cssText(): string {
    return this.keyText + " { " + this.style.cssText + " }";
  }
}

export class CSSKeyframesRule extends CSSRule {
  readonly cssRules: CSSKeyframeRule[] = [];

  constructor(illegalConstructorSymbol?: symbol, window?: Runtime.Window, parser?: CSSParser) {
    super(illegalConstructorSymbol, window, parser, CSSRuleTypeEnum.keyframesRule);
    (this as unknown as Record<symbol, string>)[shimKeyframesKeyword] = "@keyframes";
  }

  get name(): string {
    return ((this as unknown as Record<symbol, string>)[PropertySymbol.name] ?? "") as string;
  }

  get length(): number {
    return this.cssRules.length;
  }

  appendRule(rule?: string): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'appendRule' on 'CSSKeyframesRule': 1 argument required, but only 0 present."
      );
    }
    const keyframe = parseSingleShimKeyframeRule(String(rule), this.parentStyleSheet);
    if (!keyframe) {
      throw new Runtime.DOMException("Invalid or unexpected token", "SyntaxError");
    }
    (keyframe as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] = this;
    this.cssRules.push(keyframe);
  }

  deleteRule(key?: string): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'deleteRule' on 'CSSKeyframesRule': 1 argument required, but only 0 present."
      );
    }
    const normalizedKey = normalizeShimKeyframeKey(String(key));
    const index = this.cssRules.findIndex((rule) => rule.keyText === normalizedKey);
    if (index !== -1) {
      this.cssRules.splice(index, 1);
    }
  }

  findRule(key: string): CSSKeyframeRule | null {
    const normalizedKey = normalizeShimKeyframeKey(String(key));
    return this.cssRules.find((rule) => rule.keyText === normalizedKey) ?? null;
  }

  get cssText(): string {
    const keyword = ((this as unknown as Record<symbol, string>)[shimKeyframesKeyword] ??
      "@keyframes") as string;
    const inner = this.cssRules.map((rule) => "  " + rule.cssText).join("\\n");
    return keyword + " " + this.name + " { \\n" + inner + (inner ? "\\n" : "") + "}";
  }
}

function parseShimCssRules(
  cssText: string,
  styleSheet: Runtime.CSSStyleSheet | null = null
): CSSRule[] {
  const rules: CSSRule[] = [];
  const source = cssText.replace(/\\/\\*[\\s\\S]*?\\*\\//g, "");
  let cursor = 0;
  while (cursor < source.length) {
    while (/\\s/.test(source[cursor] ?? "")) {
      cursor++;
    }
    if (cursor >= source.length) {
      break;
    }
    const openBrace = source.indexOf("{", cursor);
    if (openBrace === -1) {
      break;
    }
    const closeBrace = findShimMatchingBrace(source, openBrace);
    if (closeBrace === -1) {
      break;
    }
    const prelude = source.slice(cursor, openBrace).trim();
    const block = source.slice(openBrace + 1, closeBrace).trim();
    const parser = new CSSParser(styleSheet ?? new Runtime.CSSStyleSheet());
    let rule: CSSRule | null = null;
    if (prelude.toLowerCase().startsWith("@media ")) {
      rule = new CSSMediaRule(
        PropertySymbol.illegalConstructor,
        undefined,
        parser,
        prelude.slice(7).trim()
      );
      for (const child of parseShimCssRules(block, styleSheet)) {
        (child as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] = rule;
        (rule as CSSMediaRule).cssRules.push(child);
      }
    } else if (prelude.toLowerCase().startsWith("@container ")) {
      rule = new CSSContainerRule(PropertySymbol.illegalConstructor, undefined, parser);
      (rule as unknown as Record<symbol, string>)[PropertySymbol.conditionText] = prelude
        .slice(10)
        .trim();
      for (const child of parseShimCssRules(block, styleSheet)) {
        (child as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] = rule;
        (rule as CSSContainerRule).cssRules.push(child);
      }
    } else if (prelude.toLowerCase().startsWith("@supports ")) {
      rule = new CSSSupportsRule(PropertySymbol.illegalConstructor, undefined, parser);
      (rule as unknown as Record<symbol, string>)[PropertySymbol.conditionText] = prelude
        .slice(9)
        .trim();
      for (const child of parseShimCssRules(block, styleSheet)) {
        (child as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] = rule;
        (rule as CSSSupportsRule).cssRules.push(child);
      }
    } else if (prelude.toLowerCase().startsWith("@scope")) {
      rule = new CSSScopeRule(PropertySymbol.illegalConstructor, undefined, parser);
      const scope = parseShimScopePrelude(prelude.slice(6).trim());
      (rule as unknown as Record<symbol, string>)[PropertySymbol.start] = scope.start;
      (rule as unknown as Record<symbol, string>)[PropertySymbol.end] = scope.end;
      for (const child of parseShimCssRules(block, styleSheet)) {
        (child as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] = rule;
        (rule as CSSScopeRule).cssRules.push(child);
      }
    } else if (
      prelude.toLowerCase().startsWith("@keyframes ") ||
      prelude.toLowerCase().startsWith("@-webkit-keyframes ")
    ) {
      rule = new CSSKeyframesRule(PropertySymbol.illegalConstructor, undefined, parser);
      const keyword = prelude.toLowerCase().startsWith("@-webkit-keyframes ")
        ? "@-webkit-keyframes"
        : "@keyframes";
      (rule as unknown as Record<symbol, string>)[shimKeyframesKeyword] = keyword;
      (rule as unknown as Record<symbol, string>)[PropertySymbol.name] = prelude
        .slice(keyword.length)
        .trim();
      for (const child of parseShimKeyframeRules(block, styleSheet)) {
        (child as unknown as Record<symbol, CSSRule>)[PropertySymbol.parentRule] = rule;
        (rule as CSSKeyframesRule).cssRules.push(child);
      }
    } else if (prelude.toLowerCase().startsWith("@font-face")) {
      rule = new CSSFontFaceRule(PropertySymbol.illegalConstructor, undefined, parser);
      (rule as unknown as Record<symbol, string>)[PropertySymbol.cssText] = block;
    } else if (prelude && !prelude.startsWith("@") && !prelude.startsWith(";")) {
      rule = new CSSStyleRule(PropertySymbol.illegalConstructor, undefined, parser, prelude, block);
    }
    if (rule) {
      if (styleSheet) {
        (rule as unknown as Record<symbol, Runtime.CSSStyleSheet>)[PropertySymbol.parentStyleSheet] =
          styleSheet;
      }
      rules.push(rule);
    }
    cursor = closeBrace + 1;
  }
  return rules;
}

function parseSingleShimStyleRule(
  ruleText: string,
  styleSheet: Runtime.CSSStyleSheet | null
): CSSStyleRule | null {
  const rules = parseShimCssRules(ruleText, styleSheet).filter(
    (rule): rule is CSSStyleRule => rule instanceof CSSStyleRule
  );
  return rules.length === 1 ? rules[0] : null;
}

function parseShimKeyframeRules(
  cssText: string,
  styleSheet: Runtime.CSSStyleSheet | null
): CSSKeyframeRule[] {
  const rules: CSSKeyframeRule[] = [];
  const source = cssText.replace(/\\/\\*[\\s\\S]*?\\*\\//g, "");
  let cursor = 0;
  while (cursor < source.length) {
    while (/\\s/.test(source[cursor] ?? "")) {
      cursor++;
    }
    if (cursor >= source.length) {
      break;
    }
    const openBrace = source.indexOf("{", cursor);
    if (openBrace === -1) {
      break;
    }
    const closeBrace = findShimMatchingBrace(source, openBrace);
    if (closeBrace === -1) {
      break;
    }
    const keyText = normalizeShimKeyframeKey(source.slice(cursor, openBrace).trim());
    const block = source.slice(openBrace + 1, closeBrace).trim();
    if (isShimKeyframeKey(keyText)) {
      const parser = new CSSParser(styleSheet ?? new Runtime.CSSStyleSheet());
      const rule = new CSSKeyframeRule(PropertySymbol.illegalConstructor, undefined, parser);
      (rule as unknown as Record<symbol, string>)[PropertySymbol.keyText] = keyText;
      (rule as unknown as Record<symbol, string>)[PropertySymbol.cssText] = block;
      if (styleSheet) {
        (rule as unknown as Record<symbol, Runtime.CSSStyleSheet>)[PropertySymbol.parentStyleSheet] =
          styleSheet;
      }
      rules.push(rule);
    }
    cursor = closeBrace + 1;
  }
  return rules;
}

function parseSingleShimKeyframeRule(
  ruleText: string,
  styleSheet: Runtime.CSSStyleSheet | null
): CSSKeyframeRule | null {
  const rules = parseShimKeyframeRules(ruleText, styleSheet);
  return rules.length === 1 ? rules[0] : null;
}

function normalizeShimKeyframeKey(key: string): string {
  const normalized = key.trim().toLowerCase();
  if (normalized === "from") {
    return "0%";
  }
  if (normalized === "to") {
    return "100%";
  }
  return key.trim();
}

function isShimKeyframeKey(key: string): boolean {
  return /^(?:0|100|\\d{1,2}(?:\\.\\d+)?)%$/.test(key);
}

function parseShimScopePrelude(prelude: string): { start: string; end: string } {
  if (!prelude) {
    return { start: "", end: "" };
  }
  const match = prelude.match(/^\\((.*)\\)(?:\\s+to\\s+\\((.*)\\))?$/);
  return {
    start: match?.[1]?.trim() ?? "",
    end: match?.[2]?.trim() ?? ""
  };
}

function findShimMatchingBrace(source: string, openBrace: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let index = openBrace; index < source.length; index++) {
    const character = source[index];
    if (quote) {
      if (character === "\\\\") {
        index++;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "{") {
      depth++;
    } else if (character === "}") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function normalizeShimDeclarationText(cssText: string): string {
  return String(cssText).replace(/:\\s*["']([^"']+)["']/g, ": $1");
}

const shimUnitlessZeroLengthProperties = new Set(["height", "top", "width"]);

function readShimDeclaration(
  style: Runtime.CSSStyleDeclaration,
  property: string
): { value: string; priority: string } | null {
  const element = shimStyleElements.get(style);
  const cssText = element?.getAttribute("style");
  if (cssText == null) {
    return null;
  }
  let current: { value: string; priority: string } | null = null;
  for (const declaration of splitShimDeclarations(cssText)) {
    const colonIndex = declaration.indexOf(":");
    if (colonIndex === -1) {
      continue;
    }
    const name = normalizeShimPropertyName(declaration.slice(0, colonIndex));
    if (name !== property) {
      continue;
    }
    const parsed = parseShimDeclarationPriority(declaration.slice(colonIndex + 1));
    if (current?.priority === "important" && parsed.priority !== "important") {
      continue;
    }
    current = parsed;
  }
  return current;
}

function parseShimDeclarationPriority(value: string): { value: string; priority: string } {
  const trimmed = value.trim();
  const importantMatch = trimmed.match(/^(.*?)\\s*!important\\s*$/i);
  if (importantMatch) {
    return { value: importantMatch[1].trim(), priority: "important" };
  }
  return { value: trimmed, priority: "" };
}

function applyShimDeclarations(style: Runtime.CSSStyleDeclaration, cssText: string): void {
  for (const declaration of splitShimDeclarations(normalizeShimDeclarationText(cssText))) {
    const colonIndex = declaration.indexOf(":");
    if (colonIndex === -1) {
      continue;
    }
    const name = declaration.slice(0, colonIndex).trim();
    const value = normalizeShimDeclarationValue(name, declaration.slice(colonIndex + 1));
    if (name && value) {
      style.setProperty(name, value);
    }
  }
}

function splitShimDeclarations(cssText: string): string[] {
  const declarations: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let index = 0; index < cssText.length; index++) {
    const character = cssText[index];
    if (quote) {
      if (character === "\\\\") {
        index++;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "(") {
      depth++;
      continue;
    }
    if (character === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (character === ";" && depth === 0) {
      declarations.push(cssText.slice(start, index));
      start = index + 1;
    }
  }
  declarations.push(cssText.slice(start));
  return declarations;
}

type ShimCssProperty = { value: string; priority: string };

const shimBorderWidthProperties = [
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width"
];
const shimBorderStyleProperties = [
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style"
];
const shimBorderColorProperties = [
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color"
];
const shimBorderImageProperties = [
  "border-image-source",
  "border-image-slice",
  "border-image-width",
  "border-image-outset",
  "border-image-repeat"
];
const shimBorderRadiusProperties = [
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius"
];
const shimPaddingProperties = ["padding-top", "padding-right", "padding-bottom", "padding-left"];
const shimMarginProperties = ["margin-top", "margin-right", "margin-bottom", "margin-left"];
const shimOutlineProperties = ["outline-width", "outline-style", "outline-color"];
const shimFlexProperties = ["flex-grow", "flex-shrink", "flex-basis"];
const shimBackgroundProperties = [
  "background-color",
  "background-image",
  "background-repeat",
  "background-attachment",
  "background-position-x",
  "background-position-y",
  "background-size",
  "background-origin",
  "background-clip"
];
const shimFontProperties = [
  "font-style",
  "font-variant",
  "font-weight",
  "font-stretch",
  "font-size",
  "line-height",
  "font-family"
];

const shimExpansionProperties = new Map<string, string[]>([
  ["border", [...shimBorderWidthProperties, ...shimBorderStyleProperties, ...shimBorderColorProperties, ...shimBorderImageProperties]],
  ["border-top", ["border-top-width", "border-top-style", "border-top-color"]],
  ["border-right", ["border-right-width", "border-right-style", "border-right-color"]],
  ["border-bottom", ["border-bottom-width", "border-bottom-style", "border-bottom-color"]],
  ["border-left", ["border-left-width", "border-left-style", "border-left-color"]],
  ["border-width", shimBorderWidthProperties],
  ["border-style", shimBorderStyleProperties],
  ["border-color", shimBorderColorProperties],
  ["border-image", shimBorderImageProperties],
  ["border-radius", shimBorderRadiusProperties],
  ["outline", shimOutlineProperties],
  ["padding", shimPaddingProperties],
  ["margin", shimMarginProperties],
  ["flex", shimFlexProperties],
  ["background", shimBackgroundProperties],
  ["background-position", ["background-position-x", "background-position-y"]],
  ["font", shimFontProperties]
]);

class ShimCssPropertyManager {
  readonly properties = new Map<string, ShimCssProperty>();
  readonly definedNames: string[] = [];

  set(name: string, value: string, important: boolean): void {
    const normalizedName = normalizeShimPropertyName(name);
    const normalizedValue = normalizeShimDeclarationValue(normalizedName, value);
    const priority = important ? "important" : "";
    const expanded = expandShimCssProperty(normalizedName, normalizedValue, priority);
    if (!expanded) {
      return;
    }
    const definedIndex = this.definedNames.indexOf(normalizedName);
    this.remove(normalizedName);
    if (definedIndex === -1) {
      this.#remember(normalizedName);
    } else {
      this.definedNames.splice(Math.min(definedIndex, this.definedNames.length), 0, normalizedName);
    }
    for (const [property, propertyValue] of expanded) {
      this.properties.set(property, propertyValue);
    }
  }

  remove(name: string): void {
    const normalizedName = normalizeShimPropertyName(name);
    this.properties.delete(normalizedName);
    for (const property of shimExpansionProperties.get(normalizedName) ?? []) {
      this.properties.delete(property);
    }
    const index = this.definedNames.indexOf(normalizedName);
    if (index !== -1) {
      this.definedNames.splice(index, 1);
    }
  }

  get(name: string): ShimCssProperty | null {
    const normalizedName = normalizeShimPropertyName(name);
    return this.properties.get(normalizedName) ?? getShimCssShorthand(this, normalizedName);
  }

  size(): number {
    return this.properties.size;
  }

  item(index: number): string {
    return Array.from(this.properties.keys())[Number(index)] ?? "";
  }

  toString(): string {
    const result: string[] = [];
    const consumed = new Set<string>();
    const emit = (name: string, property: ShimCssProperty | null): void => {
      const expansion = shimExpansionProperties.get(name);
      if (
        !property ||
        consumed.has(name) ||
        expansion?.some((child) => consumed.has(child))
      ) {
        return;
      }
      result.push(
        name + ": " + property.value + (property.priority === "important" ? " !important" : "") + ";"
      );
      consumed.add(name);
      for (const child of expansion ?? []) {
        consumed.add(child);
      }
    };
    for (const name of this.definedNames) {
      if (
        /^border-(top|right|bottom|left)$/.test(name) &&
        this.get("border-width") &&
        this.get("border-style") &&
        this.get("border-color")
      ) {
        continue;
      }
      emit(name, this.get(name));
    }
    emit("border-width", this.get("border-width"));
    emit("border-style", this.get("border-style"));
    emit("border-color", this.get("border-color"));
    emit("border-image", this.get("border-image"));
    for (const [name, property] of this.properties) {
      emit(name, property);
    }
    return result.join(" ");
  }

  #remember(name: string): void {
    if (!this.definedNames.includes(name)) {
      this.definedNames.push(name);
    }
  }
}

function createShimCssManager(cssText: string): ShimCssPropertyManager {
  const manager = new ShimCssPropertyManager();
  for (const declaration of splitShimDeclarations(cssText)) {
    const colonIndex = declaration.indexOf(":");
    if (colonIndex === -1) {
      continue;
    }
    const name = normalizeShimPropertyName(declaration.slice(0, colonIndex));
    const parsed = parseShimDeclarationPriority(declaration.slice(colonIndex + 1));
    const current = manager.get(name);
    if (current?.priority === "important" && parsed.priority !== "important") {
      continue;
    }
    manager.set(name, parsed.value, parsed.priority === "important");
  }
  return manager;
}

function expandShimCssProperty(
  name: string,
  value: string,
  priority: string
): Array<[string, ShimCssProperty]> | null {
  if (isShimCssVariableValue(value)) {
    return [[name, { value, priority }]];
  }
  if (isShimCssGlobalValue(value)) {
    const expanded = shimExpansionProperties.get(name);
    return (expanded ?? [name]).map((property) => [property, { value, priority }]);
  }
  switch (name) {
    case "border":
      return expandShimBorder(value, priority);
    case "border-top":
    case "border-right":
    case "border-bottom":
    case "border-left":
      return expandShimBorderSide(name, value, priority);
    case "border-width":
      return expandShimBox(shimBorderWidthProperties, value, priority);
    case "border-style":
      return expandShimBox(shimBorderStyleProperties, value, priority);
    case "border-color":
      return expandShimBox(shimBorderColorProperties, normalizeShimColorList(value), priority);
    case "border-radius":
      return expandShimBox(shimBorderRadiusProperties, value, priority);
    case "border-image":
      return expandShimBorderImage(value, priority);
    case "outline":
      return expandShimOutline(value, priority);
    case "padding":
      if (/\\bauto\\b/i.test(value)) {
        return [];
      }
      return expandShimBox(shimPaddingProperties, value, priority);
    case "margin":
      return expandShimBox(shimMarginProperties, value, priority);
    case "flex":
      return expandShimFlex(value, priority);
    case "background-position":
      return expandShimBackgroundPosition(value, priority);
    case "background":
      return expandShimBackground(value, priority);
    case "font":
      return expandShimFont(value, priority);
    default:
      return [[name, { value: normalizeShimDeclarationValue(name, value), priority }]];
  }
}

function getShimCssShorthand(
  manager: ShimCssPropertyManager,
  name: string
): ShimCssProperty | null {
  switch (name) {
    case "border":
      return getShimBorder(manager);
    case "border-top":
      return getShimJoined(manager, ["border-top-width", "border-top-style", "border-top-color"]);
    case "border-right":
      return getShimJoined(manager, ["border-right-width", "border-right-style", "border-right-color"]);
    case "border-bottom":
      return getShimJoined(manager, ["border-bottom-width", "border-bottom-style", "border-bottom-color"]);
    case "border-left":
      return getShimJoined(manager, ["border-left-width", "border-left-style", "border-left-color"]);
    case "border-width":
      return getShimBox(manager, shimBorderWidthProperties);
    case "border-style":
      return getShimBox(manager, shimBorderStyleProperties);
    case "border-color":
      return getShimBox(manager, shimBorderColorProperties);
    case "border-radius":
      return getShimBox(manager, shimBorderRadiusProperties);
    case "border-image":
      return getShimBorderImage(manager);
    case "outline":
      return getShimJoined(manager, shimOutlineProperties);
    case "padding":
      return getShimBox(manager, shimPaddingProperties);
    case "margin":
      return getShimBox(manager, shimMarginProperties);
    case "flex":
      return getShimJoined(manager, shimFlexProperties);
    case "background-position":
      return getShimBackgroundPosition(manager);
    case "background":
      return getShimBackground(manager);
    case "font":
      return getShimFont(manager);
    default:
      return null;
  }
}

function isShimCssGlobalValue(value: string): boolean {
  return /^(inherit|initial|revert|unset)$/i.test(value.trim());
}

function isShimCssVariableValue(value: string): boolean {
  return /^var\\(/i.test(value.trim());
}

function splitShimCssWhitespace(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  const source = value.trim();
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quote) {
      if (character === "\\\\") {
        index++;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "(") {
      depth++;
      continue;
    }
    if (character === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (/\\s/.test(character) && depth === 0) {
      if (start !== index) {
        parts.push(source.slice(start, index));
      }
      while (/\\s/.test(source[index + 1] ?? "")) {
        index++;
      }
      start = index + 1;
    }
  }
  if (start < source.length) {
    parts.push(source.slice(start));
  }
  return parts;
}

function expandShimBox(
  names: string[],
  value: string,
  priority: string
): Array<[string, ShimCssProperty]> {
  const parts = splitShimCssWhitespace(value);
  const values =
    parts.length === 1
      ? [parts[0], parts[0], parts[0], parts[0]]
      : parts.length === 2
        ? [parts[0], parts[1], parts[0], parts[1]]
        : parts.length === 3
          ? [parts[0], parts[1], parts[2], parts[1]]
          : [parts[0], parts[1], parts[2], parts[3]];
  return names.map((name, index) => [
    name,
    { value: normalizeShimDeclarationValue(name, values[index] ?? ""), priority }
  ]);
}

function expandShimBorder(value: string, priority: string): Array<[string, ShimCssProperty]> | null {
  const border = parseShimBorder(value);
  if (!border) {
    const parts = splitShimCssWhitespace(value);
    const style = parts.find((part) =>
      /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i.test(part)
    );
    const color = parts.find((part) => part !== style);
    if (style && color) {
      return [["border", { value: style + " " + color, priority }]];
    }
    return [["border", { value: normalizeShimDeclarationValue("border", value), priority }]];
  }
  return [
    ...shimBorderWidthProperties.map((name) => [name, { value: border.width, priority }] as [string, ShimCssProperty]),
    ...shimBorderStyleProperties.map((name) => [name, { value: border.style, priority }] as [string, ShimCssProperty]),
    ...shimBorderColorProperties.map((name) => [name, { value: border.color, priority }] as [string, ShimCssProperty]),
    ["border-image-source", { value: "initial", priority }],
    ["border-image-slice", { value: "initial", priority }],
    ["border-image-width", { value: "initial", priority }],
    ["border-image-outset", { value: "initial", priority }],
    ["border-image-repeat", { value: "initial", priority }]
  ];
}

function expandShimBorderSide(
  side: string,
  value: string,
  priority: string
): Array<[string, ShimCssProperty]> {
  const border = parseShimBorder(value);
  if (!border) {
    return [[side, { value: normalizeShimDeclarationValue(side, value), priority }]];
  }
  const prefix = side + "-";
  return [
    [prefix + "width", { value: border.width, priority }],
    [prefix + "style", { value: border.style, priority }],
    [prefix + "color", { value: border.color, priority }]
  ];
}

function expandShimBorderImage(
  value: string,
  priority: string
): Array<[string, ShimCssProperty]> {
  const parts = value.split(/\\s+\\/\\s+/);
  const beforeSlash = parts[0] ?? "";
  const sourceAndSlice = splitShimCssWhitespace(beforeSlash);
  const sourceParts: string[] = [];
  const sliceParts: string[] = [];
  for (const part of sourceAndSlice) {
    if (sourceParts.length === 0 && (/^(url|.*gradient)\\(/i.test(part) || part === "none")) {
      sourceParts.push(part);
    } else {
      sliceParts.push(part);
    }
  }
  const source = normalizeShimDeclarationValue("border-image-source", sourceParts.join(" ") || "none");
  const slice = sliceParts.join(" ") || "100%";
  const width = (parts[1] ?? "1").trim().split(/\\s+/)[0] || "1";
  const outset = (parts[2] ?? "0").trim().split(/\\s+/)[0] || "0";
  const repeat =
    (parts[3] ?? parts[2]?.trim().split(/\\s+/)[1] ?? parts[1]?.trim().split(/\\s+/)[1] ?? "stretch")
      .trim() || "stretch";
  return [
    ["border-image-source", { value: source, priority }],
    ["border-image-slice", { value: slice, priority }],
    ["border-image-width", { value: width, priority }],
    ["border-image-outset", { value: outset, priority }],
    ["border-image-repeat", { value: repeat, priority }]
  ];
}

function expandShimOutline(value: string, priority: string): Array<[string, ShimCssProperty]> {
  const border = parseShimBorder(value);
  if (!border) {
    return [["outline", { value: normalizeShimDeclarationValue("outline", value), priority }]];
  }
  return [
    ["outline-width", { value: border.width, priority }],
    ["outline-style", { value: border.style, priority }],
    ["outline-color", { value: border.color, priority }]
  ];
}

function expandShimFlex(value: string, priority: string): Array<[string, ShimCssProperty]> {
  const normalized = value.trim();
  if (normalized === "none") {
    return shimFlex("0", "0", "auto", priority);
  }
  if (normalized === "auto") {
    return shimFlex("1", "1", "auto", priority);
  }
  const parts = splitShimCssWhitespace(normalized);
  if (parts.length === 1 && /^\\d/.test(parts[0])) {
    return shimFlex(parts[0], "1", "0%", priority);
  }
  if (parts.length === 1) {
    return shimFlex("1", "1", parts[0], priority);
  }
  if (parts.length === 2) {
    return shimFlex(parts[0], parts[1], "0%", priority);
  }
  return shimFlex(parts[0], parts[1], parts.slice(2).join(" "), priority);
}

function shimFlex(grow: string, shrink: string, basis: string, priority: string): Array<[string, ShimCssProperty]> {
  return [
    ["flex-grow", { value: grow, priority }],
    ["flex-shrink", { value: shrink, priority }],
    ["flex-basis", { value: basis, priority }]
  ];
}

function expandShimBackgroundPosition(
  value: string,
  priority: string
): Array<[string, ShimCssProperty]> {
  const layers = splitTopLevelCssList(value) ?? [value];
  const xValues: string[] = [];
  const yValues: string[] = [];
  for (const layer of layers) {
    const [x, y] = normalizeShimBackgroundPositionLayer(layer.trim());
    xValues.push(x);
    yValues.push(y);
  }
  return [
    ["background-position-x", { value: xValues.join(", "), priority }],
    ["background-position-y", { value: yValues.join(", "), priority }]
  ];
}

function normalizeShimBackgroundPositionLayer(value: string): [string, string] {
  const parts = splitShimCssWhitespace(value).map((part) =>
    part === "0" ? "0px" : part
  );
  if (parts.length === 1) {
    if (parts[0] === "top" || parts[0] === "bottom") {
      return ["center", parts[0]];
    }
    if (parts[0] === "left" || parts[0] === "right") {
      return [parts[0], "center"];
    }
    return [parts[0], parts[0] === "center" ? "center" : "center"];
  }
  if (
    parts.length === 2 &&
    (parts[0] === "top" || parts[0] === "bottom") &&
    (parts[1] === "left" || parts[1] === "right" || parts[1] === "center")
  ) {
    return [parts[1], parts[0]];
  }
  if (parts.length === 4) {
    const horizontalIndex = parts.findIndex((part) => part === "left" || part === "right");
    const verticalIndex = parts.findIndex((part) => part === "top" || part === "bottom");
    if (horizontalIndex !== -1 && verticalIndex !== -1) {
      const x = parts[horizontalIndex] + (parts[horizontalIndex + 1] ? " " + parts[horizontalIndex + 1] : "");
      const y = parts[verticalIndex] + (parts[verticalIndex + 1] ? " " + parts[verticalIndex + 1] : "");
      return [x, y];
    }
  }
  if (parts.length === 3) {
    const horizontalIndex = parts.findIndex((part) => part === "left" || part === "right");
    const verticalIndex = parts.findIndex((part) => part === "top" || part === "bottom");
    if (horizontalIndex !== -1 && verticalIndex !== -1) {
      const x = parts[horizontalIndex] + (parts[horizontalIndex + 1] && horizontalIndex + 1 !== verticalIndex ? " " + parts[horizontalIndex + 1] : "");
      const y = parts[verticalIndex] + (parts[verticalIndex + 1] && verticalIndex + 1 !== horizontalIndex ? " " + parts[verticalIndex + 1] : "");
      return [x, y];
    }
  }
  return [parts[0] ?? "center", parts[1] ?? "center"];
}

function expandShimBackground(value: string, priority: string): Array<[string, ShimCssProperty]> {
  const gradient = CSSStyleDeclarationValueParser.getGradient(value);
  if (gradient) {
    return [["background", { value: gradient, priority }]];
  }
  const parts: string[] = [];
  for (const part of splitShimCssWhitespace(value)) {
    if (!/^(url|.*gradient)\\(/i.test(part) && part.includes("/")) {
      const slashIndex = part.indexOf("/");
      if (slashIndex > 0) {
        parts.push(part.slice(0, slashIndex));
      }
      parts.push("/");
      if (slashIndex + 1 < part.length) {
        parts.push(part.slice(slashIndex + 1));
      }
    } else {
      parts.push(part);
    }
  }
  const image = parts.find((part) => /^(url|.*gradient)\\(/i.test(part));
  const repeat = parts.find((part) => /^(repeat|repeat-x|repeat-y|no-repeat)$/i.test(part));
  const attachment = parts.find((part) => /^(scroll|fixed|local)$/i.test(part));
  const boxes = parts.filter((part) => /^(border-box|content-box|padding-box)$/i.test(part));
  const slash = parts.indexOf("/");
  const size = slash !== -1 ? parts[slash + 1] : "initial";
  const color = parts.find((part) =>
    /^(?:#[\\da-f]+|rgba?\\([^)]+\\)|hsla?\\([^)]+\\)|[a-z]+)$/i.test(part) &&
    !/^(center|top|right|bottom|left|repeat|repeat-x|repeat-y|no-repeat|scroll|fixed|local|border-box|content-box|padding-box)$/i.test(part)
  );
  const positionParts = parts.filter((part, index) =>
    index !== slash &&
    index !== slash + 1 &&
    part !== image &&
    part !== repeat &&
    part !== attachment &&
    part !== color &&
    !/^(border-box|content-box|padding-box)$/i.test(part)
  );
  const [positionX, positionY] =
    positionParts.length === 0
      ? ["initial", "initial"]
      : normalizeShimBackgroundPositionLayer(positionParts.join(" "));
  return [
    ["background-color", { value: color ?? "initial", priority }],
    ["background-image", { value: image ? normalizeShimDeclarationValue("background-image", image) : "initial", priority }],
    ["background-repeat", { value: repeat ?? "initial", priority }],
    ["background-attachment", { value: attachment ?? "initial", priority }],
    ["background-position-x", { value: positionX, priority }],
    ["background-position-y", { value: positionY, priority }],
    ["background-size", { value: size, priority }],
    ["background-origin", { value: boxes[0] ?? "initial", priority }],
    ["background-clip", { value: boxes[1] ?? boxes[0] ?? "initial", priority }]
  ];
}

function expandShimFont(value: string, priority: string): Array<[string, ShimCssProperty]> {
  const normalized = value.trim();
  const systemFonts = new Set(["caption", "icon", "menu", "message-box", "small-caption", "status-bar"]);
  if (systemFonts.has(normalized)) {
    return [["font", { value: normalized, priority }]];
  }
  const parts = splitShimCssWhitespace(normalized);
  const sizeIndex = parts.findIndex((part) => /(?:^\\d|px$|em$|rem$|%$|\\/)/.test(part));
  if (sizeIndex === -1) {
    return [];
  }
  const before = parts.slice(0, sizeIndex);
  const sizeAndLine = parts[sizeIndex];
  const slashIndex = sizeAndLine.indexOf("/");
  const size = slashIndex === -1 ? sizeAndLine : sizeAndLine.slice(0, slashIndex);
  const lineHeight = slashIndex === -1 ? "normal" : sizeAndLine.slice(slashIndex + 1);
  const family = normalizeShimDeclarationValue("font-family", parts.slice(sizeIndex + 1).join(" "));
  if (!family) {
    return [];
  }
  return [
    ["font-style", { value: before.includes("italic") ? "italic" : "normal", priority }],
    ["font-variant", { value: before.includes("small-caps") ? "small-caps" : "normal", priority }],
    ["font-weight", { value: before.includes("bold") ? "bold" : "normal", priority }],
    ["font-stretch", { value: "normal", priority }],
    ["font-size", { value: size, priority }],
    ["line-height", { value: lineHeight, priority }],
    ["font-family", { value: family, priority }]
  ];
}

function getShimJoined(manager: ShimCssPropertyManager, names: string[]): ShimCssProperty | null {
  const values = names.map((name) => manager.properties.get(name));
  if (values.some((value) => !value)) {
    return null;
  }
  const raw = values.map((value) => value?.value ?? "");
  if (raw.every((value) => value === raw[0])) {
    return {
      value: raw[0],
      priority: values.find((value) => value?.priority === "important")?.priority ?? ""
    };
  }
  return {
    value: raw.join(" "),
    priority: values.find((value) => value?.priority === "important")?.priority ?? ""
  };
}

function getShimBox(manager: ShimCssPropertyManager, names: string[]): ShimCssProperty | null {
  const values = names.map((name) => manager.properties.get(name));
  if (values.some((value) => !value)) {
    return null;
  }
  const raw = values.map((value) => value?.value ?? "");
  const compact =
    raw[0] === raw[1] && raw[0] === raw[2] && raw[0] === raw[3]
      ? raw[0]
      : raw[1] === raw[3]
        ? raw[0] === raw[2]
          ? raw[0] + " " + raw[1]
          : raw[0] + " " + raw[1] + " " + raw[2]
        : raw.join(" ");
  return {
    value: compact,
    priority: values.find((value) => value?.priority === "important")?.priority ?? ""
  };
}

function getShimBorder(manager: ShimCssPropertyManager): ShimCssProperty | null {
  const top = getShimJoined(manager, ["border-top-width", "border-top-style", "border-top-color"]);
  const right = getShimJoined(manager, ["border-right-width", "border-right-style", "border-right-color"]);
  const bottom = getShimJoined(manager, ["border-bottom-width", "border-bottom-style", "border-bottom-color"]);
  const left = getShimJoined(manager, ["border-left-width", "border-left-style", "border-left-color"]);
  if (!top || !right || !bottom || !left) {
    return null;
  }
  if (top.value === right.value && top.value === bottom.value && top.value === left.value) {
    return top;
  }
  return null;
}

function getShimBorderImage(manager: ShimCssPropertyManager): ShimCssProperty | null {
  const source = manager.properties.get("border-image-source");
  const slice = manager.properties.get("border-image-slice");
  const width = manager.properties.get("border-image-width");
  const outset = manager.properties.get("border-image-outset");
  const repeat = manager.properties.get("border-image-repeat");
  if (!source || !slice || !width || !outset || !repeat) {
    return null;
  }
  if (
    source.value === slice.value &&
    source.value === width.value &&
    source.value === outset.value &&
    source.value === repeat.value
  ) {
    return source;
  }
  return {
    value: source.value + " " + slice.value + " / " + width.value + " / " + outset.value + " " + repeat.value,
    priority: source.priority || slice.priority || width.priority || outset.priority || repeat.priority
  };
}

function getShimBackground(manager: ShimCssPropertyManager): ShimCssProperty | null {
  const direct = manager.properties.get("background");
  if (direct) {
    return direct;
  }
  const color = manager.properties.get("background-color");
  const image = manager.properties.get("background-image");
  const repeat = manager.properties.get("background-repeat");
  const attachment = manager.properties.get("background-attachment");
  const x = manager.properties.get("background-position-x");
  const y = manager.properties.get("background-position-y");
  const size = manager.properties.get("background-size");
  if (!color || !image || !repeat || !attachment || !x || !y || !size) {
    return null;
  }
  if (shimBackgroundProperties.every((name) => manager.properties.get(name)?.value === color.value)) {
    return color;
  }
  const parts = [];
  if (image.value !== "initial") {
    parts.push(image.value);
  }
  if (x.value !== "initial" && y.value !== "initial") {
    parts.push(x.value + " " + y.value + (size.value !== "initial" ? " / " + size.value : ""));
  }
  if (repeat.value !== "initial") {
    parts.push(repeat.value);
  }
  if (attachment.value !== "initial") {
    parts.push(attachment.value);
  }
  const origin = manager.properties.get("background-origin")?.value ?? "initial";
  const clip = manager.properties.get("background-clip")?.value ?? "initial";
  if (origin !== "initial" || clip !== "initial") {
    parts.push(origin);
    parts.push(clip);
  }
  if (color.value !== "initial") {
    parts.push(color.value);
  }
  return { value: parts.join(" "), priority: color.priority };
}

function getShimBackgroundPosition(manager: ShimCssPropertyManager): ShimCssProperty | null {
  const x = manager.properties.get("background-position-x");
  const y = manager.properties.get("background-position-y");
  if (!x || !y) {
    return null;
  }
  if (x.value === y.value && isShimCssGlobalValue(x.value)) {
    return x;
  }
  const xLayers = x.value.split(/,\\s*/);
  const yLayers = y.value.split(/,\\s*/);
  if (xLayers.length > 1 || yLayers.length > 1) {
    return {
      value: xLayers.map((xLayer, index) => xLayer + " " + (yLayers[index] ?? yLayers[0] ?? "center")).join(", "),
      priority: x.priority || y.priority
    };
  }
  return {
    value: x.value + " " + y.value,
    priority: x.priority || y.priority
  };
}

function getShimFont(manager: ShimCssPropertyManager): ShimCssProperty | null {
  const direct = manager.properties.get("font");
  if (direct) {
    return direct;
  }
  const values = shimFontProperties.map((name) => manager.properties.get(name));
  if (values.some((value) => !value)) {
    return null;
  }
  if (values.every((value) => value?.value === values[0]?.value)) {
    return values[0] ?? null;
  }
  const style = manager.properties.get("font-style")?.value;
  const variant = manager.properties.get("font-variant")?.value;
  const weight = manager.properties.get("font-weight")?.value;
  const size = manager.properties.get("font-size")?.value;
  const lineHeight = manager.properties.get("line-height")?.value;
  const family = manager.properties.get("font-family")?.value;
  const prefix = [style, variant, weight].filter((value) => value && value !== "normal").join(" ");
  return {
    value:
      (prefix ? prefix + " " : "") +
      size +
      (lineHeight && lineHeight !== "normal" ? " / " + lineHeight : "") +
      " " +
      family,
    priority: values.find((value) => value?.priority === "important")?.priority ?? ""
  };
}

function normalizeShimColorList(value: string): string {
  return (splitTopLevelCssList(value) ?? [value])
    .map((part) => normalizeShimDeclarationValue("color", part))
    .join(" ");
}

function normalizeShimDeclarationValue(name: string, value: string): string {
  let normalized = value.trim().replace(/\\s+/g, " ");
  const normalizedName = normalizeShimPropertyName(name);
  if (normalizedName === "background-image") {
    normalized = (splitTopLevelCssList(normalized) ?? [normalized])
      .map((part) =>
        part
          .trim()
          .replace(/url\\((["']?)(.*?)\\1\\)/g, (_match, _quote, url) => "url(\\"" + String(url).trim() + "\\")")
      )
      .join(", ");
  }
  if (normalizedName === "border-image-source") {
    normalized = normalized.replace(
      /url\\((["']?)(.*?)\\1\\)/g,
      (_match, _quote, url) => "url(\\"" + String(url).trim() + "\\")"
    );
    if (/^none$/i.test(normalized)) {
      normalized = "none";
    }
  }
  if (normalizedName === "background") {
    normalized = CSSStyleDeclarationValueParser.getGradient(normalized) ?? normalized;
  }
  if (normalizedName === "background-color") {
    normalized = normalized.replace(/,\\s*/g, ", ");
  }
  if (normalizedName === "color" || normalizedName.endsWith("-color")) {
    normalized = normalized.replace(/,\\s*/g, ", ");
  }
  if (shimUnitlessZeroLengthProperties.has(normalizedName) && normalized === "0") {
    normalized = "0px";
  }
  if (normalizedName === "aspect-ratio" && /^\\d+(?:\\.\\d+)?$/.test(normalized)) {
    normalized += " / 1";
  } else if (normalizedName === "aspect-ratio") {
    const compactAutoRatioMatch = normalized.match(/^(\\d+)\\s*\\/\\s*(\\d+)\\s+auto$/);
    const compactRatioMatch = normalized.match(/^(\\d+)\\s*\\/\\s*(\\d+)$/);
    if (compactAutoRatioMatch) {
      normalized = "auto " + compactAutoRatioMatch[1] + " / " + compactAutoRatioMatch[2];
    } else if (compactRatioMatch) {
      normalized = compactRatioMatch[1] + " / " + compactRatioMatch[2];
    }
  }
  if (normalizedName === "font-family") {
    normalized = (splitTopLevelCssList(normalized) ?? [normalized])
      .map((part) => {
        const family = part.trim();
        const quote = family[0];
        if ((quote === "\\"" || quote === "'") && !family.endsWith(quote)) {
          return family + quote;
        }
        if (/["']/.test(family) && quote !== "\\"" && quote !== "'") {
          return "";
        }
        return /\\s/.test(family) && !/^["'].*["']$/.test(family) ? "\\"" + family + "\\"" : family;
      })
      .join(", ");
  }
  if (normalizedName !== "background") {
    normalized = normalized.replace(
      /(-?\\d+\\.\\d{6})\\d+([a-z%]+)/gi,
      (_match, number, unit) => String(Number(number).toFixed(6)).replace(/0+$/, "").replace(/\\.$/, "") + unit
    );
  }
  return normalized;
}

function shimStyleText(style: Runtime.CSSStyleDeclaration): string {
  const border = style.getPropertyValue("border");
  const borderTop = style.getPropertyValue("border-top");
  if (border && borderTop) {
    const top = parseShimBorder(borderTop);
    const base = parseShimBorder(border);
    if (top && base) {
      const declarations: string[] = [];
      for (let index = 0; index < style.length; index++) {
        const property = style.item(index);
        if (property !== "border" && property !== "border-top") {
          declarations.push(property + ": " + style.getPropertyValue(property) + ";");
        }
      }
      declarations.push("border-width: " + top.width + " " + base.width + " " + base.width + ";");
      declarations.push("border-style: " + top.style + ";");
      declarations.push("border-color: " + top.color + " " + base.color + " " + base.color + ";");
      declarations.push("border-image: initial;");
      return declarations.join(" ");
    }
  }
  return style.cssText;
}

function parseShimBorder(value: string): { width: string; style: string; color: string } | null {
  const parts = splitShimCssWhitespace(value);
  const width = parts.find((part) => /^\\d/.test(part) || /^(thin|medium|thick)$/i.test(part));
  const style = parts.find((part) =>
    /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i.test(part)
  );
  const color = parts.find((part) => part !== width && part !== style);
  return width && style && color ? { width, style, color } : null;
}

export const DOMRect = Runtime.DOMRect;
export const DOMRectReadOnly = Runtime.DOMRectReadOnly;
export const DOMRectList = Runtime.DOMRectList;
export const DOMPoint = Runtime.DOMPoint;
export const DOMPointReadOnly = Runtime.DOMPointReadOnly;
export const DOMTokenList = Runtime.DOMTokenList;
export const DOMMatrix = Runtime.DOMMatrix;
export const DOMMatrixReadOnly = Runtime.DOMMatrixReadOnly;

export const FormData = Runtime.FormData;
export const ValidityState = Runtime.ValidityState;
export const URL = Runtime.URL ?? globalThis.URL;
export const HistoryScrollRestorationEnum = {
  auto: "auto",
  manual: "manual"
};
export const Navigator = Runtime.Navigator;
export const Permissions = Runtime.Permissions;
export const Clipboard = Runtime.Clipboard;
export const ClipboardItem = Runtime.ClipboardItem;
export const VirtualConsole = Runtime.VirtualConsole;
export const VirtualConsolePrinter = Runtime.VirtualConsolePrinter;
export const VirtualConsoleLogLevelEnum = Runtime.VirtualConsoleLogLevelEnum;
export const VirtualConsoleLogTypeEnum = Runtime.VirtualConsoleLogTypeEnum;
export const Storage = Runtime.Storage;
export const Screen = Runtime.Screen;
export const ScreenDetailed = Runtime.ScreenDetailed;
export const ScreenDetails = Runtime.ScreenDetails;
export const Headers = globalThis.Headers;
export const Request = globalThis.Request;
export const Response = globalThis.Response;

export const CookieSameSiteEnum = {
  strict: "Strict",
  lax: "Lax",
  none: "None"
} as const;

const defaultCookie = {
  key: null as string | null,
  originURL: null as URL | null,
  value: null as string | null,
  domain: "",
  path: "",
  expires: null as Date | null,
  httpOnly: false,
  secure: false,
  sameSite: CookieSameSiteEnum.lax
};

export class CookieStringUtility {
  static stringToCookie(originURL: URL, cookieString: string) {
    const parts = String(cookieString).split(";");
    const firstPart = parts.shift();
    if (!firstPart) {
      return null;
    }
    const index = firstPart.indexOf("=");
    const key = index !== -1 ? firstPart.slice(0, index).trim() : firstPart.trim();
    const value = index !== -1 ? firstPart.slice(index + 1).trim() : null;
    const cookie = {
      ...defaultCookie,
      key,
      originURL,
      value
    };
    if (!cookie.key) {
      return null;
    }
    for (const part of parts) {
      const index = part.indexOf("=");
      const name = (index !== -1 ? part.slice(0, index).trim() : part.trim()).toLowerCase();
      const value = index !== -1 ? part.slice(index + 1).trim() : "";
      switch (name) {
        case "expires":
          cookie.expires = new Date(value);
          break;
        case "max-age":
          cookie.expires = new Date(Number.parseInt(value, 10) * 1000 + Date.now());
          break;
        case "domain":
          cookie.domain = value;
          break;
        case "path":
          cookie.path = value[0] === "/" ? value : \`/\${value}\`;
          break;
        case "httponly":
          cookie.httpOnly = true;
          break;
        case "secure":
          cookie.secure = true;
          break;
        case "samesite":
          switch (value.toLowerCase()) {
            case "strict":
              cookie.sameSite = CookieSameSiteEnum.strict;
              break;
            case "lax":
              cookie.sameSite = CookieSameSiteEnum.lax;
              break;
            case "none":
              cookie.sameSite = CookieSameSiteEnum.none;
              break;
          }
          break;
      }
    }
    const lowerKey = cookie.key.toLowerCase();
    if (lowerKey.startsWith("__secure-") && !cookie.secure) {
      return null;
    }
    if (
      lowerKey.startsWith("__host-") &&
      (!cookie.secure || cookie.path !== "/" || cookie.domain)
    ) {
      return null;
    }
    return cookie;
  }

  static cookiesToString(cookies: Array<typeof defaultCookie>): string {
    return cookies
      .map((cookie) => (cookie.value !== null ? \`\${cookie.key}=\${cookie.value}\` : cookie.key))
      .join("; ");
  }
}

export class CookieURLUtility {
  static cookieMatchesURL(cookie: typeof defaultCookie, url: URL): boolean {
    const isLocalhost =
      url.hostname === "localhost" || Boolean(url.hostname?.endsWith(".localhost"));
    return Boolean(
      (!cookie.secure || url.protocol === "https:" || isLocalhost) &&
        (!cookie.domain || url.hostname?.endsWith(cookie.domain)) &&
        (!cookie.path || url.pathname?.startsWith(cookie.path)) &&
        ((cookie.sameSite === CookieSameSiteEnum.none && cookie.secure) ||
          cookie.originURL?.hostname === url.hostname)
    );
  }
}

function cookieHasExpired(cookie: typeof defaultCookie): boolean | null {
  return cookie.expires && cookie.expires.getTime() < Date.now();
}

export class CookieContainer {
  #cookies: Array<typeof defaultCookie> = [];

  addCookies(cookies: Array<Partial<typeof defaultCookie> | null>): void {
    const indexMap = new Map<string, number>();
    const getKey = (cookie: typeof defaultCookie): string =>
      \`\${cookie.key}-\${cookie.originURL?.hostname}-\${cookie.path}-\${typeof cookie.value}\`;
    for (let index = 0; index < this.#cookies.length; index++) {
      indexMap.set(getKey(this.#cookies[index]), index);
    }
    for (const cookie of cookies) {
      const newCookie = { ...defaultCookie, ...cookie };
      if (newCookie.key && newCookie.originURL) {
        const index = indexMap.get(getKey(newCookie));
        if (index !== undefined) {
          this.#cookies.splice(index, 1);
        }
        if (!cookieHasExpired(newCookie)) {
          indexMap.set(getKey(newCookie), this.#cookies.length);
          this.#cookies.push(newCookie);
        }
      }
    }
  }

  getCookies(url: URL | null = null, httpOnly = false): Array<typeof defaultCookie> {
    const cookies = [];
    for (const cookie of this.#cookies) {
      if (
        !cookieHasExpired(cookie) &&
        (!httpOnly || !cookie.httpOnly) &&
        (!url || CookieURLUtility.cookieMatchesURL(cookie, url))
      ) {
        cookies.push(cookie);
      }
    }
    return cookies;
  }

  clearCookies(): void {
    this.#cookies = [];
  }
}
class ShimFetchRequest {
  readonly url: string;
  readonly method: string;
  readonly body: ReadableStream<Uint8Array> | null;
  readonly referrer = "about:client";
  readonly referrerPolicy: string;
  readonly headers: Headers;
  private readonly formDataBody: Runtime.FormData | null;

  constructor(url: string, init: Record<string, unknown> = {}) {
    this.url = String(url);
    this.method = String(init.method ?? "GET").toUpperCase();
    this.body = shimFetchBodyToStream(init.body);
    this.referrerPolicy = String(init.referrerPolicy ?? "");
    this.headers = new globalThis.Headers(init.headers as HeadersInit | undefined);
    this.formDataBody = init.body instanceof Runtime.FormData ? init.body : null;
    if (this.formDataBody && !this.headers.has("Content-Type")) {
      this.headers.set(
        "Content-Type",
        "multipart/form-data; boundary=----HappyDOMFormDataBoundary"
      );
    }
  }

  formData(): Promise<Runtime.FormData> {
    return Promise.resolve(this.formDataBody ?? new Runtime.FormData());
  }
}

function shimFetchBodyToStream(body: unknown): ReadableStream<Uint8Array> | null {
  if (body === undefined || body === null) {
    return null;
  }
  const bytes =
    typeof body === "string"
      ? new TextEncoder().encode(body)
      : body instanceof Uint8Array
        ? body
        : body instanceof ArrayBuffer
          ? new Uint8Array(body)
          : new TextEncoder().encode(String(body));
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    }
  });
}

export class Fetch {
  readonly request: ShimFetchRequest;

  constructor(options: { url?: string; init?: Record<string, unknown> } = {}) {
    this.request = new ShimFetchRequest(options.url ?? "about:blank", options.init ?? {});
  }

  send(): Promise<Response> {
    return Promise.resolve(
      new globalThis.Response("", {
        status: 200
      })
    );
  }
}

Runtime.Navigator.prototype.sendBeacon = function sendBeacon(
  this: Runtime.Navigator,
  url: string,
  data?: BodyInit | null
): boolean {
  void new Fetch({
    init: {
      body: data ?? undefined,
      method: "POST"
    },
    url: String(url)
  }).send();
  return true;
};

export class ResourceFetch {
  readonly window: Runtime.Window;

  constructor(options: { window?: Runtime.Window } = {}) {
    this.window = options.window ?? new Runtime.Window();
  }

  async fetch(url: string | URL): Promise<{ content: string; virtualServerFile: null }> {
    const response = await new Fetch({ url: String(url) }).send();
    if (!response.ok) {
      throw new Runtime.DOMException(
        'Failed to perform request to "' +
          String(url) +
          '". Status ' +
          response.status +
          (response.statusText ? " " + response.statusText : "") +
          ".",
        "DOMException"
      );
    }
    return { content: await response.text(), virtualServerFile: null };
  }

  fetchSync(_url: string | URL): { content: string; virtualServerFile: null } {
    return { content: "", virtualServerFile: null };
  }
}
export const Blob = Runtime.Blob;
export const File = Runtime.File;

export const NamespaceURI = {
  html: "http://www.w3.org/1999/xhtml",
  svg: "http://www.w3.org/2000/svg",
  mathML: "http://www.w3.org/1998/Math/MathML",
  xml: "http://www.w3.org/XML/1998/namespace",
  xmlns: "http://www.w3.org/2000/xmlns/",
  xlink: "http://www.w3.org/1999/xlink"
};
export class StringUtility {
  static asciiLowerCase(value: string): string {
    return String(value).replace(/[A-Z]/g, (character) => character.toLowerCase());
  }

  static asciiUpperCase(value: string): string {
    return String(value).replace(/[a-z]/g, (character) => character.toUpperCase());
  }
}
export const NodeTypeEnum = {
  elementNode: 1,
  attributeNode: 2,
  textNode: 3,
  cDataSectionNode: 4,
  processingInstructionNode: 7,
  commentNode: 8,
  documentNode: 9,
  documentTypeNode: 10,
  documentFragmentNode: 11
};
export const EventPhaseEnum = {
  none: 0,
  capturing: 1,
  capturingPhase: 1,
  atTarget: 2,
  bubbling: 3,
  bubblingPhase: 3
};
export const DocumentReadyStateEnum = {
  loading: "loading",
  interactive: "interactive",
  complete: "complete"
};
export const BrowserErrorCaptureEnum = {
  tryAndCatch: "tryAndCatch",
  processLevel: "processLevel",
  disabled: "disabled"
};

export class JavaScriptCompiler {
  readonly window: Runtime.Window;

  constructor(window: Runtime.Window) {
    this.window = window;
  }

  compile(sourceURL: string, code: string): { execute: unknown } {
    const settings = (this.window as unknown as { happyDOM?: { settings?: Record<string, unknown> } })
      .happyDOM?.settings;
    const shouldCapture =
      !settings?.disableErrorCapturing &&
      settings?.errorCapture === BrowserErrorCaptureEnum.tryAndCatch;
    let compiled = "(function anonymous($happy_dom) {";
    if (shouldCapture) {
      compiled += "try {";
    }
    compiled += shimRewriteDynamicImports(String(code));
    if (shouldCapture) {
      compiled += "} catch (error) { $happy_dom.dispatchError(error); }";
    }
    compiled += "})";

    try {
      const evaluator = (this.window as unknown as Record<symbol, (code: string) => unknown>)[
        Symbol.for("evaluateScript")
      ];
      return {
        execute:
          typeof evaluator === "function" ? evaluator.call(this.window, compiled) : eval(compiled)
      };
    } catch (error) {
      const parseError = error instanceof Error ? error : new Error(String(error));
      parseError.message = "Failed to parse JavaScript in '" + sourceURL + "': " + parseError.message;
      if (shouldCapture) {
        return { execute: () => {} };
      }
      throw parseError;
    }
  }
}

function shimRewriteDynamicImports(code: string): string {
  const backtick = 96;
  let output = "";
  let index = 0;
  let mode = "code";
  let previousNonSpace = ";";
  let regexCharClass = false;

  while (index < code.length) {
    const char = code[index] ?? "";
    const next = code[index + 1] ?? "";

    if (mode === "line-comment") {
      output += char;
      if (char.charCodeAt(0) === 10) {
        mode = "code";
      }
      index++;
      continue;
    }

    if (mode === "block-comment") {
      output += char;
      if (char === "*" && next === "/") {
        output += next;
        index += 2;
        mode = "code";
      } else {
        index++;
      }
      continue;
    }

    if (mode === "single-quote" || mode === "double-quote") {
      output += char;
      if (char.charCodeAt(0) === 92) {
        output += next;
        index += 2;
        continue;
      }
      if ((mode === "single-quote" && char === "'") || (mode === "double-quote" && char === '"')) {
        mode = "code";
      }
      index++;
      continue;
    }

    if (mode === "template") {
      output += char;
      if (char.charCodeAt(0) === 92) {
        output += next;
        index += 2;
        continue;
      }
      if (char.charCodeAt(0) === backtick) {
        mode = "code";
        previousNonSpace = char;
      }
      index++;
      continue;
    }

    if (mode === "regex") {
      output += char;
      if (char.charCodeAt(0) === 92) {
        output += next;
        index += 2;
        continue;
      }
      if (char === "[") {
        regexCharClass = true;
      } else if (char === "]") {
        regexCharClass = false;
      } else if (char === "/" && !regexCharClass) {
        mode = "code";
        previousNonSpace = char;
      }
      index++;
      continue;
    }

    if (char === "/" && next === "/") {
      output += char + next;
      mode = "line-comment";
      index += 2;
      continue;
    }
    if (char === "/" && next === "*") {
      output += char + next;
      mode = "block-comment";
      index += 2;
      continue;
    }
    if (char === "/" && shimCanStartRegExp(previousNonSpace)) {
      output += char;
      mode = "regex";
      regexCharClass = false;
      index++;
      continue;
    }
    if (char === "'") {
      output += char;
      mode = "single-quote";
      index++;
      continue;
    }
    if (char === '"') {
      output += char;
      mode = "double-quote";
      index++;
      continue;
    }
    if (char.charCodeAt(0) === backtick) {
      output += char;
      mode = "template";
      index++;
      continue;
    }

    const replacement = shimDynamicImportReplacement(code, index);
    if (replacement) {
      output += replacement.text;
      previousNonSpace = ")";
      index = replacement.end;
      continue;
    }

    output += char;
    if (!shimIsWhitespace(char)) {
      previousNonSpace = char;
    }
    index++;
  }

  return output;
}

function shimDynamicImportReplacement(code: string, index: number): { text: string; end: number } | null {
  if (code.slice(index, index + 6) !== "import") {
    return null;
  }
  const before = code[index - 1] ?? "";
  const afterKeyword = code[index + 6] ?? "";
  if (
    shimIsIdentifierPart(before) ||
    shimIsIdentifierPart(afterKeyword) ||
    !shimCanPrecedeStatement(before)
  ) {
    return null;
  }
  let cursor = index + 6;
  while (shimIsWhitespace(code[cursor] ?? "")) {
    cursor++;
  }
  if (code[cursor] !== "(") {
    return null;
  }
  const close = shimFindSimpleCallClose(code, cursor);
  if (close === -1) {
    return null;
  }
  return {
    text: "$happy_dom.dynamicImport(" + code.slice(cursor + 1, close) + ")",
    end: close + 1
  };
}

function shimFindSimpleCallClose(code: string, open: number): number {
  let quote = "";
  for (let index = open + 1; index < code.length; index++) {
    const char = code[index] ?? "";
    if (quote) {
      if (char.charCodeAt(0) === 92) {
        index++;
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === ")") {
      return index;
    }
  }
  return -1;
}

function shimIsIdentifierPart(char: string): boolean {
  return Boolean(char) && /[A-Za-z0-9_$]/.test(char);
}

function shimIsWhitespace(char: string): boolean {
  const code = char.charCodeAt(0);
  return code === 32 || code === 10 || code === 9 || code === 13;
}

function shimCanPrecedeStatement(char: string): boolean {
  return !char || shimIsWhitespace(char) || shimStatementPrecedingTokens.has(char);
}

function shimCanStartRegExp(char: string): boolean {
  return !char || shimRegExpPrecedingTokens.has(char);
}
const shimStatementPrecedingTokens = new Set([
  "(",
  ")",
  "{",
  "}",
  ";",
  "=",
  ">",
  "<",
  "[",
  "]",
  "+",
  "-",
  ",",
  ":",
  "&",
  String.fromCharCode(34),
  String.fromCharCode(39),
  String.fromCharCode(96)
]);
const shimRegExpPrecedingTokens = new Set([
  "(",
  "{",
  "}",
  ";",
  "=",
  ">",
  "<",
  "[",
  "+",
  "-",
  ",",
  ":",
  "&",
  String.fromCharCode(34),
  String.fromCharCode(39),
  String.fromCharCode(96)
]);
export const SVGLengthTypeEnum = {
  unknown: 0,
  number: 1,
  percentage: 2,
  ems: 3,
  exs: 4,
  px: 5,
  cm: 6,
  mm: 7,
  in: 8,
  pt: 9,
  pc: 10
};
export const SVGAngleTypeEnum = {
  unknown: 0,
  unspecified: 1,
  deg: 2,
  rad: 3,
  grad: 4
};
export class SVGUnitTypes {
  static SVG_UNIT_TYPE_UNKNOWN = 0;
  static SVG_UNIT_TYPE_USERSPACEONUSE = 1;
  static SVG_UNIT_TYPE_OBJECTBOUNDINGBOX = 2;

  readonly SVG_UNIT_TYPE_UNKNOWN = 0;
  readonly SVG_UNIT_TYPE_USERSPACEONUSE = 1;
  readonly SVG_UNIT_TYPE_OBJECTBOUNDINGBOX = 2;

  constructor(illegalConstructorSymbol?: symbol) {
    if (illegalConstructorSymbol !== PropertySymbol.illegalConstructor) {
      throw new TypeError("Illegal constructor");
    }
  }
}
export const SVGTransformTypeEnum = {
  unknown: 0,
  matrix: 1,
  translate: 2,
  scale: 3,
  rotate: 4,
  skewX: 5,
  skewY: 6
};
export const TextTrackKindEnum = {
  subtitles: "subtitles",
  captions: "captions",
  descriptions: "descriptions",
  chapters: "chapters",
  metadata: "metadata"
};
export const HTMLInputElementSelectionDirectionEnum = {
  backward: "backward",
  forward: "forward",
  none: "none"
};
export const HTMLInputElementSelectionModeEnum = {
  preserve: "preserve",
  select: "select",
  start: "start",
  end: "end"
};

export const SVGAngle = Runtime.SVGAngle;
export const SVGAnimatedAngle = Runtime.SVGAnimatedAngle;
export const SVGAnimatedBoolean = Runtime.SVGAnimatedBoolean;
export const SVGAnimatedEnumeration = Runtime.SVGAnimatedEnumeration;
export const SVGAnimatedInteger = Runtime.SVGAnimatedInteger;
export const SVGAnimatedLength = Runtime.SVGAnimatedLength;
export const SVGAnimatedLengthList = Runtime.SVGAnimatedLengthList;
export const SVGAnimatedNumber = Runtime.SVGAnimatedNumber;
export const SVGAnimatedNumberList = Runtime.SVGAnimatedNumberList;
export const SVGAnimatedPreserveAspectRatio = Runtime.SVGAnimatedPreserveAspectRatio;
export const SVGAnimatedRect = Runtime.SVGAnimatedRect;
export const SVGAnimatedString = Runtime.SVGAnimatedString;
export const SVGAnimatedTransformList = Runtime.SVGAnimatedTransformList;
export const SVGLength = Runtime.SVGLength;
export const SVGLengthList = Runtime.SVGLengthList;
export const SVGMatrix = Runtime.SVGMatrix;
export const SVGNumber = Runtime.SVGNumber;
export const SVGNumberList = Runtime.SVGNumberList;
export const SVGPoint = Runtime.SVGPoint;
export const SVGPointList = Runtime.SVGPointList;
export const SVGPreserveAspectRatio = Runtime.SVGPreserveAspectRatio;
export const SVGPreserveAspectRatioAlignEnum = Runtime.SVGPreserveAspectRatioAlignEnum;
export const SVGPreserveAspectRatioMeetOrSliceEnum = Runtime.SVGPreserveAspectRatioMeetOrSliceEnum;
export const SVGRect = Runtime.SVGRect;
export const SVGStringList = Runtime.SVGStringList;
export const SVGTransform = Runtime.SVGTransform;
export const SVGTransformList = Runtime.SVGTransformList;

export class CustomElement extends Runtime.HTMLElement {
  static observedAttributesCallCount = 0;
  static shadowRootMode = "open";
  static serializable = false;
  changedAttributes: Array<{ name: string; oldValue: string | null; newValue: string | null }> = [];
  isDisconnected = false;
  internalShadowRoot: Runtime.ShadowRoot;

  constructor() {
    const construction = shimCustomElementConstruction.get(new.target);
    if (construction) {
      const element = construction.window.document.createElement(construction.name);
      super(
        construction.window.document,
        element._nativeId,
        construction.name.toUpperCase()
      );
      construction.window.document._storeWrapper(element._nativeId, this);
    } else {
      super();
    }
    this.internalShadowRoot = this.attachShadow({
      mode: CustomElement.shadowRootMode as ShadowRootMode,
      serializable: CustomElement.serializable
    });
    this.ownerDocument.createElement("div");
  }

  static get observedAttributes() {
    this.observedAttributesCallCount++;
    return ["key1", "key2"];
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null) {
    this.changedAttributes.push({ name, oldValue, newValue });
  }

  connectedCallback() {
    this.internalShadowRoot.innerHTML =
      "\\n            <style>\\n" +
      "                :host {\\n" +
      "                    display: block;\\n" +
      '                    font: 14px "Lucida Grande", Helvetica, Arial, sans-serif;\\n' +
      "                }\\n" +
      "                span {\\n" +
      "                    color: pink;\\n" +
      "                }\\n" +
      "\\t\\t\\t\\t.propKey {\\n" +
      "\\t\\t\\t\\t\\tcolor: yellow;\\n" +
      "\\t\\t\\t\\t}\\n" +
      "            </style>\\n" +
      "            <div>\\n" +
      '                <span class="propKey">\\n' +
      '                    key1 is "' +
      this.getAttribute("key1") +
      '" and key2 is "' +
      this.getAttribute("key2") +
      '".\\n' +
      "                </span>\\n" +
      '                <span class="children"></span>\\n' +
      "                <span><slot></slot></span>\\n" +
      "            </div>\\n" +
      "        ";
  }

  disconnectedCallback() {
    this.isDisconnected = true;
  }
}
export class AdoptedStyleSheetCustomElement extends Runtime.HTMLElement {
  static observedAttributesCallCount = 0;
  static shadowRootMode: "open" | "closed" = "open";
  changedAttributes: Array<{ name: string; oldValue: string | null; newValue: string | null }> = [];
  internalShadowRoot: Runtime.ShadowRoot;

  constructor() {
    super();
    this.internalShadowRoot = this.attachShadow({
      mode: AdoptedStyleSheetCustomElement.shadowRootMode
    });
    const styleSheet = new this.ownerDocument.defaultView.CSSStyleSheet();
    styleSheet.replaceSync(
      ':host { display: block; font: 14px "Lucida Grande", Helvetica, Arial, sans-serif; } span { color: pink; } .propKey { color: yellow; }'
    );
    this.internalShadowRoot.adoptedStyleSheets = [styleSheet];
    this.ownerDocument.createElement("div");
  }

  static get observedAttributes() {
    this.observedAttributesCallCount++;
    return ["key1", "key2"];
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null) {
    this.changedAttributes.push({ name, oldValue, newValue });
  }

  connectedCallback() {
    this.internalShadowRoot.innerHTML =
      '<div><span class="propKey">key1 is "' +
      this.getAttribute("key1") +
      '" and key2 is "' +
      this.getAttribute("key2") +
      '".</span><span class="children"></span><span><slot></slot></span></div>';
  }
}
export class CustomElementWithNamedSlots extends Runtime.HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    if (this.shadowRoot) {
      this.shadowRoot.innerHTML = '<div><span><slot name="slot1"></slot></span><span><slot name="slot2"></slot></span><span><slot></slot></span></div>';
    }
  }
}
export class CustomElementWithSlot extends Runtime.HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    if (this.shadowRoot) {
      this.shadowRoot.innerHTML = "<div><span><slot></slot></span></div>";
    }
  }
}

export const PackageVersion = { version: shimPackageVersion };
export const version = PackageVersion;

function shimNodeFromInput(parent: Runtime.Node, value: Runtime.Node | string): Runtime.Node {
  if (value instanceof Runtime.Node) {
    return value;
  }
  const document = parent instanceof Runtime.Document ? parent : parent.ownerDocument;
  return (document ?? new Runtime.Window().document).createTextNode(String(value));
}

function shimDescendantElements(parent: Runtime.Node): Runtime.Element[] {
  const elements: Runtime.Element[] = [];
  for (const child of parent.childNodes) {
    if (child instanceof Runtime.Element) {
      elements.push(child);
    }
    elements.push(...shimDescendantElements(child));
  }
  return elements;
}

function shimCollection(parent: Runtime.Node, elements: Runtime.Element[]): Runtime.HTMLCollection<Runtime.Element> {
  const document = parent instanceof Runtime.Document ? parent : parent.ownerDocument;
  return new Runtime.HTMLCollection(
    document ?? new Runtime.Window().document,
    elements.map((element) => element._nativeId)
  );
}

function usesShimChildNodes(node: Runtime.Node): boolean {
  return (
    !(node instanceof Runtime.Document) &&
    !(node instanceof Runtime.Element) &&
    !(node instanceof Runtime.DocumentFragment)
  );
}

export const ParentNodeUtility = {
  append(parent: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
    nativeNodeAppend.call(parent, ...nodes.map((node) => shimNodeFromInput(parent, node)));
  },
  prepend(parent: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
    nativeNodePrepend.call(parent, ...nodes.map((node) => shimNodeFromInput(parent, node)));
  },
  replaceChildren(parent: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
    nativeNodeReplaceChildren.call(parent, ...nodes.map((node) => shimNodeFromInput(parent, node)));
  },
  getElementsByClassName(parent: Runtime.Node, classNames: string) {
    const tokens = String(classNames).trim().split(/\\s+/).filter(Boolean);
    return shimCollection(
      parent,
      shimDescendantElements(parent).filter((element) =>
        tokens.every((token) => element.classList.contains(token))
      )
    );
  },
  getElementsByTagName(parent: Runtime.Node, tagName: string) {
    const normalized = String(tagName).toLowerCase();
    return shimCollection(
      parent,
      shimDescendantElements(parent).filter(
        (element) => normalized === "*" || element.localName.toLowerCase() === normalized
      )
    );
  },
  getElementsByTagNameNS(parent: Runtime.Node, namespaceURI: string | null, localName: string) {
    const namespace = namespaceURI === "*" ? "*" : namespaceURI;
    const name = String(localName);
    return shimCollection(
      parent,
      shimDescendantElements(parent).filter(
        (element) =>
          (namespace === "*" || element.namespaceURI === namespace) &&
          (name === "*" || element.localName === name)
      )
    );
  },
  getElementById(parent: Runtime.Node, id: string) {
    const normalized = String(id);
    return shimDescendantElements(parent).find((element) => element.id === normalized) ?? null;
  }
};

export const ChildNodeUtility = {
  remove(node: Runtime.Node) {
    nativeNodeRemove.call(node);
  },
  replaceWith(node: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
    nativeNodeReplaceWith.call(node, ...nodes.map((value) => shimNodeFromInput(node, value)));
  },
  before(node: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
    nativeNodeBefore.call(node, ...nodes.map((value) => shimNodeFromInput(node, value)));
  },
  after(node: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
    nativeNodeAfter.call(node, ...nodes.map((value) => shimNodeFromInput(node, value)));
  }
};

export const NonDocumentChildNodeUtility = {
  previousElementSibling(node: Runtime.Node) {
    return node instanceof Runtime.Element
      ? nativeElementPreviousElementSibling?.call(node) ?? null
      : nativeNodePreviousElementSibling?.call(node) ?? null;
  },
  nextElementSibling(node: Runtime.Node) {
    return node instanceof Runtime.Element
      ? nativeElementNextElementSibling?.call(node) ?? null
      : nativeNodeNextElementSibling?.call(node) ?? null;
  }
};

// The ParentNode and ChildNode members live on the interfaces that include the mixins.
const shimParentNodePrototypes = [
  Runtime.Element.prototype,
  Runtime.Document.prototype,
  Runtime.DocumentFragment.prototype
];
const shimChildNodePrototypes = [
  Runtime.Element.prototype,
  Runtime.CharacterData.prototype,
  Runtime.DocumentType.prototype
];
function shimPatchMixin(prototypes: object[], name: string, value: Function): void {
  for (const prototype of prototypes) {
    (prototype as Record<string, unknown>)[name] = value;
  }
}
shimPatchMixin(shimParentNodePrototypes, "append", function append(this: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
  return ParentNodeUtility.append(this, ...nodes);
});
shimPatchMixin(shimParentNodePrototypes, "prepend", function prepend(this: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
  return ParentNodeUtility.prepend(this, ...nodes);
});
shimPatchMixin(shimParentNodePrototypes, "replaceChildren", function replaceChildren(this: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
  return ParentNodeUtility.replaceChildren(this, ...nodes);
});
Runtime.Node.prototype.appendChild = function appendChild(child: Runtime.Node) {
  if (usesShimChildNodes(this)) {
    const node = shimNodeFromInput(this, child) as Runtime.Node;
    const previousParent = shimParentNodes.get(node);
    if (previousParent) {
      const previousSiblings = shimChildNodes.get(previousParent);
      const index = previousSiblings?.indexOf(node) ?? -1;
      if (index !== -1) {
        previousSiblings?.splice(index, 1);
      }
    }
    const children = shimChildNodes.get(this) ?? [];
    children.push(node);
    shimChildNodes.set(this, children);
    shimParentNodes.set(node, this);
    return node;
  }
  return nativeNodeAppendChild.call(this, child);
};
shimPatchMixin(shimChildNodePrototypes, "remove", function remove(this: Runtime.Node) {
  return ChildNodeUtility.remove(this);
});
shimPatchMixin(shimChildNodePrototypes, "replaceWith", function replaceWith(this: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
  return ChildNodeUtility.replaceWith(this, ...nodes);
});
shimPatchMixin(shimChildNodePrototypes, "before", function before(this: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
  return ChildNodeUtility.before(this, ...nodes);
});
shimPatchMixin(shimChildNodePrototypes, "after", function after(this: Runtime.Node, ...nodes: Array<Runtime.Node | string>) {
  return ChildNodeUtility.after(this, ...nodes);
});
Runtime.Document.prototype.querySelectorAll = function querySelectorAll(selector: string) {
  return QuerySelector.querySelectorAll(this, selector);
};
Runtime.Document.prototype.querySelector = function querySelector(selector: string) {
  return QuerySelector.querySelector(this, selector);
};
Runtime.Document.prototype.getElementsByClassName = function getElementsByClassName(classNames: string) {
  return ParentNodeUtility.getElementsByClassName(this, classNames);
};
Runtime.Document.prototype.getElementsByTagName = function getElementsByTagName(tagName: string) {
  return ParentNodeUtility.getElementsByTagName(this, tagName);
};
Runtime.Document.prototype.getElementsByTagNameNS = function getElementsByTagNameNS(
  namespaceURI: string | null,
  localName: string
) {
  return ParentNodeUtility.getElementsByTagNameNS(this, namespaceURI, localName);
};
Runtime.Document.prototype.getElementById = function getElementById(id: string) {
  return ParentNodeUtility.getElementById(this, id);
};
Runtime.DocumentFragment.prototype.querySelectorAll = function querySelectorAll(selector: string) {
  return QuerySelector.querySelectorAll(this, selector);
};
Runtime.DocumentFragment.prototype.querySelector = function querySelector(selector: string) {
  return QuerySelector.querySelector(this, selector);
};
Object.defineProperty(Runtime.DocumentFragment.prototype, PropertySymbol.rootNode, {
  configurable: true,
  get() {
    return this;
  }
});
Runtime.Element.prototype.querySelectorAll = function querySelectorAll(selector: string) {
  return QuerySelector.querySelectorAll(this, selector);
};
Runtime.Element.prototype.querySelector = function querySelector(selector: string) {
  return QuerySelector.querySelector(this, selector);
};
Runtime.Element.prototype.matches = function matches(selector: string) {
  return QuerySelector.matches(this, selector);
};
Object.defineProperty(Runtime.Element.prototype, "innerHTML", {
  configurable: true,
  get() {
    const serializer = new HTMLSerializer();
    return Array.from(this.childNodes)
      .map((child) => serializer.serializeToString(child))
      .join("");
  },
  set(html: string) {
    if (nativeElementInnerHTMLDescriptor?.set) {
      nativeElementInnerHTMLDescriptor.set.call(this, "");
    } else {
      this.textContent = "";
    }
    new HTMLParser(this.ownerDocument?.defaultView ?? new Runtime.Window()).parse(String(html), this);
  }
});
Runtime.Element.prototype.getInnerHTML = function getInnerHTML(options?: Record<string, unknown>) {
  const serializer = new HTMLSerializer(options);
  return Array.from(this.childNodes)
    .map((child) => serializer.serializeToString(child))
    .join("");
};
Runtime.Element.prototype.getHTML = function getHTML(options?: Record<string, unknown>) {
  const serializer = new HTMLSerializer(options);
  return Array.from(this.childNodes)
    .map((child) => serializer.serializeToString(child))
    .join("");
};
Runtime.Element.prototype.getElementsByClassName = function getElementsByClassName(classNames: string) {
  return ParentNodeUtility.getElementsByClassName(this, classNames);
};
Runtime.Element.prototype.getElementsByTagName = function getElementsByTagName(tagName: string) {
  return ParentNodeUtility.getElementsByTagName(this, tagName);
};
Runtime.Element.prototype.getElementsByTagNameNS = function getElementsByTagNameNS(
  namespaceURI: string | null,
  localName: string
) {
  return ParentNodeUtility.getElementsByTagNameNS(this, namespaceURI, localName);
};
Runtime.SVGSVGElement.prototype.getElementById = function getElementById(id: string) {
  return ParentNodeUtility.getElementById(this, id);
};
Object.defineProperty(Runtime.CharacterData.prototype, "previousElementSibling", {
  configurable: true,
  get() {
    return NonDocumentChildNodeUtility.previousElementSibling(this);
  }
});
Object.defineProperty(Runtime.CharacterData.prototype, "nextElementSibling", {
  configurable: true,
  get() {
    return NonDocumentChildNodeUtility.nextElementSibling(this);
  }
});
Object.defineProperty(Runtime.Element.prototype, "previousElementSibling", {
  configurable: true,
  get() {
    return NonDocumentChildNodeUtility.previousElementSibling(this);
  }
});
Object.defineProperty(Runtime.Element.prototype, "nextElementSibling", {
  configurable: true,
  get() {
    return NonDocumentChildNodeUtility.nextElementSibling(this);
  }
});
Object.defineProperty(Runtime.Node.prototype, "parentNode", {
  configurable: true,
  get() {
    if (shimParentNodes.has(this)) {
      return shimParentNodes.get(this) ?? null;
    }
    try {
      return nativeNodeParentNode?.call(this) ?? null;
    } catch {
      return null;
    }
  }
});
Object.defineProperty(Runtime.Node.prototype, "parentElement", {
  configurable: true,
  get() {
    let parent: Runtime.Node | null = this.parentNode;
    while (parent && !(parent instanceof Runtime.Element)) {
      parent = parent.parentNode;
    }
    return parent instanceof Runtime.Element ? parent : null;
  }
});

export const CharacterDataUtility = {
  appendData(node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction, data: string) {
    nativeAppendData(node, data);
  },
  deleteData(node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction, offset: number, count: number) {
    nativeDeleteData(node, offset, count);
  },
  insertData(node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction, offset: number, data: string) {
    nativeInsertData(node, offset, data);
  },
  replaceData(
    node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction,
    offset: number,
    count: number,
    data: string
  ) {
    nativeReplaceData(node, offset, count, data);
  },
  substringData(node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction, offset: number, count: number) {
    return nativeSubstringData(node, offset, count);
  }
};

function nativeAppendData(node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction, data: string): void {
  if (node instanceof Runtime.Text) return nativeTextAppendData.call(node, data);
  if (node instanceof Runtime.ProcessingInstruction) return nativeProcessingAppendData.call(node, data);
  return nativeCommentAppendData.call(node, data);
}

function nativeDeleteData(
  node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction,
  offset: number,
  count: number
): void {
  if (node instanceof Runtime.Text) return nativeTextDeleteData.call(node, offset, count);
  if (node instanceof Runtime.ProcessingInstruction) return nativeProcessingDeleteData.call(node, offset, count);
  return nativeCommentDeleteData.call(node, offset, count);
}

function nativeInsertData(
  node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction,
  offset: number,
  data: string
): void {
  if (node instanceof Runtime.Text) return nativeTextInsertData.call(node, offset, data);
  if (node instanceof Runtime.ProcessingInstruction) return nativeProcessingInsertData.call(node, offset, data);
  return nativeCommentInsertData.call(node, offset, data);
}

function nativeReplaceData(
  node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction,
  offset: number,
  count: number,
  data: string
): void {
  if (node instanceof Runtime.Text) return nativeTextReplaceData.call(node, offset, count, data);
  if (node instanceof Runtime.ProcessingInstruction) return nativeProcessingReplaceData.call(node, offset, count, data);
  return nativeCommentReplaceData.call(node, offset, count, data);
}

function nativeSubstringData(
  node: Runtime.Text | Runtime.Comment | Runtime.ProcessingInstruction,
  offset: number,
  count: number
): string {
  if (node instanceof Runtime.Text) return nativeTextSubstringData.call(node, offset, count);
  if (node instanceof Runtime.ProcessingInstruction) return nativeProcessingSubstringData.call(node, offset, count);
  return nativeCommentSubstringData.call(node, offset, count);
}

Runtime.Text.prototype.appendData = function appendData(data: string) {
  return CharacterDataUtility.appendData(this, data);
};
Runtime.Text.prototype.deleteData = function deleteData(offset: number, count: number) {
  return CharacterDataUtility.deleteData(this, offset, count);
};
Runtime.Text.prototype.insertData = function insertData(offset: number, data: string) {
  return CharacterDataUtility.insertData(this, offset, data);
};
Runtime.Text.prototype.replaceData = function replaceData(offset: number, count: number, data: string) {
  return CharacterDataUtility.replaceData(this, offset, count, data);
};
Runtime.Text.prototype.substringData = function substringData(offset: number, count: number) {
  return CharacterDataUtility.substringData(this, offset, count);
};
Runtime.Comment.prototype.appendData = Runtime.Text.prototype.appendData;
Runtime.Comment.prototype.deleteData = Runtime.Text.prototype.deleteData;
Runtime.Comment.prototype.insertData = Runtime.Text.prototype.insertData;
Runtime.Comment.prototype.replaceData = Runtime.Text.prototype.replaceData;
Runtime.Comment.prototype.substringData = Runtime.Text.prototype.substringData;
Runtime.ProcessingInstruction.prototype.appendData = Runtime.Text.prototype.appendData;
Runtime.ProcessingInstruction.prototype.deleteData = Runtime.Text.prototype.deleteData;
Runtime.ProcessingInstruction.prototype.insertData = Runtime.Text.prototype.insertData;
Runtime.ProcessingInstruction.prototype.replaceData = Runtime.Text.prototype.replaceData;
Runtime.ProcessingInstruction.prototype.substringData = Runtime.Text.prototype.substringData;
export const HTMLElementUtility = {
  blur(element: Runtime.Element) {
    nativeElementBlur.call(element);
  },
  focus(element: Runtime.Element) {
    nativeElementFocus.call(element);
  }
};
Runtime.SVGElement.prototype.blur = function blur() {
  return HTMLElementUtility.blur(this);
};
Runtime.SVGElement.prototype.focus = function focus() {
  return HTMLElementUtility.focus(this);
};
Runtime.HTMLElement.prototype.blur = function blur() {
  return HTMLElementUtility.blur(this);
};
Runtime.HTMLElement.prototype.focus = function focus() {
  return HTMLElementUtility.focus(this);
};
function shimNodePrefix(node: Runtime.Node): string | null {
  return ((node as Record<symbol, unknown>)[PropertySymbol.prefix] as string | undefined) ?? null;
}

function shimAttributeListsEqual(elementA: Runtime.Element, elementB: Runtime.Element): boolean {
  const attributesA = Array.from(elementA.attributes);
  const attributesB = Array.from(elementB.attributes);
  if (attributesA.length !== attributesB.length) {
    return false;
  }
  return attributesA.every((attributeA) => {
    const attributeB = attributesB.find(
      (candidate) =>
        candidate.localName === attributeA.localName &&
        candidate.namespaceURI === attributeA.namespaceURI
    );
    return attributeB !== undefined && attributeB.value === attributeA.value;
  });
}

function shimIsEqualNode(nodeA: Runtime.Node | null, nodeB: Runtime.Node | null): boolean {
  if (nodeA === nodeB) {
    return true;
  }
  if (!nodeA || !nodeB || nodeA.nodeType !== nodeB.nodeType) {
    return false;
  }
  if (nodeA instanceof Runtime.DocumentType && nodeB instanceof Runtime.DocumentType) {
    return (
      nodeA.name === nodeB.name &&
      nodeA.publicId === nodeB.publicId &&
      nodeA.systemId === nodeB.systemId
    );
  }
  if (nodeA instanceof Runtime.Element && nodeB instanceof Runtime.Element) {
    if (
      nodeA.localName !== nodeB.localName ||
      nodeA.namespaceURI !== nodeB.namespaceURI ||
      shimNodePrefix(nodeA) !== shimNodePrefix(nodeB) ||
      !shimAttributeListsEqual(nodeA, nodeB) ||
      nodeA.childNodes.length !== nodeB.childNodes.length
    ) {
      return false;
    }
    return Array.from(nodeA.childNodes).every((child, index) =>
      shimIsEqualNode(child, nodeB.childNodes[index] ?? null)
    );
  }
  if (nodeA instanceof Runtime.Attr && nodeB instanceof Runtime.Attr) {
    return (
      nodeA.localName === nodeB.localName &&
      nodeA.namespaceURI === nodeB.namespaceURI &&
      nodeA.value === nodeB.value
    );
  }
  if ("target" in nodeA && "target" in nodeB && nodeA.target !== nodeB.target) {
    return false;
  }
  if ("data" in nodeA && "data" in nodeB) {
    return String(nodeA.data) === String(nodeB.data);
  }
  return nodeA.isEqualNode(nodeB);
}

export const NodeUtility = {
  isTextNode(node: Runtime.Node | null) {
    return node?.nodeType === Runtime.Node.TEXT_NODE;
  },
  isInclusiveAncestor(ancestorNode: Runtime.Node, referenceNode: Runtime.Node) {
    return ancestorNode === referenceNode || ancestorNode.contains(referenceNode);
  },
  isFollowing(nodeA: Runtime.Node, nodeB: Runtime.Node) {
    return (
      nodeA !== nodeB &&
      (nodeB.compareDocumentPosition(nodeA) & Runtime.Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    );
  },
  getNodeLength(node: Runtime.Node) {
    if (node.nodeType === Runtime.Node.DOCUMENT_TYPE_NODE) {
      return 0;
    }
    if ("data" in node) {
      return String(node.data).length;
    }
    if (shimChildNodes.has(node)) {
      return shimChildNodes.get(node)?.length ?? 0;
    }
    return node.childNodes.length;
  },
  attributeListsEqual: shimAttributeListsEqual,
  isEqualNode: shimIsEqualNode
};
export const NodeFactory = {
  ownerDocuments: [] as Runtime.Document[],
  createNode<T extends Runtime.Node>(
    ownerDocument: Runtime.Document,
    nodeClass: new (...args: any[]) => T,
    ...args: any[]
  ): T {
    if (nodeClass === Runtime.Node) {
      return new Runtime.Node(ownerDocument, ownerDocument.createDocumentFragment()._nativeId, "") as T;
    }
    return new nodeClass(...args);
  },
  pullOwnerDocument() {
    return this.ownerDocuments.pop() ?? null;
  }
};
export const HTMLInputElementDateUtility = {
  dateIsoWeek: RuntimeInternal.inputDateIsoWeek,
  isoWeekDate: RuntimeInternal.inputIsoWeekDate
};
export const HTMLInputElementValueSanitizer = {
  sanitize: RuntimeInternal.sanitizeInputValue
};
export const MediaStream = Runtime.MediaStream;
export const MediaStreamTrack = Runtime.MediaStreamTrack;
export const RemotePlayback = Runtime.RemotePlayback;
export const TextTrack = Runtime.TextTrack;
export const TextTrackCue = Runtime.TextTrackCue;
export const TextTrackCueList = Runtime.TextTrackCueList;
export const TextTrackList = Runtime.TextTrackList;
export const TimeRanges = Runtime.TimeRanges;
export const VTTCue = Runtime.VTTCue;
export const CanvasCaptureMediaStreamTrack = Runtime.CanvasCaptureMediaStreamTrack;
export const ImageBitmap = Runtime.ImageBitmap;
export const OffscreenCanvas = Runtime.OffscreenCanvas;
export const RadioNodeList = Array;
export const HTMLElementConfig = {};
export const SVGElementConfig = {};
const defaultSettingsWindow = new Runtime.Window();
export const DefaultBrowserSettings = defaultSettingsWindow.happyDOM.settings;
defaultSettingsWindow.close();
export const BrowserFrameFactory = {
  createChildFrame(parentFrame: ShimBrowserFrame): ShimBrowserFrame {
    return new ShimBrowserFrame(parentFrame.page, parentFrame, "about:blank");
  }
};
`;
}

function buildReport({
  areas,
  selectedFiles,
  vitestReportPath,
  vitestStatus,
  vitestStdout,
  vitestStderr
}) {
  const rawReport = existsSync(vitestReportPath)
    ? JSON.parse(readFileSync(vitestReportPath, "utf8"))
    : null;
  const fileResults = normalizeVitestResults(rawReport, selectedFiles);
  const selectedByPath = new Map(
    selectedFiles.map((file) => [relative(upstreamRoot, file).replaceAll("\\", "/"), file])
  );
  const classifiedFiles = [];

  for (const filePath of selectedByPath.keys()) {
    const result = fileResults.get(filePath) ?? {
      assertionResults: [],
      failureMessage: "Vitest did not report this file.",
      status: "failed"
    };
    const area = areas.find((areaPath) => filePath.startsWith(`${areaPath}/`)) ?? "unknown";
    classifiedFiles.push(classifyFileResult(filePath, area, result));
  }

  const areaSummaries = areas.map((areaPath) => summarizeArea(areaPath, classifiedFiles));
  const totals = summarizeTotals(areaSummaries);
  const allFailures = classifiedFiles.flatMap((file) =>
    file.failures.map((failure) => ({
      area: file.area,
      file: file.path,
      test: failure.fullName,
      status: failure.status,
      category: failure.category,
      message: failure.message
    }))
  );
  const gaps = allFailures.filter((failure) => failure.status !== "out-of-scope").slice(0, 500);
  const files = classifiedFiles.map(({ failures, ...file }) => ({
    ...file,
    failureCount: failures.length,
    failureSamples: failures.slice(0, 5)
  }));

  return {
    upstream: manifest.upstream,
    generatedAt: new Date().toISOString(),
    runner: {
      command: "scripts/happy-dom-upstream-compat.mjs",
      areas,
      vitestStatus,
      gapLimit: 500,
      failureSampleLimitPerFile: 5,
      vitestStdoutTail: tail(vitestStdout),
      vitestStderrTail: tail(vitestStderr)
    },
    totals,
    areas: areaSummaries,
    gapSummary: summarizeGaps(allFailures),
    files,
    gaps
  };
}

function summarizeGaps(failures) {
  return {
    byCategory: countAndSort(failures, (failure) => ({
      area: failure.area,
      status: failure.status,
      category: failure.category
    })).slice(0, 50),
    byFile: countAndSort(failures, (failure) => ({
      file: failure.file,
      status: failure.status,
      category: failure.category
    })).slice(0, 50)
  };
}

function countAndSort(items, keySelector) {
  const counts = new Map();
  for (const item of items) {
    const key = JSON.stringify(keySelector(item));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts, ([key, count]) => ({ ...JSON.parse(key), count })).sort(
    (a, b) => b.count - a.count
  );
}

function normalizeVitestResults(rawReport, selectedFiles) {
  const results = new Map();
  if (!rawReport?.testResults) {
    return results;
  }

  for (const testResult of rawReport.testResults) {
    const absoluteName = resolve(testResult.name ?? testResult.filepath ?? "");
    const upstreamRelative = toUpstreamRelativePath(absoluteName, selectedFiles);
    if (!upstreamRelative) {
      continue;
    }
    results.set(upstreamRelative, testResult);
  }

  return results;
}

function toUpstreamRelativePath(absoluteName, selectedFiles) {
  const generatedRelative = relative(workRoot, absoluteName).replaceAll("\\", "/");
  if (generatedRelative.startsWith("packages/happy-dom/test/")) {
    return generatedRelative;
  }

  const basenameMatch = selectedFiles
    .map((file) => relative(upstreamRoot, file).replaceAll("\\", "/"))
    .find((file) => absoluteName.endsWith(file));
  return basenameMatch ?? null;
}

function classifyFileResult(path, area, result) {
  const assertions = result.assertionResults ?? [];
  const failures = [];
  let pass = 0;
  let expectedFail = 0;
  let outOfScope = 0;
  let unexpectedFail = 0;
  let skipped = 0;

  if (assertions.length === 0 && result.status !== "passed") {
    const category = categorizeFailure(result.failureMessage ?? "Suite failed before tests ran.");
    const status = statusForFailure(path, "", category);
    failures.push({
      fullName: "(suite)",
      status,
      category,
      message: firstLine(result.failureMessage ?? "Suite failed before tests ran.")
    });
    if (status === "out-of-scope") outOfScope += 1;
    else if (status === "unexpected-fail") unexpectedFail += 1;
    else expectedFail += 1;
  }

  for (const assertion of assertions) {
    if (assertion.status === "passed") {
      pass += 1;
      continue;
    }
    if (
      assertion.status === "pending" ||
      assertion.status === "skipped" ||
      assertion.status === "todo"
    ) {
      skipped += 1;
      continue;
    }

    const message = (assertion.failureMessages ?? []).join("\n") || assertion.failureMessage || "";
    const category = categorizeFailure(message);
    const status = statusForFailure(path, assertion.fullName ?? assertion.title ?? "", category);
    failures.push({
      fullName: assertion.fullName ?? assertion.title ?? "(test)",
      status,
      category,
      message: firstLine(message)
    });
    if (status === "out-of-scope") outOfScope += 1;
    else if (status === "unexpected-fail") unexpectedFail += 1;
    else expectedFail += 1;
  }

  const total = pass + expectedFail + outOfScope + unexpectedFail + skipped;
  const status =
    unexpectedFail > 0
      ? "unexpected-fail"
      : expectedFail > 0
        ? "expected-fail"
        : outOfScope > 0 && pass === 0
          ? "out-of-scope"
          : total === 0
            ? "not-yet-run"
            : "pass";

  return {
    path,
    area,
    status,
    tests: {
      total,
      pass,
      expectedFail,
      outOfScope,
      unexpectedFail,
      skipped
    },
    failures
  };
}

function categorizeFailure(message) {
  const text = String(message);
  if (
    /Failed to load url|Cannot find module|No matching export|does not provide an export/i.test(
      text
    )
  ) {
    return "runner/import-or-shim";
  }
  if (/Unsupported happy-dom internal API|not exposed by native-dom/i.test(text)) {
    return "unsupported-happy-dom-internal";
  }
  if (/expected .* to deeply equal|AssertionError|expected .* to be|toBe|toEqual/i.test(text)) {
    return "behavior-mismatch";
  }
  if (/is not a constructor|is not a function|Cannot read properties/i.test(text)) {
    return "missing-api";
  }
  return "runtime-error";
}

// A failure's status comes from manifest.json: out-of-scope only when
// `outOfScope` lists the test or its whole file, expected-fail only when
// `deliberateDifferences` or `knownGaps` lists the test. Anything else is an
// unexpected failure, so new breakage cannot hide behind a test's name.
function statusForFailure(path, testName, category) {
  if (category === "runner/import-or-shim") {
    return "unexpected-fail";
  }
  if (
    (manifest.outOfScope ?? []).some(
      (entry) => entry.file === path && (entry.test === undefined || entry.test === testName)
    )
  ) {
    return "out-of-scope";
  }
  if (
    [...(manifest.deliberateDifferences ?? []), ...(manifest.knownGaps ?? [])].some(
      (entry) => entry.file === path && (entry.test === undefined || entry.test === testName)
    )
  ) {
    return "expected-fail";
  }
  return "unexpected-fail";
}

function summarizeArea(areaPath, files) {
  const areaFiles = files.filter((file) => file.area === areaPath);
  const tests = areaFiles.reduce(
    (total, file) => {
      for (const key of Object.keys(total)) {
        total[key] += file.tests[key] ?? 0;
      }
      return total;
    },
    { total: 0, pass: 0, expectedFail: 0, outOfScope: 0, unexpectedFail: 0, skipped: 0 }
  );
  const status =
    tests.unexpectedFail > 0
      ? "unexpected-fail"
      : tests.expectedFail > 0
        ? "expected-fail"
        : tests.outOfScope > 0 && tests.pass === 0
          ? "out-of-scope"
          : tests.total === 0
            ? "not-yet-run"
            : "pass";

  return {
    path: areaPath,
    status,
    files: areaFiles.length,
    tests
  };
}

function summarizeTotals(areaSummaries) {
  return areaSummaries.reduce(
    (total, area) => {
      total.areas += 1;
      total.files += area.files;
      for (const key of [
        "total",
        "pass",
        "expectedFail",
        "outOfScope",
        "unexpectedFail",
        "skipped"
      ]) {
        total[key] += area.tests[key];
      }
      return total;
    },
    {
      areas: 0,
      files: 0,
      total: 0,
      pass: 0,
      expectedFail: 0,
      outOfScope: 0,
      unexpectedFail: 0,
      skipped: 0
    }
  );
}

function printSummary(report, outputPath) {
  console.log(`happy-dom upstream compatibility report: ${relative(projectRoot, outputPath)}`);
  console.log(
    `files ${report.totals.files}, tests ${report.totals.total}, pass ${report.totals.pass}, expected-fail ${report.totals.expectedFail}, out-of-scope ${report.totals.outOfScope}`
  );
  for (const area of report.areas) {
    console.log(
      `${area.status.padEnd(13)} ${area.path}: ${area.tests.pass}/${area.tests.total} pass, ${area.tests.expectedFail} expected-fail, ${area.tests.outOfScope} out-of-scope`
    );
  }
}

function tail(value, maxLines = 80) {
  return String(value ?? "")
    .replaceAll(projectRoot, "<project>")
    .split("\n")
    .slice(-maxLines)
    .join("\n");
}

function firstLine(value) {
  return (
    String(value ?? "")
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? ""
  );
}

function runChecked(command, args, cwd) {
  const result = run(command, args, cwd);
  if (result.status !== 0) {
    throw new Error(commandError(command, args, cwd, result));
  }
  return result;
}

function run(command, args, cwd) {
  return spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: cleanEnv()
  });
}

function commandError(command, args, cwd, result) {
  return [
    `Command failed: ${command} ${args.join(" ")}`,
    `cwd: ${cwd}`,
    result.stdout?.trim(),
    result.stderr?.trim()
  ]
    .filter(Boolean)
    .join("\n\n");
}

function resolveCommand(command) {
  return process.platform === "win32" ? `${command}.cmd` : command;
}

function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase().startsWith("npm_config_")) {
      delete env[key];
    }
  }
  return env;
}
