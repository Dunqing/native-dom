# Stylo's Servo build: gaps and workarounds

native-dom uses Stylo's `servo` feature for computed styles and CSSOM. Some features Chromium supports exist only in Stylo's Gecko build; where native-dom supports one, it implements it in Rust.

## Gecko-only properties

Stylo implements these properties only when built for Gecko, so the Servo build drops their declarations from inline styles and stylesheets.

### Carried in Rust

The properties test suites read are carried in custom properties (`stylo/carried.rs`). A declaration of `name` is rewritten to `--_nd-name` before Stylo parses it, and serialization turns it back. Each carrier is registered with `@property` in the UA sheet, so it inherits the way the real property does and Stylo computes its value (`1em` becomes pixels). getComputedStyle reports Chromium's initial value when nothing declares the property.

Carried: `scrollbar-gutter`, `content-visibility`, `-webkit-text-stroke-width`, `scroll-margin` and `scroll-padding` with their physical and logical sides, `resize`, `scroll-snap-type`, `scroll-snap-align`, `scroll-snap-stop`, `overflow-anchor`, `field-sizing` (layout sizes text controls to their content), `contain-intrinsic-size` and its four longhands, and `stop-opacity`.

To carry another property, add an entry to `CARRIED` (and to `SHORTHANDS` for a box shorthand) with its `@property` syntax, whether it inherits, and its initial value.

Logical sides map to physical ones by the element's writing mode, and the later declaration in the cascade wins, as in Chromium. A hidden carrier per pair of a physical and a logical side records which was declared later; CSSOM hides these pairs.

A carried declaration matches its name in any case, and its `!important` may be spelled `! important` or with comments. Its value is kept as Chromium serializes it: keywords lowercased, comments dropped, lengths normalized (`0` as `0px`, `calc(1px + 2px)` as `calc(3px)`). Serialization folds the sides of `scroll-margin`, `scroll-padding` and `contain-intrinsic-size` into the shorthand, as CSSOM folds a shorthand.

Limits of carrying:

- A CSS-wide keyword on a logical side inherits the parent's logical carrier, not the parent's mapped physical side.
- A shorthand with more than one `var()` (`scroll-margin: var(--a) var(--b)`) gives every side the whole value, so each side computes to its initial value and a longhand reads the shorthand's text. Chromium substitutes per side and reads the longhands as "".
- `contain-intrinsic-*` carriers have the universal syntax, so getComputedStyle reports `1em` and `calc(3px)` as specified rather than in pixels. The logical `contain-intrinsic-block-size` and `-inline-size` don't map onto `width` and `height`.
- `scrollbar-gutter`, `scroll-snap-type` and `scroll-snap-align` accept any value, since their multi-keyword forms have no `@property` syntax.

### Paged-media properties

Chromium 158 parses and serializes the paged-media properties without paginating. Real suites set them in print styles (Trilium sets `page-break-before: always`). The [vendored Stylo](../../vendor/stylo-0.25.0/properties/longhands.toml) enables Gecko's `break-before`, `break-after`, `break-inside`, `page`, `print-color-adjust` (with Chromium's alias `-webkit-print-color-adjust` in place of Gecko's `color-adjust`) and `size`, and the legacy shorthands `page-break-before`, `page-break-after` and `page-break-inside`. It adds Servo-only `widows` and `orphans`. Nothing lays them out. Stylo's own types already map the legacy shorthands and round integer `calc()`, which a custom-property carrier would have to reimplement.

They match Chromium 158 in inline styles, rules, getComputedStyle and `CSS.supports()`:

- `page-break-before: always` serializes as `break-before: page` in `cssText` and reads `always` through `pageBreakBefore`.
- `break-before` and `break-after` take Chromium's keywords (`avoid-page`, `column`, `avoid-column`, `recto`, `verso`) and reject `always`, which Gecko takes. The keywords depend on the profile (`crate::is_chromium()` in `values/specified/box.rs`).
- `size: A4 portrait` serializes as `a4`, and `size: 10px 10px` keeps both lengths. getComputedStyle reads `""` for `size` and lists neither `size` nor `page` (`serialize.rs`).
- `widows` and `orphans` take integers of at least 1. `calc(0)` computes to `1`, and `calc(1 + 2)` serializes as `calc(3)`.
- getComputedStyle reads `page-break-inside` as `avoid` for `break-inside: avoid-page`, while the declaration serializes as `""`.

