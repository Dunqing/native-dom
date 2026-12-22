# Browser profiles

The design of a `browser` option that also emulates Firefox. WebKit comes later and isn't designed here.

Status: phases 1-3 have landed. They add the `browser` option, fixed per process, and the Firefox profile's styles and `navigator`. `"firefox"` still throws "not supported yet" in every integration until phase 7, so native-dom follows Chromium for users today. Only the style probes and the profile's own tests reach the Firefox profile.

## API

One option, `browser: "chromium" | "firefox"`, default `"chromium"`. It is an environment option like `layout`, so every integration passes it the same way:

```ts
// Vitest (@native-dom/vitest or @native-dom/vitest-environment)
test: { environment: "native-dom", environmentOptions: { nativeDom: { browser: "firefox" } } }

// Jest (@native-dom/jest-environment)
testEnvironmentOptions: { nativeDom: { browser: "firefox" } }

// The runtime
new Window({ browser: "firefox" });
```

- `nativeDom()` (the Vitest plugin) has no `browser` option: the profile belongs to the environment, and the plugin's options are about workers.
- `nativeDomBrowser()` takes the profile from the browser-mode instance it replaces (`test.browser.instances[].browser`, `"chromium"` or `"firefox"`), so a project that runs in Firefox under Playwright runs as Firefox on native-dom. An explicit `environmentOptions.nativeDom.browser` wins. `"webkit"` throws until a WebKit profile exists.
- Unknown values throw a `TypeError` naming the options, as the other options do (`checkOptionNames`).
- The `settings.navigator.userAgent` window option still overrides the user agent string; `navigator.vendor`, `productSub` and the rest follow the profile.

## What changes per profile

