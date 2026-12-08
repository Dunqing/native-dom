# Browser profiles

Status: phase 1 implemented (the `browser` option, fixed per process; `"firefox"` throws
"not supported yet"). native-dom follows Chromium today; this is the plan for a `browser`
option that also emulates Firefox. WebKit comes later and isn't designed here.

## API

One option, `browser: "chromium" | "firefox"`, default `"chromium"`. It is an environment
option like `layout`, so every integration passes it the same way:

```ts
// Vitest (@native-dom/vitest or @native-dom/vitest-environment)
test: { environment: "native-dom", environmentOptions: { nativeDom: { browser: "firefox" } } }

// Jest (@native-dom/jest-environment)
testEnvironmentOptions: { nativeDom: { browser: "firefox" } }

// The runtime
new Window({ browser: "firefox" });
```

- `nativeDom()` (the Vitest plugin) has no `browser` option: the profile belongs to the
  environment, and the plugin's options are about workers.
- `nativeDomBrowser()` takes the profile from the browser-mode instance it replaces
  (`test.browser.instances[].browser`, `"chromium"` or `"firefox"`), so a project that
  runs in Firefox under Playwright runs as Firefox on native-dom. An explicit
  `environmentOptions.nativeDom.browser` wins. `"webkit"` throws until a WebKit profile
  exists.
- Unknown values throw a `TypeError` naming the options, as the other options do
  (`checkOptionNames`).
- The `settings.navigator.userAgent` window option still overrides the user agent string;
  `navigator.vendor`, `productSub` and the rest follow the profile.

## What changes per profile

| Area                         | Chromium (today)                                                                            | Firefox                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| User-agent stylesheet        | `stylo/ua.css`, with labeled Chromium sections (form controls, system colors, focus ring)   | The shared rules plus Firefox's form-control and system-color rules         |
| Computed-value serialization | `patch_chromium` and the Chromium helpers in `stylo/mod.rs` (`font-family` quoting, `font`) | Stylo's own output, which is Firefox's                                      |
| Resolved values              | Chromium rules (`min-width: auto` → `0px`, `transform` as a matrix, match-parent)           | Firefox's rules, mostly Stylo's own                                         |
| Stylo prefs                  | `init_prefs()`: the features Chromium ships                                                 | The features Firefox ships at the targeted version                          |
| Inheritance exceptions       | `user-select` inherits (`inherited_user_select`)                                            | Doesn't inherit                                                             |
| Fonts                        | Chromium's default standard font and its metrics approximation                              | Firefox's default font names and sizes                                      |
| Layout                       | Chromium form-control intrinsic sizes (`layout/replaced.rs`, `stylo/forms.rs`)              | Firefox's intrinsic sizes                                                   |
| Selectors                    | `&`, `:-webkit-any()`, unmodeled media pseudo-classes, no `s` flag (`selector-engine.md`)   | Firefox's selector names and the `s` flag                                   |
| DOM and runtime behavior     | Serialization, `queryCommandSupported()`, [Replaceable] `innerWidth`, legacy pseudo names   | Firefox's equivalents                                                       |
| `navigator`                  | Chrome's `userAgent`, `platform`, `vendor: "Google Inc."`, `productSub` (`platform.ts`)     | Firefox's (`vendor: ""`, `productSub: "20100101"`, a `Gecko/` user agent)   |
| Events                       | Chromium's details: `which`, `offsetX`, no `ontouch*` on desktop, coalesced events          | Firefox's                                                                   |
| API availability             | Chromium's globals and members (`webkit*` aliases, missing touch handlers)                  | Firefox's (`moz*` members where tests look for them, no Chromium-only APIs) |
| Browser-mode input           | Chromium's input semantics in `packages/vitest/src/browser` (pointer, keyboard, commands)   | Firefox's, where Playwright's Firefox differs                               |

Observer timing follows Chromium too, labeled in the runtime: mutation observers are
delivered in creation order at one checkpoint; `normalize()`, `splitText()` and Range
extraction queue their records in Chromium's order (`mutation.ts`, `node.ts`,
`character-data.ts`, `range.ts`); resize observers are called back in creation order with a
microtask checkpoint after each (`layout/observers.ts`).

