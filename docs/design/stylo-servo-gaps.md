# Stylo's Servo build: gaps and workarounds

native-dom computes styles and parses CSSOM with Stylo built for Servo (the
`servo` feature of the `stylo` crate). Some CSS that Chromium supports exists in
Stylo only for Gecko, Firefox's engine, and the Servo build drops it. This note
lists those gaps and what native-dom does about each. There is no TypeScript
fallback: what Stylo drops is either carried in Rust or unsupported.

Decision D4 of the 2026-12-03 audit: zero-duration CSS animations, the
`maybe_start_animations` list bug, `:user-valid`/`:user-invalid` and `::part()`
are recorded here and not implemented for now: each needs a medium-sized change
or a patched Stylo.

## Gecko-only properties

Stylo implements these properties only when built for Gecko, so the Servo build
drops their declarations from inline styles and stylesheets.

### Carried in Rust

The properties real test suites read are carried in custom properties
(`stylo/carried.rs`). A declaration of `name` is rewritten to `--_nd-name` before
Stylo parses it, and serialization turns it back. Each carrier is registered with
`@property` in the UA sheet, so it inherits the way the real property does and
Stylo computes its value (`1em` becomes pixels). getComputedStyle reports
Chromium's initial value when nothing declares the property.

| Property                                                    | Read by                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| `scrollbar-gutter`                                          | floating-ui's `getViewportRect`                                             |
| `content-visibility`                                        | axe-core's hidden-element check                                             |
| `-webkit-text-stroke-width`                                 | axe-core's color-contrast check                                             |
| `scroll-margin`, `scroll-margin-top/right/bottom/left`      | nuxt-ui's chat scrolling, declared through Tailwind                         |
| `scroll-padding`, `scroll-padding-top/right/bottom/left`    | nuxt-ui's chat scrolling, reka-ui's Drawer                                  |
| the logical `scroll-margin-*` and `scroll-padding-*` sides  | no suite measured; Chromium parity from a CSS audit                         |
| `resize`                                                    | element-plus's Input (inline style read back)                               |
| `scroll-snap-type`, `scroll-snap-align`, `scroll-snap-stop` | reka-ui's Carousel (inline styles read back)                                |
| `overflow-anchor`                                           | reka-ui's Drawer (saved and restored inline)                                |
| `field-sizing`                                              | Vuetify's VTextarea auto-grow (layout sizes text controls to their content) |
| `contain-intrinsic-size` and its four longhands             | Mattermost's SizeAwareImage placeholders (inline style read back)           |
| `stop-opacity`                                              | Preact's SVG tests (inline style read back)                                 |

The list came from instrumenting the realworld suites (nuxt-ui, reka-ui-core,
element-plus, tldraw, TanStack Query): these were the only Gecko-only
properties they read or declared. Carrying another property takes an entry in
`CARRIED` (and in `SHORTHANDS` for a box shorthand) with its `@property` syntax,
whether it inherits, and its initial value.

The logical sides (`scroll-margin-block-start`, `scroll-padding-inline`, …) map
to the physical ones by the element's writing mode, and the later declaration in
the cascade wins, as in Chromium. Their carriers can't share a cascade slot with
the physical ones, so a hidden carrier per pair of a physical and a logical side
records which was declared later: a logical declaration sets `l` in its four
pairs, a physical one resets its four, and getComputedStyle reads the pair of a
side and the logical side its writing mode maps to it. CSSOM hides the pairs.

A carried declaration is matched by name in any case (`RESIZE: both`), its
`!important` may be spelled `! important` or with comments, and its value is kept
as Chromium serializes it: keywords lowercased and comments dropped, lengths
through a longhand of the same grammar (`0` as `0px`, `calc(1px + 2px)` as
`calc(3px)`, `+.5em` as `0.5em`). A custom property's value is never rewritten,
braces included. Serialization folds the four sides of `scroll-margin` and
`scroll-padding` (and the two of each axis and of `contain-intrinsic-size`) into
the shorthand wherever they sit in the block, as CSSOM folds a shorthand.

Limits of carrying: a CSS-wide keyword on a logical side inherits the parent's
logical carrier, not the parent's mapped physical side; a shorthand with more
than one `var()` (`scroll-margin: var(--a) var(--b)`) gives every side the whole
value, so each side computes to its initial value and a longhand reads the
shorthand's text, where Chromium substitutes per side and reads the longhands as
""; `contain-intrinsic-*` carriers have the universal syntax (`auto 10px` is two
components), so getComputedStyle reports `1em` and `calc(3px)` as specified
rather than in pixels, and the logical `contain-intrinsic-block-size` and
`-inline-size` don't map onto `width` and `height`; and `scrollbar-gutter`,
`scroll-snap-type` and `scroll-snap-align` take any value, since their
multi-keyword forms have no `@property` syntax.

### Unsupported

Declarations of these properties are dropped: CSSOM does not keep them and
getComputedStyle reads "". Each can be carried as above once a suite needs it.