The properties live in the column style struct, not Gecko's box and page structs. ComputedValues keeps its 232 bytes, and elements that set none of them share the initial struct. The Firefox profile keeps `widows`, `orphans` and `size` in style rules, which Firefox drops.

`-webkit-column-break-before`, `-webkit-column-break-after` and `-webkit-column-break-inside` stay unsupported.

### Unsupported

Declarations of these properties are dropped: CSSOM does not keep them and getComputedStyle reads "". Each can be carried as above once a suite needs it.

`accent-color`, `animation-range`, `clip-rule`, `color-interpolation`, `color-interpolation-filters`, `column-fill`, `column-rule` and its longhands, `container`, `flood-color`, `flood-opacity`, `font-palette`, `image-orientation`, `lighting-color`, `marker`, `marker-start`, `marker-mid`, `marker-end`, `math-shift`, `offset` and its longhands, `paint-order`, `scroll-timeline` and its longhands, `shape-image-threshold`, `shape-margin`, `shape-outside`, `shape-rendering`, `stop-color`, `text-anchor`, `text-decoration-skip-ink`, `timeline-scope`, `text-wrap` (the shorthand; `text-wrap-mode` is kept), `transform-box`, `vector-effect`, `view-timeline` and its longhands, `-webkit-font-smoothing`, `-webkit-line-clamp`, `-webkit-tap-highlight-color`, `-webkit-text-stroke`, `-webkit-text-stroke-color`.

Values dropped with their declaration though the property is kept:

- `background-clip: text` and `anchor-size()`. `CSS.supports()` answers false for these, where Chromium answers true.
- `display: -webkit-box` and `-webkit-inline-box`, and the `-webkit-box-*` properties, so Tailwind's `line-clamp-*` utilities do not apply.
- `text-wrap-style`, and with it `text-wrap: balance` and `pretty` (Tailwind's `text-balance` and `text-pretty`). `text-wrap: nowrap` and `wrap` work.
- `filter: url(#f)`, alone or in a list. `filter` functions without a URL parse.

### Container lengths

The [local Stylo 0.25 patches](../../vendor/stylo-0.25.0/) enable `cqw`, `cqh`, `cqi`, `cqb`, `cqmin` and `cqmax` in the Servo build. Stylo selects the nearest eligible ancestor per axis, accounts for writing modes and falls back to the small viewport. The `@container` rule remains unsupported.

Layout needs computed styles, so the size hook records queried containers and reads their last untransformed content boxes. A size change after layout restyles the affected subtree. Nested sizes can depend on outer ones, so a flush allows one extra pass per queried container. Documents without queries retain lazy layout. Changes to container type, display or writing mode also recascade descendants.

Size containment accounts for `container-type`, so children sized with `cqh` can't grow their container's auto height. Table boxes are ineligible. Form controls retain intrinsic sizing where Chromium sizes them independently of content. The first layout replaces provisional viewport values without starting transitions. Later resizes can transition from the rendered size.

## `pointer-events`

Stylo's Servo build parses only `auto` and `none`; Chromium accepts the SVG keywords (`visiblePainted`, `all`, ...) on any element. A declaration of an SVG keyword is rewritten to `auto`, which is how Chromium hit-tests them on HTML elements, plus a carrier holding the keyword for getComputedStyle and CSSOM (`carry_pointer_events` in `stylo/mod.rs`).

## Media features

Stylo's Servo build lacks most of Chromium's media features and turns a query that names one into `not all`. In media query lists (`@media`, `@import` and `@custom-media` preludes, CSSOM `mediaText`, `matchMedia`) each such feature is rewritten before Stylo parses it to a `-moz-device-pixel-ratio` query that always or never matches (`stylo/media.rs`). CSSOM and `MediaQueryList.media` still serialize the original text.

- `prefers-reduced-motion`, `prefers-color-scheme` and `forced-colors` follow the window's `settings.device` (`prefersReducedMotion`, `prefersColorScheme`, `forcedColors`). When these settings change, the next style read re-evaluates the media lists that name them in place, keeping the rule objects, as Chromium does. `@custom-media` definitions keep the settings they were parsed with.
- The others have Chromium 158's values on a desktop screen (`FEATURES`): `display-mode: browser`, `scripting: enabled`, `update: fast`, `color: 8`, `color-index: 0`, `monochrome: 0`, `grid: 0`, `color-gamut: srgb`, `dynamic-range: standard`, `overflow-block` and `overflow-inline` `scroll`, `device-posture: continuous`, and one horizontal and vertical viewport segment. Features Chromium lacks too (`inverted-colors`, `prefers-reduced-data`) stay unknown.

Stylo 0.25 evaluates `prefers-contrast` and `prefers-reduced-transparency` directly. Both default to `no-preference`.

`matchMedia` evaluates through the same Stylo media list against the window's device (its viewport, device pixel ratio 1) with `settings.device.mediaType`, so it agrees with the window's sheets.

Limits: the window's sheets always use the `screen` media type, so under `mediaType: "print"` only `matchMedia` and `<style media>`/`<link media>` see `print`. Stylo compares lengths as floats where Chromium rounds to 1/64 px, so `(min-width: 1280.01px)` doesn't match a 1280 px viewport, and it serializes `(min-width: 0)` as `(min-width: 0px)`.

## Page color scheme (`<meta name=color-scheme>`)

As in Chromium, the first `<meta name=color-scheme>` in tree order whose content parses as a `color-scheme` value sets the page's color scheme, which native-dom sets as the Device's color scheme (`StyleEngine::set_page_color_scheme`). With Chromium's default light preference, the page is dark only when the value names `dark` and not `light`. `@media (prefers-color-scheme)` is rewritten like the other media features, so it follows `settings.device.prefersColorScheme`, not the page.

Limits:

- A dark preference doesn't make a `light dark` page dark.
- A meta set through `innerHTML` before any `<meta>` has been connected is missed.
- An element with `color-scheme: light dark` uses the page's scheme, since Stylo can't tell it from `normal`; Chromium uses the light preference.
- Form controls stay light in a dark page: the UA sheet's form-control colors are resolved light values.

## Selectors

- `:host-context()` is not parsed by the `selectors` crate, so rules that use it are dropped.
- Chromium's `:-webkit-autofill` parses through a [local patch](../../vendor/stylo-0.25.0/servo/selector_parser.rs) (the Servo build had only `:autofill`), as its own pseudo-class so it serializes as written. Like `:autofill`, it never matches. Without it, rules using it were dropped and `CSS.supports("selector(:-webkit-autofill)")` was false, which Vuetify reads to recognize autofill.
- `:has()` inside `:host()` is rejected as in Chromium 158: the Chromium profile drops such rules and rejects them in `insertRule()` and `selectorText` (`profile/chromium.rs`). `CSS.supports("selector(:host(:has(a)))")` and `@supports selector()` still answer true.
- `:dir()` is Gecko-only in Stylo's parser, so stylesheet text carries each `:dir(<ident>)` as `:state(--_nd-dir-<ident>)`, matched by the element's directionality (`stylo/dom.rs`, `stylo/dir.rs`). It matches and serializes as in Chromium 158. Gaps:
  - A text or value change under a `dir=auto` element doesn't restyle what `:dir()` matched there.
  - An identifier with an escape (`:dir(r\74l)`) isn't carried, so its rule is dropped.
  - An author `:state(--_nd-dir-rtl)` matches as `:dir(rtl)`.
- Vendor pseudo-elements such as `::-webkit-scrollbar` don't parse, so their rules are dropped.
- `::part()` rules are kept but never match: the `part`/`exportparts` lookups in `stylo/dom.rs` are stubs. Not implemented.
- `:user-valid` and `:user-invalid` parse but never match, since no control records user interaction. Not implemented.
- `::highlight()`, `::spelling-error`, `::grammar-error`, `::view-transition*`, `::checkmark`, `::picker-icon` and `::picker()` don't exist in the Servo build: their rules are dropped and getComputedStyle with them returns an empty declaration. `Highlight` and `CSS.highlights` exist and store highlights, but nothing styles their ranges.

## Chromium arithmetic

Local patches to the [vendored Stylo](../../vendor/stylo-0.25.0/lib.rs) and a [vendored dtoa-short](../../vendor/dtoa-short-0.3.5/src/lib.rs) write numbers as Chromium's `%.6g`, keep percentages to the precision Chromium parses, convert `hsl()` and `hwb()` in f64, and parse `flow-start` and `flow-end`. The Chromium profile turns them on; [browser profiles](browser-profiles.md#numbers-colors-and-alignment-keywords) has the measurements.

## Servo prefs

Stylo's Servo build puts many properties Chromium ships behind Servo prefs, off by default. `init_prefs` (`stylo/mod.rs`) turns on the ones Stylo parses, computes and serializes as Chromium does:

`zoom`, `text-emphasis` and its longhands, `counter-reset`, `counter-increment`, `counter-set`, `writing-mode`, `text-orientation`, `text-overflow`, `hyphens`, `hyphenate-character`, `hyphenate-limit-chars`, `-webkit-text-fill-color`, `text-underline-position`, `text-combine-upright`, `text-autospace`, `text-box` and its longhands, `text-decoration-inset`, `initial-letter`, `scrollbar-color`, `scrollbar-width`, `font-synthesis` and its longhands, `font-size-adjust`, `font-variant-emoji`, the `font-variant-caps` values past `small-caps`, `forced-color-adjust`, `math-depth`, `math-style`, `appearance` (with `-webkit-appearance`), `view-transition-name`, `view-transition-class`, `animation-timeline`, `animation-range-start`, `animation-range-end`, `offset-path`, the `corner-*-shape` properties, `flex-line-count`, alternative text for `content` (`content: "\ea50" / ""`, which keeps a glyph out of the accessible name), and the legacy `word-break: break-word`.

Differences from Chromium that come with them:

- `font-synthesis` sets four longhands where Chromium sets three, since `font-synthesis-position` parses too.
- `appearance: base-select` does not parse.
- After the `/`, `content` takes strings and `attr()`. Chromium also takes `counter()` and `counters()`, so `content: "x" / counter(c)` is invalid in native-dom. A `/` with nothing after it is invalid in both, through a local patch (`values/specified/counters.rs`): Stylo accepted `"x" /`.
- `zoom` has no layout effect without layout; getComputedStyle unzooms lengths as Chromium does, and `Element.currentCSSZoom` is 1 without layout (`layout-precision.md`).

Prefs left off:

- `anchor-positioning`: `stylo_taffy` reaches `unreachable!()` on `anchor()` and `anchor-size()`, so layout would panic.
- `ruby`: Stylo's initial `ruby-position` is `alternate`, which Chromium neither parses nor uses.
- `line-clamp`: Chromium has only `-webkit-line-clamp`.
- `display-grid-lanes`: Chromium has neither `fit-tolerance` nor `display: grid-lanes`.

`CSS.supports()` asks Stylo (`declarations::supports`), so it agrees with what parses and with `@supports`, and carried properties count as supported. Differences: `CSS.supports("not (resize: both)")` is true (a condition that doesn't start with `(` isn't carried), and `@supports font-tech(...)` and `font-format(...)` are false.

## Font metrics and `lh`

There are no font files. `ch`, `ex` and `cap` use the metrics of the Liberation Sans, Serif and Mono faces layout measures with (`stylo/device.rs`), matching Chromium 158 to within float rounding. `monospace` uses Courier New's metrics, where Chromium on Linux uses DejaVu Sans Mono (its `0` is 0.3% wider). `ic` is one em.

`lh` and `rlh` under `line-height: normal` are 0, because Stylo's `Device::calc_line_height` returns 0 for `normal` with no hook; fixing it needs a Stylo patch. A numeric or length `line-height` works.

## UA sheet values Stylo can't express

These Chromium UA values have no Servo-build equivalent and are left out: `display: ruby` and `ruby-text`, MathML's `display: math` and `math-style: compact`, `content-visibility: hidden` inside a closed `<details>` (its children get `display: none` instead; Chromium reports `block`), and `contenteditable`'s `-webkit-line-break: after-white-space`.

## `url()` values

Sheets and style attributes parse with about:blank as their URL data (`declarations::url_data`).

- A fragment-only URL (`clip-path: url(#c)`) computes as `url("#c")`, as in Chromium (`serialize_property` in `stylo/serialize.rs`).
- Other relative URLs compute as written (`url("a.png")`), as in jsdom and happy-dom, where Chromium resolves them against the base URL. Resolving them would put the base URL in the shared-contents cache key (`ContentsCache` in `stylo/sheets.rs`), so documents at different URLs would stop sharing parsed sheets.

## At-rules

- `@container`, `@page`, `@counter-style`, `@font-palette-values`, `@position-try` and `@view-transition` are dropped from stylesheets, so they appear in neither `cssRules` nor the cascade.
- On first rendering or leaving `display: none`, native-dom asks Stylo to cascade matching `@starting-style` rules, including nested declarations. If both styles render, Stylo starts ordinary transitions before styling children. The comparison accounts for blockification of HTML legends. A sheet flag skips this work when no starting rules exist. Pseudo-elements still lack entry transitions, and a starting style can inherit a transitioning ancestor's current value instead of its destination. See [Servo issue 41358](https://github.com/servo/servo/issues/41358).
- `@property` works. `CSS.registerProperty()` isn't implemented.

## CSSOM interfaces

The runtime implements the CSSOM rule, sheet and declaration interfaces, not the CSS Typed OM: `element.attributeStyleMap`, `element.computedStyleMap()`, `CSS.registerProperty()` and the typed value classes (`CSSStyleValue`, `CSSUnitValue`, `CSSKeywordValue`) are missing.

## Web Animations

Stylo has no Web Animations API, so effects from `element.animate()` and `new KeyframeEffect()` are applied in `stylo/effects.rs`, after CSS animations at the same cascade level, as in Chromium's composite order. The runtime keeps the timing (`animations.ts`) and sends each effect's progress before every style or layout read; native-core cascades the keyframes against the element's base style, interpolates and composites them. Effects on `::before`, `::after` and `::marker` are applied after the traversal (`apply_pseudo_web_effects`). `pseudoElement` takes the names Chromium 158 accepts.

Keyframe processing, removal of replaced animations, `persist()`, `commitStyles()`, playback rate updates and `finish()` follow Chromium 158. Transitions compare base values, so a script animation's own values never start or cancel a CSS transition. Differences:

- `getKeyframes()` lists a keyframe's properties in code point order, where Chromium's hash order differs for some sets (`transform` before `opacity`). `commitStyles()` writes declarations by name, last first, which matches Chromium for the common sets.
- Effects on other pseudo-elements (`::first-line`, `::selection`, ...) are not applied.
- An element running both CSS and script animations takes the CSS animations' values into its base style only when its keyframes are next recomputed.

### CSS animations and transitions in `getAnimations()`

`getAnimations()` lists Stylo's CSS animations and transitions as `CSSAnimation` and `CSSTransition` objects (`css_animations.rs`, `animations.ts`), in Chromium's composite order: transitions, CSS animations, script animations. Each keeps its identity while Stylo runs the same animation, and its effect timing is Chromium's.

Once script changes a `CSSAnimation` or `CSSTransition`'s timing, the object owns it, as in Chromium, and native-core holds Stylo's state at that time (`hold_css_animation`). Differences:

- Chromium keeps following `animation-play-state` after a bare seek; here any timing change stops that.
- At a playback rate other than 1, iterations passed fire no `animationiteration`, since Stylo keeps no rate.
- Script-created animations finish on their own host timer, not with the frame.
- A held object of an ended animation that doesn't fill keeps the timing it ended with: an `animation-*` change reaches it once it fills, script plays it, or a drop cancels it.
- An object's state follows style changes at the next listing or animation frame: Chromium's `CSSAnimation` getters such as `playState` update style first. A held object of an ended animation goes idle once a listing finds that `display: none`, its name's removal or the element's removal dropped it.

Frames follow Chromium 158's order. The CSS animation tick runs before `requestAnimationFrame` callbacks, `finished` promises resolve before the frame's events, and the timeline holds one time through a rendering step (`pinDocumentTime`). Reads that flush styles first update Stylo's clock (`syncAnimationClockForFlush`). Stylo and `document.timeline` share a per-document clock that follows `performance.now()` and never moves back, so reinstalling fake timers doesn't freeze animations.

On the real clock, a CSS transition created between rendering steps stays at local time zero until its first frame, as in Chromium 158. Even if a task outlasts the transition and a layout read flushes styles, the first frame still sees the initial sample. `start_pending_transitions` moves the start time and preserves the delay. Transitions created in a frame callback already have a frame to render in. Script-controlled timing takes precedence. With fake timers the transition advances from the style change.

Native-core gives each transition a stable ID. Moving the start preserves the `CSSTransition` object and its promises. A replacement on the same property cancels the old transition and gets a new ID, even at the same timestamp.

`cancel()` on a transition ends it in Stylo as finished, with a `transitioncancel` event, so the restyle doesn't start a new transition to the end value.

#### Animation frames

`requestAnimationFrame` callbacks run on the next macrotask, about 1.7 ms apart, not at Chromium's 60 Hz vsync times. Frames 16.7 ms apart were tried and rejected (t698, branch `wip/perf-2-t698` at `27ecfe5`, against `692735c`):

- Reka UI's suite ran 25.6% slower. Its agent settles each action with two nested frames, and `src/agent/contract.test.ts` went from 116 s to 163 s.
- 18 Vuetify browser-mode tests failed. Their menus open in a frame, and the tests query right after a click. Chromium passes because Playwright waits two frames before each action, which native-dom's browser mode doesn't ([Vitest browser mode](vitest-browser-mode.md#behavior-details)).
- Radix UI's password-toggle selection test failed in 4 of 8 runs.
- The flaky Vuetify carousel test the change targeted failed in 1 of 15 runs without it.

Browsers restyle at every frame; native-dom runs a frame (16 ms after it is scheduled) only where it can change what a page sees:

- A style change gets a frame when the document's CSS may animate: some sheet text, `<style>` text, inline style or CSSOM edit it took mentions `transition` or `animation`. Transitions then start at the next frame and fire their events without a style read.
- While the global timers are fake (`@sinonjs/fake-timers`, as in Vitest), a frame due to a style change with nothing running is on the host's timer, so `vi.getTimerCount()` doesn't count it, as Chromium's frames never run on a fake clock. Frames for running animations, transitions and pending plays stay on the global `setTimeout`, so fake timers drive them.
- Frames continue while transitions or finite animations run only while something observes them: an animation or transition event listener or handler in the document, or `getAnimations()`. React documents are always observed.
- A style read that first pushes sheets that may animate, or a document that becomes observed, gets a frame only if something already needs one.
- A geometry read samples running animations and transitions at the current time, as a computed-style read does (`syncAnimationClockForFlush`). It used to keep the values of the last frame that restyled, so a height read right after a 300 ms animation's `finished` gave 39.95 of 40 px once something had read layout during the animation (t718).

Limits:

- After a synchronous fake-timer advance (`vi.advanceTimersByTime()`), the events of a frame that settled a `finished` promise fire once the test yields, not inside the advance.
- An `ontransitionend`-style content attribute alone doesn't make frames observed, and a `<style>` inserted with `innerHTML` before any style read doesn't mark the document as animating until a read.
- An animation canceled before its `animationstart` fires neither event, as in Chromium.
- A `CSSTransition`'s `effect.getKeyframes()` is empty, where Chromium returns its from and to keyframes.

## Animations in the Servo build

The engine moves CSS animations along the timeline and fires their events (`stylo/engine/animation.rs`). Gaps and how native-dom handles them:

- An ended animation is kept, paused at its end, until `animation-name` or `display: none` drops it, so `animation-fill-mode: forwards` holds and `getAnimations()` lists it. Stylo alone would drop it at the next restyle. Until then native-core lists it while it fills. One that doesn't fill (`getAnimations()` leaves it out) is listed only for the elements of live `CSSAnimation` objects script got, to see the ones that ended since the last listing, and the runtime checks the ended objects it holds by their runs (`styloGoneCssAnimationRuns`) rather than listing them again, which took `element.getAnimations()` from 30 µs to 2.3 ms with 1,000 held and costs 0.1 ms now: when native-core drops it, the runtime cancels its `CSSAnimation`, which goes idle, also when it ended since the last listing, and a restart gets a new object, as in Chromium 159. A stale object's `pause()`, `finish()` or seek doesn't reach the restart: native-core checks the run it was listed with. An object first listed during its delay has no run yet (0), so its restart keeps the old object and its calls reach the new run, where Chromium makes a new object. Shown again after `display: none`, the element and its `::before` and `::after` start their animations over, as in Chromium. Stylo keeps the pseudo-elements' styles of a `display: none` element and would find them unchanged, so a [local patch](../../vendor/stylo-0.25.0/matching.rs) (`process_animations_for_pseudo`) gives them no old style when their element is shown.
- `maybe_start_animations` stops at the first `animation-name` it already runs, so a name added after it doesn't start (before it does). Not fixed: needs a patched Stylo.
- Animations of an element that is or sits inside `display: none` are canceled after the first traversal pass; ones just created there fire no events.
- Style sharing also checks animated `::before`/`::after` and Web Animations effects (`stylo/dom.rs`), which Servo's `has_animations` misses ([Incremental restyle](incremental-restyle.md#decisions)).
- A color that switches color space at the end of a transition (`color(srgb ...)` to `oklab(...)`) doesn't recascade children, which keep the earlier serialization of the same color. Not fixed.
- Zero-duration animations: Stylo skips `animation-duration: 0s`, so no `animationstart` or `animationend` fires and `forwards` doesn't hold the last keyframe. Code that waits for `animationend` after setting `0s` waits forever. Not implemented.
- `transition-behavior: allow-discrete` has no effect: `display: block` to `none` applies at once with no transition events.
- `display` in keyframes is ignored, in `@keyframes` and script animations.
- The [local animation patch](../../vendor/stylo-0.25.0/servo/animation.rs) lets Stylo check whether two computed custom property values interpolate. A number registered with `@property` can transition. Universal syntax and incompatible components remain discrete. The script API `CSS.registerProperty` is missing.
- A later animation's implicit `from` or `to` keyframe takes the base style, not an earlier animation's value of the same property (`animation: a 10s, b 10s` on `width`: 52px against Chromium's 60px).
- Changing `animation-duration` of a paused animation keeps its progress, where Chromium keeps its current time.
- `@keyframes` and `keyText` edits reach running animations without restarting them, as in Chromium.

## CSSOM serialization

Where Chromium and Stylo serialize a declaration block differently, native-dom follows Chromium (`stylo/profile/chromium.rs`, `stylo/declarations.rs`):

- Important declarations go after normal ones, except for two declarations of different properties, as in Chromium's parser. Chromium's `cssText` setter also reorders that case; native-dom doesn't.
- A shorthand set through an inline style lists its longhands in Chromium's order (`chromium_longhand_rank`). Stylesheet rules keep Stylo's order, and `font-stretch` is listed as `font-width`.
- Inline styles record what the source gave, as Chromium's serialization needs: omitted longhands read `initial`, `transform-origin` drops an omitted zero z offset, `scale(1, 1)` keeps its second argument, and unitless SVG lengths stay unitless. Stylesheet rules don't record the source: they read initial values (`none`), keep Stylo's forms, and always drop a zero `transform-origin` z offset.
- Quoted family names that read as something else unquoted (generic families, CSS-wide keywords, `default`) stay quoted; other one-identifier names lose their quotes.

## Differences from jsdom and happy-dom

- An element outside a document or shadow tree has no computed style: every property reads "" and `length` is 0, as in Chromium.
- CSSOM serializes as Chromium does (shorthands folded, colors as `rgb()`, lengths with units), so snapshots recorded under happy-dom or jsdom can differ.

## Style adjustments

Chromium computes a textarea's `overflow: visible` as `auto` on each axis. Stylo doesn't, so getComputedStyle applies it (`textarea_overflow` in `stylo/mod.rs`), and layout gives a textarea a scrollbar for `visible` as for `auto`.
