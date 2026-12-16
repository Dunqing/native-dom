# t822 draft: README Vitest quick start (agreed with the user 2026-12-16)

Shape only: keep the repo's doc style, verify every claim against the code, and adjust wording as needed.

## Quick start (Vitest)

Pick the plugin for the kind of test you're moving:

| Your tests run on   | Use                  | From                         |
| ------------------- | -------------------- | ---------------------------- |
| jsdom or happy-dom  | `nativeDom()`        | `@native-dom/vitest/config`  |
| Vitest browser mode | `nativeDomBrowser()` | `@native-dom/vitest/browser` |

### Unit tests (replacing jsdom or happy-dom)

    // vitest.config.ts
    import { defineConfig } from "vitest/config";
    import { nativeDom } from "@native-dom/vitest/config";

    export default defineConfig({
      plugins: [nativeDom()]
    });

The plugin sets `environment: "native-dom"` for you. Boxes have zero size unless you set `layout: true`.

### Browser-mode tests (replacing Chromium)

(current nativeDomBrowser() example) Tests run in Node with layout on. Skip `playwright install`. Keep screenshot tests on Chromium.

### Worker pool (both plugins)

Both plugins run files in `realmPool()`, which reuses workers and gives each file a fresh realm. It's faster and uses more memory. If CI runs short of memory, set `test.pool: "forks"`. To silence the realm warnings, pass `nativeDom({ suppressRealmWarnings: true })` (or the same option to `nativeDomBrowser()`).

### Without a plugin

`environment: "native-dom"` alone works too (install `vitest-environment-native-dom`). You get Vitest's default pool and no worker tuning.
