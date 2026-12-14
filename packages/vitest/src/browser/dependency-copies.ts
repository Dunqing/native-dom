import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, extname, join } from "node:path";

// Outside browser mode, Vitest hands a dependency's ESM files to Node ("externalizes" them), and
// Node resolves their imports itself: without the project's resolve.alias and resolve.dedupe, the
// client optimizer's pre-bundles, or the client environment's resolve conditions. When a package
// such an import names resolves to another file in Vite (the module runner's resolver, which
// test files use), the test loads two copies of it: Preact's own source (aliased) next to
// node_modules/preact for preact-render-to-string, or Solid's browser build next to its server
// build for @solidjs/testing-library. In a browser, Vite serves every module, so there is one.
// This pattern, in test.server.deps.inline, inlines such dependencies: their imports then go
// through Vite as well. Packages whose dependencies resolve alike stay in Node.
// See docs/design/vitest-integration.md.

/** What Vite's client environment resolves differently from Node. */
export interface ResolveDifferences {
  root: string;
  /** Vite's cache directory: pre-bundled files, which Vitest leaves to Node. */
  cacheDir: string;
  alias: readonly { find: string | RegExp }[];
  dedupe: readonly string[];
  /** Packages the client optimizer pre-bundles (optimizeDeps.include). */
  prebundled: readonly string[];
  /** The client environment's export conditions, as Vite matches them. */
  viteConditions: readonly string[];
  mainFields: readonly string[];
  /** The conditions Node resolves with in Vitest's workers. */
  nodeConditions: readonly string[];
}

type PackageJson = {
  name?: string;
  main?: unknown;
  exports?: unknown;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  [field: string]: unknown;
};

// Vitest's own packages and Vite stay in Node: this package inlines what it needs of them.
const neverInlined = /\/node_modules\/(vitest|vite|@vitest\/[^/]+)\//;

// The plugin explicitly inlines its browser client.
export const browserClient = /\/@native-dom\/vitest\/dist\/browser\//;

function readPackage(dir: string): PackageJson | undefined {
  try {
    return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PackageJson;
  } catch {
    return undefined;
  }
}

// "pkg", "pkg/sub" or "parent > pkg/sub" (optimizeDeps.include) to the package name.
export function packageName(entry: string): string {
  const id = entry.split(">").pop()!.trim();
  const parts = id.split("/");
  return id.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

// The target Node's PACKAGE_RESOLVE picks from an exports value for these conditions:
// undefined when nothing matches, null when the subpath is excluded.
function exportTarget(value: unknown, conditions: ReadonlySet<string>): string | null | undefined {
  if (typeof value === "string" || value === null) return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const target = exportTarget(item, conditions);
      if (target !== undefined) return target;
    }
    return undefined;
  }
  if (typeof value !== "object") return undefined;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key !== "default" && !conditions.has(key)) continue;
    const target = exportTarget(item, conditions);
    if (target !== undefined) return target;
  }
  return undefined;
}

function subpathExports(exports: unknown): Record<string, unknown> {
  if (exports && typeof exports === "object" && !Array.isArray(exports)) {
    const keys = Object.keys(exports);
    if (keys.length && keys.every((key) => key.startsWith("."))) {
      return exports as Record<string, unknown>;
    }
  }
  return { ".": exports };
}