`accent-color`, `animation-range`, `break-after`, `break-before`, `break-inside`,
`clip-rule`, `color-interpolation`, `color-interpolation-filters`, `column-fill`,
`column-rule` and its longhands, `container`, `flood-color`, `flood-opacity`, `font-palette`,
`image-orientation`, `lighting-color`, `marker`, `marker-start`, `marker-mid`,
`marker-end`, `math-shift`, `offset` and its longhands,
`page`, `page-break-after`, `page-break-before`, `page-break-inside`,
`paint-order`, `print-color-adjust`, `scroll-timeline` and its longhands,
`shape-image-threshold`,
`shape-margin`, `shape-outside`, `shape-rendering`, `stop-color`,
`text-anchor`, `text-decoration-skip-ink`, `timeline-scope`,
`text-wrap` (the shorthand; `text-wrap-mode` is kept), `transform-box`,
`vector-effect`, `view-timeline` and its longhands, `-webkit-font-smoothing`,
`-webkit-line-clamp`, `-webkit-tap-highlight-color`, `-webkit-text-stroke`,
`-webkit-text-stroke-color`.

Some values are dropped with their declaration though the property is kept:
`background-clip: text` and `anchor-size()`. `CSS.supports()` answers false for
both, where Chromium answers true.

The legacy flexbox values `display: -webkit-box` and `-webkit-inline-box`, and
the `-webkit-box-*` properties, are dropped too, so Tailwind's `line-clamp-*`
utilities do not apply.

Declarations the Servo build doesn't parse, and drops:

- `text-wrap-style`, and with it `text-wrap: balance` and `text-wrap: pretty`
  (Tailwind's `text-balance` and `text-pretty`). `text-wrap-mode` parses, so
  `text-wrap: nowrap` and `wrap` work.
- `filter: url(#f)`, alone or in a list (`url(#f) blur(1px)`). `filter`
  functions without a URL parse.

### Container lengths

Stylo 0.25 gates the six container units on Gecko in
`values/specified/length.rs`. The local Servo patch enables them and only
calls the size hook for size containers. Stylo chooses ancestors per axis,
accounts for writing modes and falls back to the small viewport. This does
not enable `@container` rules.

Layout depends on computed styles, so the size hook records the queried
ancestors and reads their last untransformed content boxes. After layout,
a changed size restyles that subtree. Nested sizes can depend on outer ones,
so a flush allows one extra pass per queried container. Documents without a
query keep lazy layout. The existing layout size-containment step also
accounts for `container-type`, keeping an auto height from growing with
children that use `cqh`. Servo recascades descendants on changes of container
type, display and writing mode because it lacks Gecko’s container update step.

Initial styles calculated before layout are provisional. When a container
restyle revisits a new element that specifies transitions, it must not
transition from the viewport fallback. Subsequent resizes can transition
from the rendered size. Table boxes are ineligible for size containment.
Form controls keep their intrinsic dimensions where Chromium sizes them
independently of content.

## `pointer-events`

Stylo's Servo build parses only `auto` and `none`. Chromium accepts the SVG
keywords (`visiblePainted`, `all`, …) on any element. A declaration of an SVG
keyword is rewritten to `auto` (how Chromium hit-tests them on HTML elements)
plus a carrier holding the keyword, which getComputedStyle and CSSOM report
(`carry_pointer_events` in `stylo/mod.rs`, run by the same scan as the carried
properties). `auto` and the CSS-wide keywords set the carrier too, so they
override an inherited SVG keyword. `none`, the most common value, has no carrier:
readers take Stylo's `none` over the carrier, so a block holding it pays no
second declaration. In a supports condition an SVG keyword holds, as in
Chromium.

## Media features

Stylo's Servo build lacks most of the media features Chromium has and turns a
query that names one into `not all`. Inside media query lists (the preludes of
`@media`, `@import` and `@custom-media`, CSSOM `mediaText`, and `matchMedia`),
each of these features is rewritten before Stylo parses it, to a
`-moz-device-pixel-ratio` query that always or never matches, as the feature does
here (`stylo/media.rs`). Its value indexes the original text, so CSSOM and
`MediaQueryList.media` serialize the feature as Chromium does. Text outside those
lists (custom property values, strings, selectors) is never rewritten.

- `prefers-reduced-motion`, `prefers-color-scheme` and `forced-colors` follow the
  window's `settings.device` (`prefersReducedMotion`, `prefersColorScheme`,
  `forcedColors`). A sheet reads them when it is parsed; when they change, the
  next style read sets the media lists that name them again in place, from their
  text (`@media` and `@import` rules, imported sheets included), as Vuetify's tests
  need when they switch to reduced motion after the styles loaded. The rule
  objects stay in their sheets, as in Chromium, where a media environment change
  re-evaluates the queries: JSS and MUI v4 `makeStyles` keep editing rules they
  hold. `@custom-media` definitions keep the settings they were parsed with.
- The others have the values of Chromium 158 on a desktop screen (labeled
  Chromium in `FEATURES`, for a Firefox profile): `display-mode: browser`,
  `scripting: enabled`, `update: fast`, `color: 8`, `color-index: 0`,
  `monochrome: 0`, `grid: 0`, `color-gamut: srgb`, `dynamic-range: standard`,
  `overflow-block` and `overflow-inline` `scroll`, `device-posture: continuous`,
  and one horizontal and vertical viewport segment. Features Chromium lacks too
  (`inverted-colors`, `prefers-reduced-data`) stay unknown.

Stylo 0.25 evaluates `prefers-contrast` and `prefers-reduced-transparency`
directly. Both default to `no-preference`. The engine still rewrites
`prefers-reduced-motion` to follow the window settings above.

