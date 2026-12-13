import { createRequire } from "node:module";

/**
 * Whether the binding the environment loads has the `layout` feature (unknown: true, and the
 * environment checks again). Loading the binding here costs the main process a few
 * milliseconds once.
 */
export function bindingHasLayout(): boolean {
  try {
    const runtime = createRequire(import.meta.url).resolve("@native-dom/runtime/package.json");
    const binding = createRequire(runtime)("@native-dom/native-core") as {
      NativeDocument?: { prototype: Record<string, unknown> };
    };
    return typeof binding.NativeDocument?.prototype.layoutBox === "function";
  } catch {
    return true;
  }
}

/**
 * Throws when the binding has no layout: browser-mode tests would then see every box empty and
 * fail for that reason alone. native-dom's own tests of that binding set
 * `NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT=1`, which the environment reads too.
 */
export function checkLayoutBinding(hasLayout = bindingHasLayout): void {
  if (/^(1|true|yes)$/i.test(process.env.NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT ?? "")) return;
  if (hasLayout()) return;
  throw new Error(
    "@native-dom/vitest/browser: browser mode needs a @native-dom/native-core binding built " +
      "with the `layout` feature, and the one loaded has none (published bindings and the " +
      "default build include it; `--no-default-features` leaves it out). Rebuild the binding " +
      "with its default features (in native-dom's packages/native-core: napi build --platform " +
      "--release)."
  );
}

// Pools whose workers are threads of Vitest's main process. A custom pool is an object; its name
// is compared.
const threadPools = new Set(["threads", "vmThreads"]);

/**
 * The plugin's checks in Vitest's main process. `NATIVE_DOM_LAYOUT=0` turns layout off for every
 * window, over the `layout` option the plugin sets, so it is refused. The binding is loaded here
 * only for a thread pool, whose workers load it into this process anyway; under `forks` the main
 * process would hold it (about 9 MB of PSS) for nothing, and the environment checks it in each
 * worker instead.
 */
export function checkBrowserLayout(pool: unknown, hasLayout = bindingHasLayout): void {
  if (process.env.NATIVE_DOM_LAYOUT === "0") {
    throw new Error(
      "@native-dom/vitest/browser: NATIVE_DOM_LAYOUT=0 turns layout off for every window, and " +
        "browser mode needs it. Unset NATIVE_DOM_LAYOUT for browser-mode runs."
    );
  }
  const name = typeof pool === "object" && pool !== null ? (pool as { name?: unknown }).name : pool;
  if (typeof name === "string" && threadPools.has(name)) checkLayoutBinding(hasLayout);
}