Inventory of "Chromium" mentions on `4724e37`, outside tests and fixtures:

| Package                | Mentions | Files | Main files                                                                                                       |
| ---------------------- | -------: | ----: | ---------------------------------------------------------------------------------------------------------------- |
| `packages/native-core` |      214 |    29 | `stylo/mod.rs` 58, `stylo/declarations.rs` 36, `stylo/ua.css` 24, `stylo/carried.rs` 16, `layout/replaced.rs` 16 |
| `packages/runtime`     |      260 |    39 | `index.ts` 71, `html-interaction.ts` 27, `platform.ts` 17, `editing.ts` 17, `events.ts` 16, `css.ts` 15          |
| `packages/vitest`      |       49 |    10 | `browser/commands.ts` 16, `browser/pointer.ts` 10, `browser/keyboard.ts` 6                                       |
| `jest-environment`     |        3 |     2 |                                                                                                                  |
| `vitest-environment`   |        0 |     0 |                                                                                                                  |

A mention isn't always a divergence: many say "as the DOM standard and Chromium do".
Phase 1 classified every mention ([inventory](browser-profiles-inventory.md)); only
divergences get a Firefox branch, and the uncertain ones ("divergence?") are probed in
Playwright's Firefox first:

| Package                  | Mentions | Divergence | Divergence? | Agreement | Main divergence areas                                                                                                                           |
| ------------------------ | -------: | ---------: | ----------: | --------: | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/native-core`   |      232 |         88 |          52 |        80 | UA form-control rules, serialization patches (`declarations.rs`, `patch_chromium`), resolved values, prefs, 1/64 px layout units, control sizes |
| `packages/runtime`       |      284 |         63 |         103 |       105 | `navigator`, editing commands, scroll and layout geometry, API availability (touch, `scrollIntoViewIfNeeded`), validation messages, CSSOM       |
| Vitest and Jest packages |       54 |         13 |          11 |        30 | browser-mode input (`fill`, keyboard defaults, pointer order), the reported browser name (`context.ts`, `vitest-internals.ts`)                  |

Native-core counts leave out 12 mentions in `#[cfg(test)]` modules, and runtime counts
13 for the `browser` option itself.

### Phase 1 decisions

- The option is checked by `checkBrowserOption` (runtime `errors.ts`) in every
  integration; the runtime `Window` fixes the profile at construction
  (`runtime/src/profile/browser.ts`), and the binding keeps its own record
  (`set_browser_profile`, a `OnceLock` in `native-core/src/lib.rs`), so two copies of
  the runtime in one process agree. Native code reads `browser_profile()`, which fixes
  Chromium when no window chose. Cost: one check and one N-API call per process, none
  per call.
- `nativeDomBrowser()` maps `chromium`, `chrome` and `edge` instances to Chromium and
  `firefox` to Firefox; instances of several profiles, and WebKit or Safari, throw.
- Chromium resolved values that are `Declarations` methods (`chromium_outline`,
  `chromium_text_emphasis`, `chromium_animation(_durations)`) and `carried.rs`'s Chromium
  158 widths stay where they are: moving them to `stylo/profile/chromium.rs` needs field
  visibility changes and a release-build timing check, and only phase 2, which keys them
  on the profile, gains from it. The same goes for the runtime's
  `chromiumEditingCommands`, `chromiumPseudoEltWithoutColon` and
  `chromiumValidationMessage`, which phase 3 moves to `runtime/src/profile/`.

### Phase 2 decisions: styles

- The Firefox profile has its own UA sheet, `stylo/ua-firefox.css`, picked by
  `profile::ua_css()` when a style engine starts. It is `ua.css` with every rule `ua.css`
  marks Chromium replaced by Gecko's rule (`forms.css`, `html.css`, `ua.css` at
  `FIREFOX_157_0_RELEASE`, MPL-2.0, attributed in NOTICE and the native-core LICENSE
  files). A whole second file rather than shared rules plus two sections: rule order is
  part of the cascade, and splitting `ua.css` would reorder the Chromium sheet. A
  Chromium process never parses the Firefox text (it is only in the binary's read-only
  data). A shared rule changed in `ua.css` needs the same change in `ua-firefox.css`.