`matchMedia` evaluates through the same Stylo media list, against the device the
window's sheets are styled for (its viewport, device pixel ratio 1), with the
window's `settings.device.mediaType`, so it and the window's sheets agree. A
`MediaQueryList` evaluates again only when the viewport or the device settings
change.

Limits: the window's sheets always use the `screen` media type, so under
`mediaType: "print"` only `matchMedia` and `<style media>`/`<link media>` see
`print`. Stylo compares lengths as floats where Chromium rounds to its 1/64 px
layout unit, so `(min-width: 1280.01px)` doesn't match a 1280 px viewport, and it
serializes `(min-width: 0)` as `(min-width: 0px)`.

## Page color scheme (`<meta name=color-scheme>`)

Stylo's Servo build resolves `color-scheme: normal`, and the system colors
(`CanvasText`, `Canvas`, …) of elements that use it, from the device's
`prefers-color-scheme` value. It has no separate page color scheme. As in
Chromium, the content of the first `<meta name=color-scheme>` in tree order that
parses as a `color-scheme` value gives the page's color scheme. It is set as the
Device's color scheme (`StyleEngine::set_page_color_scheme`), which restyles the
document when it changes. With Chromium's default light preference, the page is
dark only when the value names `dark` and not `light`. The runtime rechecks the
meta elements on each mutation once a `<meta>` has been connected
(`Document#syncPageColorScheme`). A meta set through `innerHTML` before any
`<meta>` has been connected is missed, the same limit as content-language.

To keep `@media (prefers-color-scheme)` off the Device, media query lists rewrite
it like the other media features above, following
`settings.device.prefersColorScheme`. The page's color scheme follows only the
meta elements: a dark preference doesn't make a `light dark` page dark yet.

Limits:

- An element whose `color-scheme` is `light dark` also uses the page's scheme.
  Stylo can't tell it apart from `normal`, so in a dark page it is dark, where
  Chromium uses the light preference.
- The UA sheet's form-control colors are light values resolved in advance, so
  form controls stay light in a dark page.

## Selectors

- `:host-context()` is not parsed by the `selectors` crate, so rules that use it
  are dropped. It is unsupported until there is a Rust implementation.
- `:has()` inside `:host()` (`:host(:has(.c))`) parses in Stylo, which matched it
  on a full restyle and never invalidated it. Chromium 158 rejects it, so the
  Chromium profile drops such rules when a sheet parses and rejects them in
  `insertRule()` and `selectorText` (`profile/chromium.rs`, `rejects_selectors`).
  `CSS.supports("selector(:host(:has(a)))")` and `@supports selector()` still
  answer from Stylo (true).
- `:dir()` is Gecko-only in Stylo's parser. Stylesheet text carries each
  `:dir(<ident>)` in the custom state `:state(--_nd-dir-<ident>)` before Stylo
  parses it, `stylo/dom.rs` matches that state with the element's directionality
  (the same code as `matches()`), and CSSOM serialization turns it back
  (`stylo/dir.rs`). As in Chromium 158, the identifier matches ignoring case,
  serializes as written, and an unknown one matches nothing. No snapshot records
  a direction, so a `dir` change (or an `<input>`'s `type`) restyles the
  element's parent's subtree, or the document when a sheet uses `:has()`. Gaps: a
  text or value change under a `dir=auto` element doesn't restyle what `:dir()`
  matched there (Chromium does); an identifier with an escape (`:dir(r\74l)`)
  isn't carried, so its rule is dropped; and the state names `--_nd-dir-*` are
  reserved: an author `:state(--_nd-dir-rtl)` matches as `:dir(rtl)`.
- Vendor pseudo-elements such as `::-webkit-scrollbar` do not parse, so their
  rules are dropped (Chromium keeps them; they only style scrollbars).
- `::part()` parses and its rules are kept, but never match: native-core's
  `is_part`, `imported_part` and the `part`/`exportparts` lookups are stubs
  (`stylo/dom.rs`), and the runtime doesn't track either attribute. Chromium
  styles the exposed parts. Recorded, not implemented (decision D4 of the
  2026-12-03 audit).
- `:user-valid` and `:user-invalid` parse but never match, in stylesheets and in
  `matches()`: no control records that the user interacted with it, so even
  after a failed `requestSubmit()` neither matches, where Chromium matches
  `:user-invalid` on the empty required controls and `:user-valid` on the
  filled ones. Recorded, not implemented (D4).
- Stylo's Servo build has no `::highlight()`, `::spelling-error`,
  `::grammar-error`, `::view-transition*`, `::checkmark`, `::picker-icon` or
  `::picker()`, so their rules are dropped and getComputedStyle with them returns
  an empty declaration, where Chromium resolves their styles.

## Servo prefs

Stylo's Servo build puts many properties Chromium ships behind Servo prefs, off by
default. `init_prefs` (`stylo/mod.rs`) turns on the ones whose properties Stylo
parses, computes and serializes as Chromium does (checked against Chromium's
`getComputedStyle` and `CSS.supports`):

`zoom`, `text-emphasis` and its longhands, `counter-reset`, `counter-increment`,
`counter-set`, `writing-mode`, `text-orientation`, `text-overflow`, `hyphens`,
`hyphenate-character`, `hyphenate-limit-chars`, `-webkit-text-fill-color`,
`text-underline-position`, `text-combine-upright`, `text-autospace`, `text-box`
and its longhands, `text-decoration-inset`, `initial-letter`, `scrollbar-color`,
`scrollbar-width`, `font-synthesis` and its longhands, `font-size-adjust`,
`font-variant-emoji`, the `font-variant-caps` values past `small-caps`,
`forced-color-adjust`, `math-depth`, `math-style`,
`appearance` (with `-webkit-appearance`), `view-transition-name`,
`view-transition-class`, `animation-timeline`, `animation-range-start`,
`animation-range-end`, `offset-path`, the `corner-*-shape` properties and
`flex-line-count`.

Differences from Chromium that come with them:

- `font-synthesis-position` parses too (Chromium lacks it), so `font-synthesis`
  sets four longhands where Chromium sets three.
- `appearance: base-select` does not parse.
- `zoom` has no layout effect without layout. Stylo computes lengths zoomed and
  getComputedStyle unzooms them, as Chromium does; `line-height` and the
  `transform` matrix are unzoomed in `serialize_property`, which Stylo's Servo
  build skips for them. `Element.currentCSSZoom` reads layout's effective zoom,
  and 1 without layout (`layout-precision.md`).

Prefs left off:

- `anchor-positioning`: `stylo_taffy` reaches `unreachable!()` on `anchor()` and
  `anchor-size()` values, so layout would panic.
- `ruby`: Stylo's initial `ruby-position` is `alternate`, which Chromium neither
  parses nor uses (its initial value is `over`).
- `line-clamp`: Chromium has only `-webkit-line-clamp`, not the unprefixed
  property.
- `display-grid-lanes` (`fit-tolerance`, `display: grid-lanes`): Chromium has
  neither.

`CSS.supports()` asks Stylo (`declarations::supports`), so it agrees with what
parses and with `@supports`. Carried properties are supported in the
two-argument form, in a bare declaration and in a parenthesized condition, in
`CSS.supports()` and in `@supports` rules. A condition that doesn't start with
`(` isn't carried, so `CSS.supports("not (resize: both)")` is true (Chromium:
false). `@supports font-tech(…)` and `font-format(…)` are false, where Chromium
supports the common ones.

