# Browser profiles (future)

Status: idea, not planned for now.

native-dom follows Chromium wherever browsers differ. A browser profile option
would let a test suite choose which browser's behavior to emulate, starting
with Chromium and Firefox:

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: { nativeDom: { browser: "firefox" } } // default: "chromium"
  }
});
```

## Why it is feasible

Computed styles come from Stylo, which is Firefox's style engine. Matching
Chromium is the extra work: most of it is data and small, explicit patches
rather than different code paths. A Firefox profile would mostly drop those
patches.

| Area                         | Chromium profile (today)                                                                                                                                                                                                                                                                                                                        | Firefox profile                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| User-agent stylesheet        | `stylo/ua.css` with rules from Chromium's `html.css` (form controls, system colors, `[hidden]`, default font)                                                                                                                                                                                                                                   | Firefox's `html.css`/`forms.css`, close to Servo's original |
| Computed-value serialization | `patch_chromium` in `stylo/mod.rs` (for example quoting font family names)                                                                                                                                                                                                                                                                      | Stylo's own output, unpatched                               |
| Resolved values              | Chromium rules such as `min-width: auto` → `0px`                                                                                                                                                                                                                                                                                                | Firefox's rules                                             |
| Stylo prefs                  | Features Chromium ships (`:has()`, masking, …)                                                                                                                                                                                                                                                                                                  | Features Firefox ships                                      |
| Inheritance exceptions       | `user-select` inherits, as in Chromium                                                                                                                                                                                                                                                                                                          | Per Firefox                                                 |
| Font metrics and defaults    | Chromium's default sans-serif approximation                                                                                                                                                                                                                                                                                                     | Firefox's defaults                                          |
| Layout                       | Taffy fed by the profile's computed styles; Chromium form-control intrinsic sizes                                                                                                                                                                                                                                                               | Firefox form-control intrinsic sizes                        |
| DOM and runtime behavior     | Serialization (attribute escaping, `outline` shorthand), `navigator.userAgent`/`platform`/`vendor` (Chrome's, `platform.ts`), `queryCommandSupported()` answers, [Replaceable] `innerWidth`, `getComputedStyle`'s legacy pseudoElt names without a colon (`before`; the CSSOM spec and WPT expect the element), event details, API availability | Firefox's equivalents                                       |

## What it would take

- A `browser` option threaded from the environment options to the runtime and
  to `StyleEngine` (one UA sheet, patch set and pref set per profile).
- Each Chromium-specific branch in the runtime marked so it can be keyed on
  the profile instead of hard-coded.
- The style probe sets (general, shadow DOM, form controls) run against both
  Chromium and Firefox with Playwright, which ships both, so each profile has
  its own reference results.
- WPT and the browser-mode suites run per profile.

## Until then

Keep browser-specific behavior easy to find so a profile can be added later
without a search through the codebase: put Chromium-only rules in clearly
labeled sections of `ua.css`, Chromium-only serialization in `patch_chromium`,
and runtime differences behind named helpers or comments that say "Chromium".