| Area                         | Chromium (today)                                                                                         | Firefox                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| User-agent stylesheet        | `stylo/ua.css`, with labeled Chromium sections (form controls, system colors, focus ring)                | The shared rules plus Firefox's form-control and system-color rules         |
| Computed-value serialization | `patch_chromium` and the Chromium helpers in `stylo/profile/chromium.rs` (`font-family` quoting, `font`) | Stylo's own output, which is Firefox's                                      |
| Resolved values              | Chromium rules (`min-width: auto` → `0px`, `transform` as a matrix, match-parent)                        | Firefox's rules, mostly Stylo's own                                         |
| Stylo prefs                  | `init_prefs()`: the features Chromium ships                                                              | The features Firefox ships at the targeted version                          |
| Inheritance exceptions       | `user-select` inherits (`inherited_user_select`)                                                         | Doesn't inherit                                                             |
| Fonts                        | Chromium's default standard font and its metrics approximation                                           | Firefox's default font names and sizes                                      |
| Layout                       | Chromium form-control intrinsic sizes (`layout/replaced.rs`, `stylo/forms.rs`)                           | Firefox's intrinsic sizes                                                   |
| Selectors                    | `&`, `:-webkit-any()`, unmodeled media pseudo-classes, no `s` flag (`selector-engine.md`)                | Firefox's selector names and the `s` flag                                   |
| HTML parser                  | `<?target data?>` makes a ProcessingInstruction ([HTML parser](html-parser.md#processing-instructions))  | A bogus comment, as the HTML Standard says                                  |
| DOM and runtime behavior     | Serialization, `queryCommandSupported()`, [Replaceable] `innerWidth`, legacy pseudo names                | Firefox's equivalents                                                       |
| `navigator`                  | Chrome's `userAgent`, `platform`, `vendor: "Google Inc."`, `productSub` (`profile/chromium.ts`)          | Firefox's (`vendor: ""`, `productSub: "20100101"`, a `Gecko/` user agent)   |
| Events                       | Chromium's details: `which`, `offsetX`, no `ontouch*` on desktop, coalesced events                       | Firefox's                                                                   |
| API availability             | Chromium's globals and members (`webkit*` aliases, missing touch handlers)                               | Firefox's (`moz*` members where tests look for them, no Chromium-only APIs) |
| Browser-mode input           | Chromium's input semantics in `packages/vitest/src/browser` (pointer, keyboard, commands)                | Firefox's, where Playwright's Firefox differs                               |

Observer timing follows Chromium too, labeled in the runtime. Mutation observers are delivered in creation order at one checkpoint. `normalize()`, `splitText()` and Range extraction queue their records in Chromium's order (`mutation.ts`, `dom/node.ts`, `dom/character-data.ts`, `range.ts`). Resize observers are called back in creation order with a microtask checkpoint after each (`layout/observers.ts`).

Processing instruction attributes follow Chromium 158 where it departs from the proposal and WPT. libxml2's start-tag rules read the data (`dom/pseudo-attributes.ts`), parsed attributes come back in the order of Blink's `HashMap` (`dom/blink-hash-order.ts`), values aren't validated, and an attribute change moves no live range. Chromium 158 fails 249 of the 891 subtests in `dom/nodes/processing-instruction-attributes*.html`. native-dom fails the same 249. The 161 `html-parser` source subtests pass since the HTML parser makes a processing instruction from `<?t ?>` ([HTML parser](html-parser.md#processing-instructions)). Random data strings (18,000) and operation sequences (1,800) gave Chromium's result in every case without a lone surrogate, which native-dom's character data stores as U+FFFD.

A mention of Chromium in the code isn't always a divergence: many say "as the DOM standard and Chromium do". Phase 1 classified every mention as a divergence, a possible divergence to probe in Playwright's Firefox first, or an agreement. Only divergences get a Firefox branch. The main divergence areas are:

- native-core: the UA form-control rules, serialization patches, resolved values, prefs, 1/64 px layout units and control sizes.
- The runtime: `navigator`, editing commands, scroll and layout geometry, API availability and validation messages.
- The Vitest package: browser-mode input and the reported browser name.

### Phase 1 decisions

- Every integration checks the option with `checkBrowserOption` (runtime `errors.ts`). The runtime `Window` fixes the profile at construction (`runtime/src/profile/browser.ts`). The binding keeps its own record (`set_browser_profile`, a `OnceLock` in `native-core/src/lib.rs`), so two copies of the runtime in one process agree. Native code reads `browser_profile()`, which fixes Chromium when no window chose. Cost: one check and one N-API call per process, none per call. The profile is one per process because Stylo's preferences and the parsed sheet contents are process-wide, and a per-call profile check would cost every hot path. The Firefox profile matches Playwright's pinned Firefox.
- `nativeDomBrowser()` maps `chromium`, `chrome` and `edge` instances to Chromium and `firefox` to Firefox; instances of several profiles, and WebKit or Safari, throw.
- Chromium resolved values that are `Declarations` methods (`chromium_outline`, `chromium_text_emphasis`, `chromium_animation(_durations)`) and `carried.rs`'s Chromium 158 widths stay where they are and check the profile at their entry. Moving them to `stylo/profile/chromium.rs` needs field visibility changes and a release-build timing check. The same goes for the runtime's `chromiumEditingCommands`, `chromiumPseudoEltWithoutColon` and `chromiumValidationMessage`, which stay in their modules (`html/`, `dom/document.ts`, `window/`) until a phase keys them on the profile.
- The Chromium the profile matches is the one Playwright ships (158), not Chromium main. For the specified `background` shorthand, d4d8f1d followed Chromium 160, which leaves out every component with its initial value (`background: transparent` read `none`); 315bf91 went back to 158. `chromium_background` writes, per layer, the components the source gave (`transparent`, `none`, `repeat`), from `background_layers`, the mask `note_source` records for each layer. Longhands set one by one are explicit in every layer, and a list longhand reads `initial` for a layer the shorthand left out (`none, initial`). Computed values are unchanged (they match both). A stylesheet's block records no source, so its `background` keeps Stylo's form (`red none` reads `red`, where Chromium 158 gives `none red`), and longhand lists of different lengths have no shorthand (Chromium 158 writes one).

### Phase 2 decisions: styles

- The Firefox profile has its own UA sheet, `stylo/ua-firefox.css`, picked by `profile::ua_css()` when a style engine starts. It is `ua.css` with every rule `ua.css` marks Chromium replaced by Gecko's rule (`forms.css`, `html.css`, `ua.css` at `FIREFOX_157_0_RELEASE`, MPL-2.0, attributed in NOTICE and the native-core LICENSE files). It is a whole second file rather than shared rules plus two sections, because rule order is part of the cascade and splitting `ua.css` would reorder the Chromium sheet. A Chromium process never parses the Firefox text (it is only in the binary's read-only data). A shared rule changed in `ua.css` needs the same change in `ua-firefox.css` (61155d5).
- Gecko's system colors and control fonts are written as the values Playwright's Firefox 157 reports for them in the light scheme (ButtonBorder `rgb(143, 143, 157)`, ButtonFace `rgb(233, 233, 237)`, GrayText `rgb(109, 109, 109)`, `-moz-field` 13.3281px sans-serif, `-moz-fixed` 12px monospace), as the Chromium sections write Chromium's. The monospace `medium` size is the profile's (13px Chromium, 12px Firefox on Linux), read once per device.
- Prefs: `profile::init_prefs` enables the features both browsers ship, then the profile's own: Chromium adds `initial-letter`, scroll-driven animations, `corner-shape` and `flex-wrap: balance`, which Firefox 157 doesn't ship (checked with `CSS.supports`).
- Serialization and resolved values: Stylo is Firefox's engine, so the Firefox profile keeps Stylo's output wherever the Chromium profile patches it. Each Chromium patch checks `profile::is_chromium()` at its entry (`patch_chromium`, font family quoting and normalization, longhand order, source-form transforms and unitless lengths, the `outline`, `text-emphasis` and `animation` shorthands, resolved border and outline shorthands written as width, style and color, `transform-origin` without depth, inherited `user-select`, a textarea's `overflow`). The check is a `OnceLock` read, on getComputedStyle and CSSOM paths only.
- Reference: `node packages/bench/style-probes/run.mjs --browser=firefox` compares getComputedStyle (102 properties over general, form-control, shadow DOM and author pages) and CSSOM serialization with Playwright's Firefox 157 (`firefox-1555`; install it with `pnpm exec playwright install firefox` in `packages/vitest`). The binding's profile is set by the script itself, since `new Window()` still refuses `"firefox"`.
- Probe results (Playwright Firefox 157, release binding with layout): 14382 of 15414 values match in the Firefox profile (89.4% of the computed values before this phase); the Chromium profile against Chromium 158 is unchanged. WPT reference run of the Firefox profile (not in the gate): `css/cssom` 1816 of 2126 subtests (Chromium profile 1804), `css/selectors` 4605 of 5988 (the same), 0 recorded subtests lost.
- Gaps the probes list on the Firefox side (layout sizes are phase 4):
  - Firefox truncates computed font sizes to 1/64 px (`small` is 13.3281px, an `h3` 18.7188px); Stylo's Servo build keeps them (13.3333px, 18.7167px). Em-based lengths follow.
  - Firefox 157 keeps a family name as written, quoted or not. Stylo 0.25 rewrites it to its canonical form (csswg-drafts#5846), so `"Times New Roman"` reads unquoted.
  - Shared with the Chromium profile: `display: ruby`, `-webkit-text-stroke`, `accent-color`, `column-rule-color`, `marker-start` and resolved `transform-origin` and `text-decoration`.
  - `:-webkit-autofill` serializes as written in both profiles. The [local Stylo patch](../../vendor/stylo-0.25.0/servo/selector_parser.rs) that parses it (3349a41) adds it as its own pseudo-class, as Chromium 158 keeps it (`input:-webkit-autofill`). Firefox parses it as another name for `:autofill` and serializes `input:autofill` (Playwright's Firefox 162.0, `firefox-1586`; Gecko's `selector_parser.rs` does the same). The Firefox profile needs the parser to map it to `Autofill` when the profile is Firefox; both answer true to `CSS.supports("selector(:-webkit-autofill)")` and match nothing.
  - Not changed here: layout's textarea overflow adjustment (`layout/replaced.rs`, phase 4), the runtime's colon-less `pseudoElt` (phase 3), `align=middle` image hints (Gecko's `-moz-middle-with-baseline`, which the Servo build doesn't parse).

### Phase 3 decisions: navigator

- Each profile exports a `NavigatorProfile` (`runtime/src/profile/navigator.ts`): `chromiumNavigator` in `profile/chromium.ts`, `firefoxNavigator` in `profile/firefox.ts`. The window installs the process's profile once (`installNavigatorProfile` in `platform/platform.ts`, after `fixProcessBrowser`): the profile's own members go on `Navigator.prototype` there, and the shared members read the installed profile's values without a branch per call. The Chromium profile's own member is `vibrate`, which converts its pattern and returns true, as Chromium 158 does; MDN lists Firefox removing it in Firefox 129 (not probed).
- Firefox values match Playwright's pinned Firefox 157.0, probed on Linux in a secure context: user agent `Mozilla/5.0 (X11; Linux x86_64; rv:157.0) Gecko/20100101 Firefox/157.0`, `appVersion` `"5.0 (X11)"`, `platform` and `oscpu` `"Linux x86_64"`, `vendor` `""`, `productSub` `"20100101"`, `buildID` `"20181001000000"`, `globalPrivacyControl` `false`, `taintEnabled()` `false`, and no `userAgentData`. Windows and macOS use Gecko's frozen OS strings (`Windows NT 10.0; Win64; x64`, `Intel Mac OS X 10.15`), not probed. The OS follows the host, as the Chromium profile's does, or the OS a `settings.navigator.userAgent` names.
- Gaps: members both browsers have that native-dom implements for neither (`mediaDevices`, `serviceWorker`, `getGamepads` and others) stay absent in both profiles. Firefox's `mozGetUserMedia` isn't added. `"firefox"` still throws in `new Window()` until phase 7, so the Firefox navigator is tested on its own (`profile/firefox.test.ts`, a process of its own).

### Numbers, colors and alignment keywords

Chromium 158 and Stylo differ in four places. The Chromium profile follows Chromium: `chromium::set_prefs` turns on the switches of the vendored dtoa-short and Stylo (`dtoa_short::set_chromium`, `style::set_chromium`). The Firefox profile keeps Stylo's output.

- Number format. Chromium writes CSS numbers as C's `%.6g` of a double: six significant digits, exact ties to even, trailing zeros removed, and an exponent below 1e-4 or from 1e6 up. The components and alpha of `color()`, `lab()`, `lch()`, `oklab()` and `oklch()`, and of `hsl()` and `hwb()` with a `none` component, use another format: the float value, six significant digits, exact ties away from zero, trailing zeros removed in fixed notation from 1e-6 up to below 1e6, and otherwise an exponent with the zeros kept. `0.8828125` reads `0.882813`, `0.000015` reads `0.000015`, `1e-7` reads `1.00000e-7` and `1234567` reads `1.23457e+6`. The [vendored Stylo](../../vendor/stylo-0.25.0/color/to_css.rs) writes them so in the Chromium profile (`write_chromium_component`); cssparser rounds the alpha to two or three decimals (`0.88`). Stylo writes numbers with dtoa-short, which rounds the shortest decimal form half up and never writes an exponent. `88.28125%` reads `88.2812%` in Chromium and `88.2813%` in Stylo, `0.000015%` reads `1.5e-05%` and `0.000015%`, `1234567%` reads `1.23457e+06%` and `1234570%`. The [vendored dtoa-short](../../vendor/dtoa-short-0.3.5/src/lib.rs) writes `%.6g` when switched on, and `chromium_number` (`matrix()` components) calls the same code. The runtime's `cssNumber` writes used layout values (`transform-origin`, resolved lengths) in the same format.
- Precision. Stylo keeps numbers as f32, Chromium as doubles. The Chromium format reads an f32 back through its shortest decimal form, which is the source text for numbers of up to six significant digits and for most seven-digit ones: `50.00005px` reads `50.0001px`, as in Chromium, where the f32 value (50.0000496) would read `50px`. A percentage is stored as a fraction (0.5000005 for `50.00005%`), so the [vendored Stylo](../../vendor/stylo-0.25.0/values/mod.rs) moves the decimal point of the fraction's shortest form (`chromium_percent`) where Stylo multiplies by 100 in f32. That matched Chromium for 200,000 of 200,000 random seven-digit sources; the f32 product missed 1,231. Limits: sources of eight or more significant digits can differ in the last digit (1.5% of 200,000 random eight-digit sources), and so can values Chromium stores as float, on an exact tie: computed `opacity: 12.34565%` reads `0.123456`, Chromium `0.123457`.
- `hsl()` and `hwb()`. Chromium converts them to sRGB in double precision and stores float components. Stylo converts in f32. In `hsl(60, 75%, 60%)` red is exactly 229.5: f32 gives 229.49997 (`229`), Chromium `230`. The [vendored Stylo](../../vendor/stylo-0.25.0/color/convert.rs) converts in f64. On a grid read from Chromium 158 (49,080 colors: hue -30 to 390 in steps of 7.5, saturation or whiteness in steps of 5%, lightness or blackness in steps of 2.5%), the f64 conversion matched every `hsl()` and `hwb()` color; f32 missed 288 and 473.
- Alignment keywords. Chromium 158 computes `flex-start` and `flex-end` as `flow-start` and `flow-end` in `justify-content`, `align-content`, `justify-items`, `align-items`, `justify-self`, `align-self` and the `place-*` shorthands, with `safe` and `unsafe` (`safe flow-end`). Specified values keep `flex-start`. It also parses `flow-start` and `flow-end` in those properties and keeps them in specified values, so a computed value can be set again. `patch_chromium` rewrites the computed value. The [vendored Stylo](../../vendor/stylo-0.25.0/values/specified/align.rs) parses `flow-start` and `flow-end` in the Chromium profile and computes them to `flex-start` and `flex-end`, so layout places them as Chromium does. `ContentDistribution`, `SelfAlignment`, `ItemPlacement` and `JustifyItems` implement `ToComputedValue` by hand for this: stylo_derive derives it for a non-generic type as a copy of the specified value, which left `flow-end` to lay out as `start`. The CSS Box Alignment spec computes these keywords as specified, and so does Stylo.

## Selecting the profile at runtime

One binary carries both profiles. The profile is fixed per process: the first window a process makes sets it, and a later window asking for another profile throws, naming the setting. Per-window profiles were rejected:

- Stylo's prefs are process-global statics (`stylo_static_prefs::set_pref!`, set once in `init_prefs()`), and parsing reads them. Per-window prefs would mean patching Stylo.
- Parsed style sheet contents are shared across documents in a process (`sheets.rs`, `CONTENTS`), as is the code cache; both would need the profile in their keys.
- Every runtime branch would read the window's profile per call instead of a constant.

Vitest gives each project its own `environmentOptions`, so a project is one profile. To test both, use two projects. Jest runs several files in a worker, so a per-file `@jest-environment-options` docblock can't switch profiles in one worker.

Cost, following [performance.md](performance.md):

- Native: one static read where a Chromium rule applies today, in `getComputedStyle` serialization, resolved values and the UA sheet choice. None of these run per node build or per attribute.
- Runtime: the profile is a module-level constant set before the first window. Most differences are in per-window setup (`navigator`, globals, API availability), which reads it once. On hot paths (event dispatch, attribute access), a difference is chosen once at window setup by installing one implementation, not by a branch per call.

## Memory

Low memory use is a priority, so the Chromium profile must not grow:

- The UA sheet is parsed from the profile's text once per thread, on the first style engine (t832). With one profile per process, a Chromium process never parses Firefox's sheet. The Firefox text adds about 10-30 KB to the binary (`ua.css` is 28 KB), file-backed and paged in only when read.
- Prefs are static booleans: no cost.
- Runtime data per profile (navigator values, tables of differences) is small and built for the selected profile only.

## Testing

- **References.** The style probe sets (general, shadow DOM, form controls) and the browser-mode suites run in Playwright's Chromium and Firefox, and each profile is compared with its own browser. Playwright's Firefox (157.0, `firefox-1555` for Playwright 1.64.1) is installed with `pnpm exec playwright install firefox`. Playwright's Firefox is a patched build, so name its version in the results.
- **WPT.** Expectations per profile: `pass-counts.json` stays Chromium's, and Firefox gets `pass-counts.firefox.json`, run with `--browser=firefox`. wpt.fyi publishes Firefox's results, which show where a Firefox-profile failure is a real gap and where Firefox fails too.
- **Known failures.** Real-world and happy-dom upstream known failures get a `browsers` tag, as `bindingFeatures` tags suites by what they need from the binding.
- **Gate.** The Chromium profile keeps today's gate. The Firefox profile's suites run when a change touches profile code; whether they join the gate is an open question.

## Phases

| Phase                         | Status | Done when                                                                                                                                                                                                                         |
| ----------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Option and classification  | landed | `browser` accepted and checked by the runtime, Vitest, browser mode and Jest; `"firefox"` throws "not supported yet"; profile fixed per process (native `OnceLock`); every Chromium mention classified as divergence or agreement |
| 2. Style split and references | landed | Firefox UA rules, prefs, serialization, resolved values and inheritance keyed on the profile; the probe sets match Playwright's Firefox except listed gaps; Chromium WPT, real-world results, timing and PSS unchanged            |
| 3. Runtime and navigator      | landed | `navigator` per profile; the other runtime divergences have a Firefox implementation or a recorded gap                                                                                                                            |
| 4. Layout and fonts           | open   | form-control intrinsic sizes and default fonts per profile; layout tests pass in both                                                                                                                                             |
| 5. WPT and known failures     | open   | a `--browser=firefox` run with its own pass record, 0 unexpected; `browsers` tags on known failures; happy-dom upstream 0 unexpected in both                                                                                      |
| 6. Browser mode               | open   | Firefox input semantics where Playwright's Firefox differs; the browser-mode suites pass in Firefox mode against Playwright's Firefox                                                                                             |
| 7. Docs and release           | open   | `"firefox"` no longer throws; options, READMEs and migration notes describe the profile and its gaps                                                                                                                              |

## Where native-dom keeps the DOM Standard

native-dom doesn't follow a few Chromium quirks, because Chromium's result leaves a reference outside the tree it belongs to or is a Chromium-only check. A Chromium profile could add them later.

- A NodeIterator whose reference is in a parent's children when they are all removed at once (`innerHTML`, `textContent`, `replaceChildren()`): the children go one by one, so the reference moves to the parent. Chromium runs the pre-removing steps for every child before removing any, which leaves the reference in a removed subtree.
- `normalize()` with an empty Text node after a non-empty one: a boundary point in the empty node ends at the end of the first Text node, as the standard says. Chromium puts it at `(parent, index)`.
- `document.createNodeIterator(shadowRoot)` creates an iterator. Chromium throws `NotSupportedError`.
- `input.labels` in a detached tree finds the label around it. Chromium returns an empty list.

One case goes the other way: `classList.add()` (any DOMTokenList's `add()`) with no tokens sets the attribute to `""` on an element that has none, as Chromium does. The standard's update steps, which WPT follows, leave it absent. `remove()` and `toggle(token, false)` leave it absent in both. The Chromium behavior is labeled in `attributes.ts`.

The rest of the live range and NodeIterator steps match Chromium and the standard: replacing a node (`replaceChild()`, `replaceWith()`, the `outerHTML` setter) removes it before inserting, and `insertBefore(node, node)` removes and reinserts the node.

## Open questions

- Do the Firefox WPT and real-world runs join the gate, or run only when profile code changes?

## Until then

Keep browser-specific behavior labeled so the split is mechanical: Chromium-only rules in labeled sections of `ua.css`, Chromium-only serialization in `patch_chromium`, and runtime differences behind named helpers or comments that say "Chromium".
