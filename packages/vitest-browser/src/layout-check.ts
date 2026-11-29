import { createRequire } from "node:module";

/**
 * Whether the binding @native-dom/vitest loads has the `layout` feature (unknown: true, and the
 * environment checks again). Loading the binding here costs the main process a few
 * milliseconds once.
 */
export function bindingHasLayout(): boolean {
  try {
    const own = createRequire(import.meta.url);
    const runtime = createRequire(own.resolve("@native-dom/vitest/package.json")).resolve(
      "@native-dom/runtime/package.json"
    );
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
    "@native-dom/vitest-browser: browser mode needs a @native-dom/native-core binding built " +
      "with the `layout` feature, and the one loaded has none (the published binding is built " +
      "without it). Build the binding with layout (in native-dom's packages/native-core: " +
      "napi build --platform --release --features layout)."
  );
}