- Gecko's system colors and control fonts are written as the values Playwright's Firefox
  157 reports for them in the light scheme (ButtonBorder `rgb(143, 143, 157)`, ButtonFace
  `rgb(233, 233, 237)`, GrayText `rgb(109, 109, 109)`, `-moz-field` 13.3281px sans-serif,
  `-moz-fixed` 12px monospace), as the Chromium sections write Chromium's. The monospace
  `medium` size is the profile's (13px Chromium, 12px Firefox on Linux), read once per
  device.
- Prefs: `profile::init_prefs` enables the features both browsers ship, then the
  profile's own: Chromium adds `initial-letter`, scroll-driven animations, `corner-shape`
  and `flex-wrap: balance`, which Firefox 157 doesn't ship (checked with `CSS.supports`).
- Serialization and resolved values: Stylo is Firefox's engine, so the Firefox profile
  keeps Stylo's output wherever the Chromium profile patches it. Each Chromium patch
  checks `profile::is_chromium()` at its entry (`patch_chromium`, font family quoting and
  normalization, longhand order, source-form transforms and unitless lengths, the
  `outline`, `text-emphasis` and `animation` shorthands, `transform-origin` without
  depth, inherited `user-select`, a textarea's `overflow`). The check is a `OnceLock`
  read, on getComputedStyle and CSSOM paths only.
- Reference: `node packages/bench/style-probes/run.mjs --browser=firefox` compares
  getComputedStyle (102 properties over general, form-control, shadow DOM and author
  pages) and CSSOM serialization with Playwright's Firefox 157 (`firefox-1555`; install
  it with `pnpm exec playwright install firefox` in `packages/vitest`). The binding's
  profile is set by the script itself, since `new Window()` still refuses `"firefox"`.
- Probe results (Playwright Firefox 157, release binding with layout): 14382 of 15414
  values match in the Firefox profile (89.4% of the computed values before this phase);
  the Chromium profile against Chromium 158 is unchanged. WPT reference run of the
  Firefox profile (not in the gate): `css/cssom` 1816 of 2126 subtests (Chromium profile
  1804), `css/selectors` 4605 of 5988 (the same), 0 recorded subtests lost.
- Gaps the probes list (Firefox side; layout sizes are phase 4):
  - Firefox truncates computed font sizes to 1/64 px (`small` is 13.3281px, an `h3`
    18.7188px); Stylo's Servo build keeps them (13.3333px, 18.7167px). Em-based lengths
    follow.
  - Firefox 157 keeps a family name as written (quoted or not); Stylo 0.24 rewrites it
    to its canonical form (csswg-drafts#5846), so `"Times New Roman"` reads unquoted.
  - Shared with the Chromium profile: `display: ruby`, `-webkit-text-stroke`,
    `accent-color`, `column-rule-color`, `marker-start` and resolved `transform-origin`
    and `text-decoration`.
  - Not changed here: layout's textarea overflow adjustment (`layout/replaced.rs`,
    phase 4), the runtime's colon-less `pseudoElt` (phase 3), `align=middle` image hints
    (Gecko's `-moz-middle-with-baseline`, which the Servo build doesn't parse).

### Phase 3 decisions: navigator

- Each profile exports a `NavigatorProfile` (`runtime/src/profile/navigator.ts`):
  `chromiumNavigator` in `profile/chromium.ts`, `firefoxNavigator` in
  `profile/firefox.ts`. The window installs the process's profile once
  (`installNavigatorProfile` in `platform/platform.ts`, after `fixProcessBrowser`): the
  profile's own members go on `Navigator.prototype` there, and the shared members read
  the installed profile's values without a branch per call.
- Firefox values match Playwright's pinned Firefox 157.0, probed on Linux in a secure
  context: user agent `Mozilla/5.0 (X11; Linux x86_64; rv:157.0) Gecko/20100101
  Firefox/157.0`, `appVersion` `"5.0 (X11)"`, `platform` and `oscpu` `"Linux x86_64"`,
  `vendor` `""`, `productSub` `"20100101"`, `buildID` `"20181001000000"`,
  `globalPrivacyControl` `false`, `taintEnabled()` `false`, and no `userAgentData`.
  Windows and macOS use Gecko's frozen OS strings (`Windows NT 10.0; Win64; x64`,
  `Intel Mac OS X 10.15`), not probed. The OS follows the host, as the Chromium
  profile's does, or the OS a `settings.navigator.userAgent` names.