## Font metrics and `lh`

There are no font files. The `Device`'s font metrics come from the face a
`font-family` list resolves to (`stylo/device.rs`, the same faces layout measures
text with): the advance of `0`, the x-height and the cap height of Liberation
Sans, Serif and Mono, at the font size truncated to 1/64 px as FreeType does, so
`ch`, `ex` and `cap` match Chromium 158 to within float rounding. Chromium on
Linux resolves the generic `monospace` to DejaVu Sans Mono, whose `0` is 0.3%
wider than Courier New's; both here use Courier New's metrics, as layout does.
`ic` is one em.

`lh` and `rlh` under `line-height: normal` are 0: Stylo's
`Device::calc_line_height` returns 0 for `normal` (an upstream TODO) and has no
hook, so fixing it needs a Stylo patch. A numeric or length `line-height` works.

## UA sheet values Stylo can't express

The UA sheet parses with no errors (`ua_sheet_parses_without_errors`). These
Chromium UA values have no Servo-build equivalent and are left out: `display:
ruby` and `ruby-text`, MathML's `display: math` and `math-style: compact`,
`content-visibility: hidden` inside a closed `<details>` (the children get
`display: none` instead, so layout hides them; Chromium reports `block`), and
the `-webkit-line-break: after-white-space` a `contenteditable` hint sets.

## `word-break: break-word`

Stylo parses the legacy `word-break: break-word` only behind
`layout.css.word-break.break-word.enabled`, which Gecko turns on and the Servo
build leaves off, so the declaration was dropped from inline styles and
stylesheets. `init_prefs` (`stylo/mod.rs`) enables it: as in Chromium, it
serializes and computes as `break-word`. Lexical compares editor `outerHTML`
that carries it in a `style` attribute.

## `url()` values

Every sheet and style attribute parses with about:blank as its URL data
(`declarations::url_data`), and the Servo build computes a `url()` by resolving
it against that URL, keeping no copy of the text.

- A fragment-only URL (`clip-path: url(#c)`) would compute as
  `url("about:blank#c")`. `serialize_property` (`stylo/serialize.rs`) writes it
  back as `url("#c")`, as Chromium and Firefox report a local URL, so jest-dom's
  `toHaveStyle` finds the computed value equal to the specified one. A value
  written as `url(about:blank#c)` comes back as `url("#c")` too.
- Other relative URLs can't resolve against about:blank and compute as written
  (`url("a.png")`), where Chromium resolves them against the document's base URL
  (`url("http://localhost:3000/a.png")`). jsdom and happy-dom also keep them as
  written. Kept (decision D5 of the 2026-12-03 audit): resolving them would make
  the base URL part of the URL data and of the shared-contents cache key
  (`ContentsCache` in `stylo/sheets.rs`), so documents at different URLs would
  stop sharing parsed sheets.

## At-rules

- `@container` and `@page` are parsed only by Stylo's Gecko build
  (`cfg(feature = "gecko")` in its rule parser). Their rules are dropped from
  stylesheets, so they appear in neither `cssRules` nor the cascade.
