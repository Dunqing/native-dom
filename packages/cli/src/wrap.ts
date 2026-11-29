// The config `native-dom compare` runs the project's suite with. A generated
// file next to the project's own config imports both and calls wrapConfig();
// the variant comes from NATIVE_DOM_COMPARE_OPTIONS, so one file serves every run.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type Variant = "baseline" | "native";

export interface WrapOptions {
  variant: Variant;
  /** Where to write what the config sets up (WrapInfo). */
  infoFile?: string;
  /** Module path of the native-dom Vitest environment. */
  nativeEnvironment: string;
  /** Module path of @native-dom/vitest-browser, for browser projects. */
  nativeBrowser?: string;
  /** Setup files to run first in every project (the measurement passes). */
  setupFiles?: string[];
  /** Setup files the native run adds to the projects it swaps (`--setup`). */
  nativeSetupFiles?: string[];
  /** Vitest's on-disk module cache for this run, so runs don't share transforms. */
  fsModuleCachePath?: string;
}

export type Kind = "jsdom" | "happy-dom" | "browser" | "node" | "other";

export interface ScopeInfo {
  /** "root", or the inline project's name or index. */
  scope: string;
  kind: Kind;
  environment?: string;
  /** Whether the native run swaps this scope to native-dom. */
  swapped: boolean;
  /** Browser mode: the names of the project's custom `test.browser.commands`. */
  commands?: string[];
}

export interface WrapInfo {
  scopes: ScopeInfo[];
  /** Projects given as paths or globs, which the compare run can't rewrite. */
  unhandledProjects: string[];
}

type Config = Record<string, any>;
type ConfigExport = Config | Promise<Config> | ((env: any) => Config | Promise<Config>);

const DOM_ENVIRONMENTS: Record<string, Kind> = { jsdom: "jsdom", "happy-dom": "happy-dom" };

export function kindOf(test: Config | undefined, inherited?: string): Kind {
  if (test?.browser?.enabled) return "browser";
  const environment = test?.environment ?? inherited ?? "node";
  if (DOM_ENVIRONMENTS[environment]) return DOM_ENVIRONMENTS[environment];
  return environment === "node" || environment === "edge-runtime" ? "node" : "other";
}

/** Rewrites a resolved config for one variant and reports what it found. */
export async function transformConfig(
  config: Config,
  options: WrapOptions
): Promise<{ config: Config; info: WrapInfo }> {
  const info: WrapInfo = { scopes: [], unhandledProjects: [] };
  const native = options.variant === "native";
  let browserPlugin: (() => unknown) | undefined;
  const loadBrowserPlugin = async () => {
    if (browserPlugin) return browserPlugin;
    if (!options.nativeBrowser) {
      throw new Error(
        "native-dom compare: this project runs Vitest browser mode; install @native-dom/vitest-browser to compare it"
      );
    }
    const mod = await import(pathToFileURL(options.nativeBrowser).href);
    browserPlugin = mod.nativeDomBrowser;
    return browserPlugin!;
  };

  const rewrite = async (
    scope: Config,
    name: string,
    inherited: string | undefined,
    addSetup: boolean,
    parentSwapped = false
  ) => {
    const test = (scope.test ??= {});
    const kind = kindOf(test, inherited);
    const swapped = native && (kind === "jsdom" || kind === "happy-dom" || kind === "browser");
    const entry: ScopeInfo = {
      scope: name,
      kind,
      environment: test.environment ?? inherited,
      swapped
    };
    if (kind === "browser" && test.browser?.commands) {
      entry.commands = Object.keys(test.browser.commands);
    }
    info.scopes.push(entry);
    if (swapped && !parentSwapped && options.nativeSetupFiles?.length) {
      const own = test.setupFiles === undefined ? [] : [test.setupFiles].flat();
      test.setupFiles = [...options.nativeSetupFiles, ...own];
    }
    if (swapped) {
      if (kind === "browser") {
        const plugin = (await loadBrowserPlugin())();
        scope.plugins = [...(scope.plugins ?? []), plugin];
      } else {
        test.environment = options.nativeEnvironment;
      }
    }
    if (addSetup && options.setupFiles?.length) {
      const own = test.setupFiles === undefined ? [] : [test.setupFiles].flat();
      test.setupFiles = [...options.setupFiles, ...own];
    }
    return kind;
  };

  const out: Config = { ...config, test: { ...config.test } };
  const rootEnvironment: string | undefined = out.test.environment;
  const rootKind = await rewrite(out, "root", undefined, true);
  const rootSwapped = native && rootKind !== "node" && rootKind !== "other";
  if (options.fsModuleCachePath) out.test.fsModuleCachePath = options.fsModuleCachePath;
  if (Array.isArray(out.test.projects)) {
    const projects = [];
    for (const [index, project] of (out.test.projects as unknown[]).entries()) {
      if (typeof project === "string") {
        info.unhandledProjects.push(project);
        projects.push(project);
        continue;
      }
      if (typeof project === "function" || project instanceof Promise) {
        info.unhandledProjects.push(`(project ${index}: a function or promise)`);
        projects.push(project);
        continue;
      }
      const copy: Config = { ...(project as Config), test: { ...(project as Config).test } };
      // A project that extends the root inherits its environment and setup files.
      const inherits = copy.extends === true;
      const name = copy.test.name?.label ?? copy.test.name ?? String(index);
      await rewrite(
        copy,
        String(name),
        inherits ? rootEnvironment : undefined,
        !inherits,
        inherits && rootSwapped
      );
      projects.push(copy);
    }
    out.test.projects = projects;
  }
  return { config: out, info };
}

/** The config export for the generated wrapper file. */
export function wrapConfig(user: ConfigExport | undefined, options?: WrapOptions) {
  const resolved =
    options ?? (JSON.parse(process.env.NATIVE_DOM_COMPARE_OPTIONS ?? "null") as WrapOptions);
  if (!resolved) throw new Error("native-dom compare: NATIVE_DOM_COMPARE_OPTIONS is not set");
  return async (env: unknown) => {
    const base = typeof user === "function" ? await user(env) : ((await user) ?? {});
    const { config, info } = await transformConfig(base, resolved);
    if (resolved.infoFile) writeFileSync(resolved.infoFile, JSON.stringify(info, null, 1));
    return config;
  };
}