- Gaps: members both browsers have that native-dom implements for neither
  (`mediaDevices`, `serviceWorker`, `getGamepads` and others) stay absent in both
  profiles; Firefox's `mozGetUserMedia` isn't added. `"firefox"` still throws in
  `new Window()` until phase 7, so the Firefox navigator is tested on its own
  (`profile/firefox.test.ts`, a process of its own).

## Selecting the profile at runtime

One binary carries both profiles. The profile is fixed per process: the first window a
process makes sets it, and a later window asking for another profile throws, naming the
setting. Per-window profiles were rejected:

- Stylo's prefs are process-global statics (`stylo_static_prefs::set_pref!`, set once in
  `init_prefs()`), and parsing reads them. Per-window prefs would mean patching Stylo.
- Parsed style sheet contents are shared across documents in a process (`sheets.rs`,
  `CONTENTS`), as is the code cache; both would need the profile in their keys.
- Every runtime branch would read the window's profile per call instead of a constant.

Vitest gives each project its own `environmentOptions`, so a project is one profile; to
test both, use two projects. Jest runs several files in a worker, so a per-file
`@jest-environment-options` docblock can't switch profiles in one worker (an open
question below).

Cost, following [performance.md](performance.md):

- Native: one static read where a Chromium rule applies today, in `getComputedStyle`
  serialization, resolved values and the UA sheet choice. None of these run per node
  build or per attribute.
- Runtime: the profile is a module-level constant set before the first window. Most
  differences are in per-window setup (`navigator`, globals, API availability), which
  reads it once. On hot paths (event dispatch, attribute access), a difference is chosen
  once at window setup by installing one implementation, not by a branch per call.
  Phase 2 times the Chromium profile against `main` on two real-world suites, under the
  no-regression rule.

## Memory

Memory is the selling point, so the Chromium profile must not grow. Estimated, not
measured:

- The UA sheet is parsed per style engine from the profile's text. With one profile per
  process, a Chromium process never parses Firefox's sheet. The Firefox text adds about
  10-30 KB to the binary (`ua.css` is 28 KB), file-backed and paged in only when read.
- Prefs are static booleans: no cost.
- Runtime data per profile (navigator values, tables of differences) is small and built
  for the selected profile only.

Phase 2's done condition measures it: peak PSS of the Chromium profile against `main` on
two real-world suites, with an A/A control.

## Testing

- **References.** The style probe sets (general, shadow DOM, form controls) and the
  browser-mode suites run in Playwright's Chromium and Firefox, and each profile is
  compared with its own browser. Playwright's Firefox (157.0, `firefox-1555` for Playwright
  1.64.1) is installed with `pnpm exec playwright install firefox`; the cloud image has only
  Chromium. Playwright's Firefox is a patched build: name its version in the results.
- **WPT.** Expectations per profile: `pass-counts.json` stays Chromium's, and Firefox
  gets `pass-counts.firefox.json`, run with `--browser=firefox`. wpt.fyi publishes
  Firefox's results, which show where a Firefox-profile failure is a real gap and where
  Firefox fails too.
- **Known failures.** Real-world and happy-dom upstream known failures gain a `browsers`
  tag, as `bindingFeatures` tags them by binding feature today.
- **Gate.** The Chromium profile keeps today's gate. The Firefox profile's suites run
  when a change touches profile code; whether they join the gate is an open question.

## Phases

Each phase is one board task.