- `@counter-style`, `@font-palette-values`, `@position-try` and
  `@view-transition` are dropped the same way; Chromium keeps them in
  `cssRules`.
- Stylo's Servo build parses `@starting-style` but skips transition creation
  without a rendered before-change style. For an element's first style or
  a change from `display: none`, native-dom asks Stylo to cascade matching
  starting rules, including nested declarations. If both styles are rendered,
  the traversal passes the starting values to Stylo's ordinary transition
  machinery before styling children. A stylesheet flag keeps this work off
  pages without starting rules. For HTML legends the comparison accounts for
  display blockification, which Servo omits. This leaves the ordinary computed
  display of an inline legend unchanged. Pseudo-elements still lack entry
  transitions. A starting style that inherits from a transitioning ancestor
  can use its current value instead of its destination value. Revisit the
  traversal workaround when [Servo supports starting styles](https://github.com/servo/servo/issues/41358).
- `@property` is enabled (`layout.css.properties-and-values.enabled`), as in
  Chromium. `CSS.registerProperty()` isn't implemented.

## CSSOM interfaces

The runtime implements the CSSOM rule, sheet and declaration interfaces, not the
CSS Typed OM: `element.attributeStyleMap`, `element.computedStyleMap()` and
`CSS.registerProperty()` are missing, and no API returns the typed value classes
(`CSSStyleValue`, `CSSUnitValue`, `CSSKeywordValue`).

## Web Animations

Stylo runs CSS animations and transitions itself, but it has no Web Animations
API and keeps the keyframe machinery of its animations private. Effects created
by `element.animate()` and `new KeyframeEffect()` are applied in
`stylo/effects.rs`, at the same cascade level as CSS animations and after
them (Chromium's composite order puts script animations after CSS ones). The
runtime keeps the timing (`animations.ts`). Before each style or layout read
it sends every effect in effect with its directed progress. native-core then
does the rest:

- It cascades each keyframe's declarations against the element's base style,
  which is its style without these effects. This is how Servo computes a CSS
  animation's keyframes.
- It interpolates the keyframes at the progress, composites the effects in
  order, and gives the element the result through `TElement::animation_rule`.

A keyframe's values depend on the base style, which the traversal computes.
So when an element's rules or its parent's style changed, the flush computes
its keyframes again after the traversal and restyles the element once more.

Stylo cascades pseudo-elements without the element's animation rule, so effects
on `::before`, `::after` and `::marker` take another path (t209): after the
traversals, native-core computes their keyframes against the pseudo-element's
style and sets the values on that computed style (`apply_pseudo_web_effects`);
the eager ones (`::before`, `::after`) replace the style the traversal stored,
and `::marker`, which Stylo styles when read, is read from there. A
pseudo-element without a box (no `content`) has nothing to animate, as in
Chromium. `pseudoElement` takes the names Chromium 158 accepts, lowercased, and
the legacy one-colon form of `:before`, `:after`, `:first-letter` and
`:first-line`; anything else throws `SyntaxError`.

The rest follows Chromium 158 (t337):

- Keyframes go through the spec's "process a keyframes argument": the
  property-indexed form spaces each property's values on its own and takes
  `offset`, `easing` and `composite` lists (easings and composites repeat);
  members name properties by their CSSOM names (`marginTop`, `cssFloat`,
  `--x`) and values are parsed and serialized by Stylo (`ScriptAnimationHost`
  in `rendering.ts`), dropping invalid ones. Bad offsets, easings, composite
  operations and timing members throw `TypeError`. Within a keyframe a longhand
  wins over its shorthand whatever the member order. `getKeyframes()` lists a
  keyframe's properties in code point order; Chromium lists them in its own
  hash order, which differs for some sets (`transform` before `opacity`).
- Transitions compare base values: a script animation's own value changes
  never start, cancel or end a CSS transition of the property
  (`apply_effect_values` gives the element's current style the effects' new
  values before the restyle that takes it as the before-change style). A base
  value that changes still transitions.
- The "remove replaced animations" step removes a finished, filling script
  animation each of whose longhands a later one of the same target and
  pseudo-element also animates: its effect stops applying, `getAnimations()`
  stops listing it, and it fires `remove`. It runs when a finish timer ends an
  animation, before the `finished` reactions (the frame's step), and in a task
  after `finish()` or a seek to the end, as the next frame would. `persist()`
  keeps an animation, and restores a removed one.
- `commitStyles()` sends native-core the effect stack up to the animation (its
  own effect included when removed), flushes, and writes the values of the
  effect's longhands to the inline style in one attribute change; a property it
  doesn't animate at that time commits its computed value. Chromium writes the
  declarations in its hash order; these go by name, last first, which matches
  it for the common sets (`width` before `opacity`, `transform` before
  `opacity`).
- Playback rate updates (`updatePlaybackRate()`, `reverse()`) wait for the
  pending play, as do Chromium's; `finish()` resolves `finished` before it
  returns; `finish`, `cancel` and `remove` events are trusted.
- The effect list native-core gets is resent only when an animation, an effect,
  the tree, the timeline time or the engine changed (`syncWebAnimations`), and
  travels in one reused `Float64Array`. Outside rendering steps the timeline
  follows the clock (by milliseconds within a task), so a loop of style reads
  with many running animations still restyles them about once a millisecond.

Limits:

- Effects on other pseudo-elements (`::first-line`, `::selection`, ...) are not
  applied.
- An element that runs both CSS animations and script animations takes the CSS
  animations' values into its base style only when its keyframes are next
  recomputed.

### CSS animations and transitions in `getAnimations()`

`getAnimations()` lists the CSS animations and transitions Stylo runs as
`CSSAnimation` and `CSSTransition` objects (`css_animations.rs`,
`animations.ts`), in Chromium's composite order: transitions, then CSS
animations, then script animations. Listing restyles at the current time, as
browsers update style for it. An object keeps its identity while Stylo runs the
same animation (an element's animation of that name, or its transition of that
property with that start time), and takes Stylo's times at each listing and
animation frame: a new one is pending until the next frame, `animation-play-state:
paused` pauses it, and it finishes or is canceled when Stylo ends or drops it.
Its effect's timing is Chromium's: a transition fills `backwards` with the
transition's timing function as its easing, and an animation's easing is
`linear` (`animation-timing-function` applies per keyframe).

Script's timing reaches Stylo (t209): once script plays, pauses, reverses, seeks
or sets the playback rate or start time of a `CSSAnimation` or `CSSTransition`,
the object owns its timing, as in Chromium after `play()` or `pause()` (Chromium
keeps following `animation-play-state` after a bare seek; here any timing change
stops that). The runtime gives native-core its local time, the timeline time it
was at, and its effective rate (0 while paused or pending), and native-core
holds the animation or transition there (`hold_css_animation`,
`css_animations.rs`): before every tick and after the first traversal pass it
moves Stylo's state to that time, paused (`Paused`) or running from it. Stylo
keeps no playback rate, so at a rate other than 1 the state moves at each flush,
and the iterations passed that way fire no `animationiteration`. Moving
forwards at its own pace, Stylo's ticks fire its events: an animation or
transition script plays to its end fires `animationend` or `transitionend`. A
held transition moves its start, so native-core records its original creation
time per property. A play or pause of one of these objects completes at the
next animation frame, as in browsers, not on the host's timer that other
animations use. An object first listed after its animation started (before the
document's last frame) runs from its start rather than pending.

A frame fires the `finish` events of the CSS animations and transitions it ends
after its CSS events, and at one time transitions' events before animations', as
Chromium 158 does. Chromium resolves the `finished` promises of the animations a
frame ends (CSS and script-created alike) before those events, then runs a
microtask checkpoint, so their reactions run before any event of the frame (checked
in Playwright's Chromium 158). When a frame here settles a `finished` promise that
script has read, the frame's events, `finish` events and `requestAnimationFrame`
callbacks follow a microtask checkpoint (`afterMicrotaskCheckpoint`: a Node tick
queued from a microtask, which runs before any other task); otherwise they run in
the frame's task, as nothing can tell. Base UI's `useAnimationsFinished` relies on
this: a parent that waits for several elements' `finished` promises commits once,
before the events. Script-created animations still finish on their own host timer,
not with the frame.

A window's animation frame runs the CSS animation tick before its callbacks, as
the rendering update's "update animations and send events" step does, so events
and pending plays settle in the frame that `requestAnimationFrame` waits for.

Chromium 158 updates style after a frame's callbacks (and their microtasks), so the
transitions and animations that the frame's style update starts or cancels fire their
events in the next frame's step, before its callbacks. A change made in a task fires
them one frame later than a change a style read applies, or a focus move makes
(Chromium updates style after `focus()`, `blur()` or a press moves focus, and their
events). Here the tick restyles before the callbacks, so
the events that its restyle finds wait in native-core for the next frame
(`StyleEngine::tick_frame`); its timeline step's events (a start after a delay, an
iteration, an end) and those that style reads found since the last frame are due now.
A window's frame then updates styles after its callbacks when a style change waits
(`updateFrameStyle`), and a focus move updates them when the document may animate, as a
style read does. Under fake timers, the frame after a host-timer frame whose restyle found
events is a host-timer frame too, and a frame that nothing observes drops them.

As in Chromium 158, a rendering step holds the document timeline at one time (the
`requestAnimationFrame` timestamp) through the CSS animation tick, its events, every
animation frame callback and the observer steps, however long they run
(`pinDocumentTime`, released when the step ends or, failing that, at the next host
task): animations that several callbacks of one frame start all start pending at that
time, so they end in the same frame. Outside a rendering step the timeline follows the
clock, keeping one time per microtask checkpoint while the clock moves less than 1 ms.
Every read that flushes styles sets Stylo's clock to that time first: computed-style
reads, `getAnimations()`, and, in a document whose CSS may animate, layout reads
(`getBoundingClientRect()`, `offsetWidth`, `elementFromPoint()`, used values) once
styles changed since a layout read last set it (`syncAnimationClockForFlush`). A
transition or animation a read creates uses the current time. A stale timestamp
could list it as finished while it runs (t232 cause A). A layout read with styles
unchanged leaves the clock where frames and style reads put it.

In Chromium 158 a CSS transition created between rendering steps stays at local
time zero until the first frame presents it. Even a task longer than the entire
transition must leave that first sample available to a frame callback. On the
real clock, `start_pending_transitions` moves the start of transitions whose
`transitionrun` is still queued and whose creation time is after the last
presented frame. This also covers a layout flush before the frame. The delay
still applies. Transitions started in a frame callback already had that frame
to render. Script-controlled timing takes precedence. Native-core assigns a stable
ID to each listed transition and discards it when Stylo starts a replacement
on the same property, even at the same timestamp. Moving a start preserves
the existing object and promises. Replacing the transition cancels them.
Fake timers continue to advance from the style change.

Stylo's clock and `document.timeline` share one per-document monotonic clock,
which advances with the window's `performance.now()` but never moves back: a
test that reinstalls fake timers resets their clock, and Stylo's animations
would otherwise freeze until it caught up. Frames for running animations and
transitions run on the global `setTimeout` (see "Animation frames" for frames
due to a style change), so a frame scheduled on fake timers that a test then
removes never fires; a frame a pending object or `finish()`/`cancel()` needs is
scheduled again on the current `setTimeout` (other frames aren't, so a test
counting timers doesn't see an extra one).

#### Animation frames

Browsers restyle at every frame; native-dom runs a frame (16 ms after it is
scheduled) only where it can change what a page sees (decision D3 of the
2026-12-03 audit, t258; t271 proposal 3; frames off fake timers, t442):

- A style-relevant change, or a CSSOM change to a sheet the document uses, gets a
  frame when the document's CSS may animate: some style sheet text, `<style>`
  text, inline style write or CSSOM edit it took mentions `transition` or
  `animation` (a JavaScript flag per document, set by the text; sheets the hooks
  miss, such as a `<style>` inserted inside a subtree, set it when a style read
  pushes them). So transitions start at the frame after the change and fire
  their events without a style read. When the flag is first set in a document
  never styled, its elements are styled at once, as a browser had styled them in
  an earlier frame, so a transition set in the task that changes the property
  runs.
- Chromium's rendering frames never run on a test's fake clock, so while the
  global timers are fake (`@sinonjs/fake-timers`, as Vitest's, marks them), a
  frame due to a style change while no animation or transition runs is on the
  host's own timer: `vi.getTimerCount()` doesn't count it
  and `vi.advanceTimersToNextTimer()` doesn't fire it (Element Web's
  `useLatestResult` tests render, then advance to their own timer). Frames for
  running animations and transitions stay on the global `setTimeout`, so fake
  timers drive them: those that frame starts, those a style read started before
  it (the read moves the frame to the global timers), and pending plays. A
  transition that a change alone starts, with no read, under fake timers starts
  at that real-time frame instead, at the fake clock's time.
- Frames continue while transitions or finite animations run only while
  something can see them: an animation or transition event listener or handler
  in the document (on its nodes or window), or `getAnimations()`. Elsewhere a
  computed style read restyles at the current time, which is all it would see.
  React registers listeners for these events on its root, so React documents are
  always observed.
- A style read that first pushes sheets that may animate, or a document that
  becomes observed, gets a frame only if something already needs one: no timer
  while nothing runs (`vi.getTimerCount()`).
- A frame can end transitions and animations without a mutation, so cached
  computed styles key on a per-document count of frames as well as the time
  while something runs.

`finish()` and `cancel()` reach Stylo. Canceling a transition ends it in Stylo
as finished, with a `transitioncancel` event: a canceled transition would leave
the element's previous style with the transition's current value, and the
restyle would start a new transition to the end value. Chromium applies the end
value without one, and a completed transition keeps Stylo from starting it.

Limits:

- After a synchronous fake-timer advance (`vi.advanceTimersByTime()`), the events
  of a frame that settled a `finished` promise script reads fire once the test
  yields (`await`), after that checkpoint, not inside the advance.
- An `ontransitionend`-style content attribute alone doesn't make a document's
  frames observed (its IDL property and listeners do), and a `<style>` inserted
  inside a subtree (`innerHTML`) before any style read doesn't mark the document
  as one whose CSS may animate until a read pushes it.
- An animation canceled before a frame delivered its `animationstart` fires
  neither event, as in Chromium. Stylo still finds the start in the restyle
  that created it.
- A `CSSTransition`'s `effect.getKeyframes()` is empty; Chromium returns the
  transition's from and to keyframes.

## Animations in the Servo build

The engine moves CSS animations along the timeline and fires their events
(`stylo/engine/animation.rs`), where Servo's script thread and layout do it:

- An ended animation stays in its element's set, held paused at its end, until
  `animation-name` drops it or the element leaves; Stylo would drop a finished
  animation at the element's next restyle, which loses `animation-fill-mode:
  forwards` and lets a later update of the element's animations start it again.
  `getAnimations()` lists it while it fills. While it holds one, an element
  shares no styles with its siblings.
- Stylo's `maybe_start_animations` stops at the first name of `animation-name`
  it already runs, so a name added after it doesn't start (it does when added
  before). This holds for ended animations too, since they stay. Recorded, not
  fixed (D4): it needs a patched Stylo or an upstream fix.
- Animations of an element that is `display: none`, or inside one, are canceled
  after the first traversal pass (Servo cancels the animations of nodes missing
  from the fragment tree after layout); ones Stylo just created on it go without
  events.
- A tick at a timeline time that hasn't moved restyles nothing, and paused or
  ended animations don't restyle their elements as time passes.
- A viewport change keeps the engine, so animations and transitions run on, and
  a new engine starts at the document timeline's time.

- Style sharing: Servo's `TElement::has_animations` checks only the element's
  own CSS animation set, so the sharing cache could copy the styles of a sibling
  with an animated `::before` or `::after`, or with Web Animations effects.
  native-core's version (`stylo/dom.rs`) also checks those.
- Color equality: `AbsoluteColor`'s `PartialEq` compares two color spaces by
  converting to Oklab, so `color(srgb 0 0 0 / 0.87)` equals
  `oklab(0 0 0 / 0.87)`. When an interpolated color moves to the other space at
  the end of a transition, Servo's restyle damage sees no change and does not
  recascade the children, which keep the earlier serialization of the same
  color. Not fixed: the color is the same and only its serialization differs.
  The verify mode does not report such values.
- Zero-duration animations: Stylo skips an animation whose
  `animation-duration` is `0s` and cancels a running one whose duration becomes 0. Chromium fires `animationstart` and `animationend` for it and applies its
  fill, so a setup that turns animations off with `animation-duration: 0s` and
  waits for `animationend` waits forever, and `forwards` doesn't hold the last
  keyframe. Recorded, not implemented (D4): it needs the engine to synthesize
  the events and fill, or a patched Stylo.
- `transition-behavior: allow-discrete` has no effect: a `display: block` to
  `none` change applies at once with no transition events, also for the other
  properties that transition with it.
- `display` in keyframes is ignored, in `@keyframes` and in script animations
  (`stylo/effects.rs`), where Chromium flips it at the keyframe.
- Servo treats every custom property as discrete before checking the computed
  values. The local change in `vendor/stylo-0.25.0/servo/animation.rs` lets
  `interpolable_with` decide for custom properties. A registered number can
  transition, while universal syntax and incompatible components still fail
  interpolation. Stylo handles easing, retargeting and reversal. This covers
  stylesheet registration with `@property`. The script API
  `CSS.registerProperty` is still missing.
- A later animation's implicit `from` or `to` keyframe takes the element's base
  style, not the value an earlier animation of the same property gives it
  (`animation: a 10s, b 10s` on `width`: 52px against Chromium's 60px).
- Changing `animation-duration` of a paused animation keeps its progress, where
  Chromium keeps its current time (5 s into 10 s is 50%; at a new 20 s Chromium
  is at 25%, native-dom still at 50%).
- `@keyframes` edits: Servo updates an element's CSS animations only when its
  animation properties change, unless the traversal has the
  `ForCSSRuleChanges` flag, which Gecko sets after a stylesheet change. The
  engine sets it for the flush after any change to the sheets it cascades, so a
  new `keyText` or `@keyframes` name reaches running animations without
  restarting them, as in Chromium.

## CSSOM serialization

Where Chromium and Stylo serialize a declaration block differently, native-dom
follows Chromium (Chromium-specific code in `stylo/profile/chromium.rs` and
`stylo/declarations.rs`):

- Parsing puts a block's important declarations after the normal ones, each in
  source order, as Chromium's parser does. Chromium skips that for two parsed
  declarations of different properties in a style attribute or a stylesheet rule
  (custom properties count as one property), and native-dom follows that path;
  Chromium's `cssText` setter reorders those two too, which native-dom doesn't.
- A shorthand set through an inline style lists its longhands in Chromium's
  order (`background`, `transition`, `animation`, `font`, `grid-area`, …;
  `chromium_longhand_rank`). Stylesheet rules keep Stylo's order, and the
  longhand Chromium calls `font-stretch` is listed as `font-width`.
- Some of Chromium's serialization depends on what the source gave, which an
  inline style records as it parses: longhands a shorthand left out read
  `initial` (`background-image` after `background: red`, and `background-position`
  when both its longhands were left out), `transform-origin` drops a zero z
  offset the source left out, `scale(1, 1)`, `translate(1px, 0)` and
  `skew(10deg, 0)` keep their second argument, and SVG lengths given as numbers
  (`stroke-width: 2`, `stroke-dasharray: 0, 78.5`) keep them unitless. A
  stylesheet's parsed block doesn't record the source: its rules read the
  initial values (`none`), keep Stylo's argument and unit forms, and always drop a
  zero `transform-origin` z offset, which nearly every source leaves out.
- Quoted family names that read as something else unquoted (generic families
  Chromium parses, CSS-wide keywords, `default`) stay quoted; other names that
  are one identifier lose their quotes. Stylesheets normalize them in style,
  nested-declarations, `@position-try` and keyframe blocks, and in `@font-face`.

## Behavior that follows Chromium rather than the old TypeScript path

- An element outside a document or shadow tree has no computed style: every
  property reads "" and `length` is 0, as in Chromium. The TypeScript cascade
  used to compute styles for detached elements from their own declarations.
- CSSOM serializes the way Chromium does (shorthands folded, colors as `rgb()`,
  lengths with units, `animation` with every component), so snapshots recorded
  under happy-dom or jsdom can differ. The realworld suites record those
  differences as known failures with the reason.

## Style adjustments

Chromium's style adjuster computes a textarea's `overflow: visible` as `auto` on
each axis. Stylo has no such adjustment, so getComputedStyle applies it
(`textarea_overflow` in `stylo/mod.rs`), and layout adds a textarea's scrollbar
for `visible` as for `auto`.