const normalize = (path: unknown) =>
  typeof path === "string" ? path.replace(/^\.\//, "") : undefined;

/**
 * A pattern for `test.server.deps.inline` that matches the files of a dependency in node_modules
 * when a package it depends on resolves to another file in Vite than in Node. Vitest calls
 * `test()` once per module id; results are cached per package.
 */
export class DependencyCopiesPattern extends RegExp {
  #differences: ResolveDifferences | undefined;
  #viteConditions = new Set<string>();
  #nodeConditions = new Set<string>();
  // Directory to its package root (the nearest package.json with a name), or null.
  #roots = new Map<string, string | null>();
  // Package root to whether it gets inlined (false while its dependencies are being checked).
  #inlined = new Map<string, boolean>();
  // `${from}\0${name}` to the dependency's real package directory, or null.
  #located = new Map<string, string | null>();
  // Package directory to whether its entries resolve alike in Vite and Node.
  #sameEntries = new Map<string, boolean>();
  // Directory to whether its .js files are ES modules (the nearest package.json's "type").
  #moduleScopes = new Map<string, boolean>();

  constructor() {
    // Matches nothing as a regular expression; `test()` decides.
    super("(?!)");
  }

  configure(differences: ResolveDifferences): void {
    this.#differences = differences;
    this.#viteConditions = new Set(differences.viteConditions);
    this.#nodeConditions = new Set(differences.nodeConditions);
    this.#inlined.clear();
    this.#sameEntries.clear();
  }

  override test(id: string): boolean {
    const differences = this.#differences;
    if (!differences || !id.includes("/node_modules/") || neverInlined.test(id)) return false;
    if (id.startsWith(differences.cacheDir)) return false;
    const file = id.replace(/[?#].*$/, "");
    if (browserClient.test(file)) return false;
    // Only ES modules: an inlined CommonJS module still loads its dependencies with Node's
    // require(), so inlining it would load it again for every file and leave the second copy
    // (@vue/test-utils' CommonJS build, which Vitest's conditions pick).
    if (!this.#isModule(file)) return false;
    const root = this.#packageRoot(dirname(file));
    if (!root) return false;
    return this.#reachesOtherCopy(root, differences);
  }

  // Whether the package at `root`, or a package it depends on directly or through others, imports
  // a package that resolves to another file in Vite: Node loads a dependency's own imports
  // itself, so a package left to Node brings its whole dependency tree with it.
  #reachesOtherCopy(root: string, differences: ResolveDifferences): boolean {
    let inlined = this.#inlined.get(root);
    if (inlined === undefined) {
      // A cycle back to this package adds nothing.
      this.#inlined.set(root, false);
      inlined = this.#importsOtherCopy(root, differences);
      this.#inlined.set(root, inlined);
    }
    return inlined;
  }

  #isModule(file: string): boolean {
    const extension = extname(file);
    if (extension === ".mjs") return true;
    return extension === ".js" && this.#moduleScope(dirname(file));
  }

  #moduleScope(dir: string): boolean {
    const cached = this.#moduleScopes.get(dir);
    if (cached !== undefined) return cached;
    let scope: boolean;
    if (existsSync(join(dir, "package.json"))) scope = readPackage(dir)?.type === "module";
    else {
      const parent = dirname(dir);
      scope = parent === dir ? false : this.#moduleScope(parent);
    }
    this.#moduleScopes.set(dir, scope);
    return scope;
  }

  #packageRoot(dir: string): string | null {
    const cached = this.#roots.get(dir);
    if (cached !== undefined) return cached;
    let root: string | null;
    if (existsSync(join(dir, "package.json")) && readPackage(dir)?.name) root = dir;
    else {
      const parent = dirname(dir);
      root = parent === dir || dir.endsWith("/node_modules") ? null : this.#packageRoot(parent);
    }
    this.#roots.set(dir, root);
    return root;
  }

  #importsOtherCopy(root: string, differences: ResolveDifferences): boolean {
    const manifest = readPackage(root);
    if (!manifest) return false;
    const names = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
      ...Object.keys(manifest.optionalDependencies ?? {})
    ]);
    names.delete(manifest.name!);
    for (const name of names) {
      if (this.#resolvesElsewhere(name, root, differences)) return true;
    }
    // Vitest's own packages stay in Node. Skip their dependency trees when loading the
    // environment, but follow @native-dom/runtime so aliased or deduped constructors agree.
    const environment =
      manifest.name === "@native-dom/vitest" || manifest.name === "vitest-environment-native-dom";
    for (const name of names) {
      if (environment && (name === "vitest" || name.startsWith("@vitest/"))) continue;
      const dir = this.#locate(name, root);
      if (dir && this.#reachesOtherCopy(dir, differences)) return true;
    }
    return false;
  }

  #resolvesElsewhere(name: string, from: string, differences: ResolveDifferences): boolean {
    // Vite's alias plugin matches a string `find` as the whole id or a path prefix. An alias of
    // one of the package's subpaths (`name/sub`) counts as aliasing the package.
    const aliased = differences.alias.some(({ find }) =>
      typeof find === "string"
        ? name === find || name.startsWith(`${find}/`) || find.startsWith(`${name}/`)
        : ((find.lastIndex = 0), find.test(name))
    );
    if (aliased || differences.prebundled.includes(name)) return true;
    const dir = this.#locate(name, from);
    if (!dir) return false;
    if (differences.dedupe.includes(name) && this.#locate(name, differences.root) !== dir) {
      return true;
    }
    let same = this.#sameEntries.get(dir);
    if (same === undefined) {
      same = this.#entriesMatch(dir, differences);
      this.#sameEntries.set(dir, same);
    }
    return !same;
  }

  // Whether Vite (client conditions and mainFields) and Node pick the same file for every
  // entry the package exports.
  #entriesMatch(dir: string, differences: ResolveDifferences): boolean {
    const manifest = readPackage(dir);
    if (!manifest) return true;
    if (manifest.exports !== undefined) {
      for (const value of Object.values(subpathExports(manifest.exports))) {
        const vite = exportTarget(value, this.#viteConditions);
        const node = exportTarget(value, this.#nodeConditions);
        if (normalize(vite) !== normalize(node)) return false;
      }
      return true;
    }
    const main = normalize(manifest.main) ?? "index.js";
    for (const field of differences.mainFields) {
      const value = manifest[field];
      if (typeof value === "string") return normalize(value) === main;
      if (field === "browser" && value && typeof value === "object") return false;
    }
    return true;
  }

  // The package directory Node finds for `name` from `from`: the nearest node_modules/<name>.
  #locate(name: string, from: string): string | null {
    const key = `${from}\0${name}`;
    const cached = this.#located.get(key);
    if (cached !== undefined) return cached;
    let found: string | null = null;
    for (let dir = from; ; dir = dirname(dir)) {
      const candidate = join(dir, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) {
        found = realpathSync(candidate);
        break;
      }
      if (dirname(dir) === dir) break;
    }
    this.#located.set(key, found);
    return found;
  }
}