| Phase                         | Estimate | Done when                                                                                                                                                                                                                                                             | Files                                                                                                                    |
| ----------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1. Option and classification  | 1 day    | `browser` accepted and checked by the runtime, Vitest, browser mode and Jest; `"firefox"` throws "not supported yet"; profile fixed per process (native `OnceLock`); every Chromium mention classified as divergence or agreement in this doc; gate passes            | `window-options.ts`, `packages/vitest/src`, `packages/jest-environment/src`, `native-core/src/lib.rs`, `docs/options.md` |
| 2. Style split and references | 2-3 days | Firefox UA rules, prefs, serialization, resolved values and inheritance keyed on the profile; Playwright Firefox installed and the probe sets match Firefox except listed gaps; Chromium WPT and real-world unchanged; Chromium timing and PSS within noise of `main` | `native-core/src/stylo`, `packages/bench` probe scripts                                                                  |
| 3. Runtime and navigator      | 2 days   | Every runtime divergence from phase 1 has a Firefox implementation or a recorded gap; `navigator`, events and API availability per profile; runtime tests run both profiles where they differ                                                                         | `packages/runtime/src`                                                                                                   |
| 4. Layout and fonts           | 1-2 days | Form-control intrinsic sizes and default fonts per profile; layout tests pass in both                                                                                                                                                                                 | `native-core/src/layout`, `stylo/forms.rs`                                                                               |
| 5. WPT and known failures     | 1-2 days | `--browser=firefox` run with its own pass record, 0 unexpected; `browsers` tags on known failures; happy-dom upstream 0 unexpected in both                                                                                                                            | `packages/bench`, `tests/compat/wpt`                                                                                     |
| 6. Browser mode               | 1-2 days | `nativeDomBrowser()` reads the instance's browser; Firefox input semantics where Playwright's Firefox differs; the browser-mode suites pass in Firefox mode against Playwright's Firefox                                                                              | `packages/vitest/src/browser`                                                                                            |
| 7. Docs and release           | 0.5 day  | `"firefox"` no longer throws; options, READMEs and migration notes describe the profile and its gaps                                                                                                                                                                  | `docs`, package READMEs                                                                                                  |

Phase 2 starts after the `ua.css` rewrite from the HTML Standard lands, so the shared
rules come from that rewrite and only the Chromium and Firefox sections differ.

## Where native-dom keeps the DOM Standard

Decision D9 (t258's audit, accepted 2026-12-03): a few Chromium quirks are not followed,
because Chromium's result leaves a reference outside the tree it belongs to or is a
Chromium-only check. A Chromium profile could add them later.

- A NodeIterator whose reference is in a parent's children when they are all removed at once
  (`innerHTML`, `textContent`, `replaceChildren()`): the children go one by one, so the
  reference moves to the parent. Chromium runs the pre-removing steps for every child before
  removing any, which leaves the reference in a removed subtree.
- `normalize()` with an empty Text node after a non-empty one: a boundary point in the empty
  node ends at the end of the first Text node, as the standard says; Chromium puts it at
  `(parent, index)`.
- `document.createNodeIterator(shadowRoot)` creates an iterator; Chromium throws
  `NotSupportedError`.
- `input.labels` in a detached tree finds the label around it; Chromium returns an empty
  list.

The third case of D9 goes the other way: `classList.add()` (any DOMTokenList's `add()`)
with no tokens sets the attribute to `""` on an element that has none, as Chromium does; the
standard's update steps, which WPT follows, leave it absent. `remove()` and
`toggle(token, false)` leave it absent in both. The Chromium behavior is labeled in
`attributes.ts`.

The rest of the live range and NodeIterator steps match Chromium and the standard: replacing
a node (`replaceChild()`, `replaceWith()`, the `outerHTML` setter) removes it before
inserting, and `insertBefore(node, node)` removes and reinserts the node.

## Open questions

1. Is one profile per process acceptable? It rules out switching profiles per file with
   Jest's docblock inside one worker.
2. Where do Firefox's UA rules come from: Gecko's `html.css` and `forms.css` (MPL-2.0, the
   repository's license, copied with attribution) or our own rules from the HTML Standard,
   as the Chromium sections are written?
3. Which Firefox to match: Playwright's pinned build or the current stable release, and
   which platform's `navigator` values by default (today the host OS picks Chromium's)?
4. Should `nativeDomBrowser()` infer the profile from the browser-mode instance, or
   require the option?
5. Do the Firefox WPT and real-world runs join the gate, or run only when profile code
   changes?
6. Which phases to queue now, and is a first release with styles and `navigator` only
   (phases 1-2 and part of 3) useful?

## Until then

Keep browser-specific behavior labeled so the split is mechanical: Chromium-only rules in
labeled sections of `ua.css`, Chromium-only serialization in `patch_chromium`, and runtime
differences behind named helpers or comments that say "Chromium".
