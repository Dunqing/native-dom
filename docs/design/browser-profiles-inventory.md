# Browser profiles: inventory of Chromium mentions

Phase 1 of [browser profiles](browser-profiles.md): every mention of "Chromium" in the
non-test source of `packages/native-core`, `packages/runtime`, `packages/vitest`,
`packages/jest-environment` and `packages/vitest-environment`, classified as

- **divergence** (D): Firefox differs, so the Firefox profile needs its own value or
  implementation;
- **divergence?** (D?): probably a divergence, Firefox's behavior unverified; phases 2-3
  probe these in Playwright's Firefox before branching;
- **agreement** (A): both browsers follow a standard, or the mention isn't about behavior.

The Firefox side comes from knowledge of Gecko and Playwright's Firefox, not from probes;
entries marked "unverified" need one. Line numbers are from `0f87ede` with this phase's changes
applied (`git grep -n -i chromium` reproduces the list); they drift with later edits, so find a
mention by its text.

Totals: native-core 232 mentions (88 D, 52 D?, 80 A, 12 in `#[cfg(test)]` modules);
runtime 284 (63 D, 103 D?, 105 A, 13 the `browser` option itself); Vitest and Jest 54
(13 D, 11 D?, 30 A); vitest-environment none.

## Chromium mentions in native-core: Firefox-profile classification

Scope: `git grep -n -i chromium -- packages/native-core/src ':!*test*' ':!*fixtures*'`, with the profile scaffolding this phase adds to `lib.rs` and `napi/state.rs`. Paths are relative to `packages/native-core/src/`. Total is 232 mentions in 37 files.

Classes: **D** = divergence (Firefox differs, so it needs its own branch or value). **D?** = probably a divergence; the reason is noted. **A** = agreement (both browsers follow a standard, or the mention isn't about behavior). **T** = inside a `#[cfg(test)]` module (a test name or assert); these are counted separately.

Rule used for the serialization patches: Firefox's CSSOM output _is_ Stylo's (Gecko-build) serialization. So every place that rewrites Stylo's output into Chromium's form is a D, and a Firefox profile would skip that patch.

### 1. Per-file table

| File                         | Mentions | Divergences (D) | Divergences? (D?) | Agreements | Test-only |
| ---------------------------- | -------- | --------------- | ----------------- | ---------- | --------- |
| `document.rs`                | 4        | 0               | 2                 | 2          | 0         |
| `document/language.rs`       | 1        | 0               | 1                 | 0          | 0         |
| `document/node_iterators.rs` | 1        | 0               | 1                 | 0          | 0         |
| `layout/build.rs`            | 1        | 0               | 0                 | 1          | 0         |
| `layout/clip_path.rs`        | 1        | 0               | 1                 | 0          | 0         |
| `layout/font_tables.rs`      | 1        | 0               | 0                 | 1          | 0         |
| `layout/inline.rs`           | 2        | 0               | 1                 | 1          | 0         |
| `layout/mod.rs`              | 8        | 2               | 1                 | 5          | 0         |
| `layout/replaced.rs`         | 16       | 12              | 1                 | 3          | 0         |
| `layout/table.rs`            | 1        | 0               | 1                 | 0          | 0         |
| `layout/text.rs`             | 5        | 3               | 1                 | 1          | 0         |
| `layout/transform.rs`        | 1        | 0               | 1                 | 0          | 0         |
| `layout/tree.rs`             | 5        | 4               | 1                 | 0          | 0         |
| `lib.rs`                     | 10       | 0               | 0                 | 5          | 5         |
| `napi/state.rs`              | 3        | 0               | 1                 | 2          | 0         |
| `parser/sink.rs`             | 2        | 0               | 0                 | 2          | 0         |
| `query.rs`                   | 2        | 0               | 0                 | 2          | 0         |
| `query/parser.rs`            | 1        | 0               | 0                 | 1          | 0         |
| `query/servo.rs`             | 5        | 1               | 3                 | 1          | 0         |
| `stylo/carried.rs`           | 16       | 1               | 2                 | 10         | 3         |
| `stylo/css_animations.rs`    | 2        | 0               | 0                 | 2          | 0         |
| `stylo/declarations.rs`      | 33       | 28              | 1                 | 0          | 4         |
| `stylo/device.rs`            | 1        | 0               | 1                 | 0          | 0         |
| `stylo/dom.rs`               | 1        | 0               | 0                 | 1          | 0         |
| `stylo/effects.rs`           | 1        | 0               | 0                 | 1          | 0         |
| `stylo/engine/animation.rs`  | 2        | 0               | 1                 | 1          | 0         |
| `stylo/engine/mod.rs`        | 1        | 1               | 0                 | 0          | 0         |
| `stylo/engine/values.rs`     | 5        | 1               | 2                 | 2          | 0         |
| `stylo/forms.rs`             | 13       | 0               | 4                 | 9          | 0         |
| `stylo/hints.rs`             | 2        | 1               | 1                 | 0          | 0         |
| `stylo/media.rs`             | 3        | 0               | 0                 | 3          | 0         |
| `stylo/mod.rs`               | 6        | 3               | 1                 | 2          | 0         |
| `stylo/profile/chromium.rs`  | 27       | 10              | 13                | 4          | 0         |
| `stylo/profile/mod.rs`       | 2        | 0               | 0                 | 2          | 0         |
| `stylo/serialize.rs`         | 7        | 4               | 2                 | 1          | 0         |
| `stylo/sheets.rs`            | 4        | 2               | 0                 | 2          | 0         |
| `stylo/ua.css`               | 33       | 15              | 8                 | 10         | 0         |
| `stylo/validity.rs`          | 3        | 0               | 0                 | 3          | 0         |
| **Total**                    | 232      | 88              | 52                | 80         | 12        |

### 2. Divergences by area

#### UA stylesheet (`stylo/ua.css`, `carried.rs` UA rule)

- `stylo/ua.css:15`: `html { font-family: "Times New Roman" }`. Firefox has no such rule; its default family computes to the generic `serif` (pref `font.default`), so gCS reports `serif`.
- `stylo/ua.css:118`: controls are `13.3333px Arial`, black. Gecko uses `font: -moz-field` (platform field font) and `color: FieldText`. The family, at least, differs (unverified on Linux).
- `stylo/ua.css:135`: input `padding: 1px 2px; border: 2px inset rgb(118,118,118)`, white background; textarea `1px solid`. Gecko forms.css uses Field/FieldText/ButtonBorder (non-native theme), and its border and padding values differ (exact values unverified).
- `stylo/ua.css:165`: D?. hidden/file/image inputs drop the box. Gecko has similar resets, but it is unverified which properties.
- `stylo/ua.css:177`: file input `color: inherit; white-space: pre; text-align: start !important; text-overflow: ellipsis !important`. These are Chromium's; Gecko's file-input rules differ (unverified).
- `stylo/ua.css:187`: D?. 13px checkbox/radio with margins `3px 3px 3px 4px` / `3px 3px 0 5px`. These come from Gecko's forms.css and likely agree, but Gecko's radio `border-radius` may be `100%`, not `50%` (unverified).
- `stylo/ua.css:209`: D?. button-type inputs `white-space: pre; user-select: none`. Gecko's button white-space and user-select are unverified.
- `stylo/ua.css:215`: buttons `padding-inline: 6px`, `2px outset`, `rgb(239,239,239)`. Firefox buttons use ButtonFace/ButtonBorder (about rgb(233,233,237)) and wider inline padding (unverified exact value).
- `stylo/ua.css:237`: range input `margin: 2px` plus Chromium's `color: rgb(157,150,142)`. Gecko has no such color (unverified).
- `stylo/ua.css:246`: disabled-control colors (`rgba(16,16,16,.3)`, `rgb(84,84,84)`, ...) are Chromium's. Gecko uses GrayText-based values.
- `stylo/ua.css:276`: select (`rgb(239,239,239)`, `1px solid rgb(118,118,118)`, `align-items: center`) uses Chromium values. Gecko's differ.
- `stylo/ua.css:289`: option `padding-inline: 2px`, `min-inline-size: 1.2em`, 24px for a drop-down's options. These are Chromium's; Gecko's option padding and min sizes differ (unverified).
- `stylo/ua.css:307`: `:focus-visible { outline: auto 1px rgb(16,16,16) }`. Gecko's `outline: 1px auto` takes currentcolor (unverified).
- `stylo/ua.css:322`: D?. drop-down select `overflow: clip !important; overflow-clip-margin: content-box`. Gecko's select overflow is unverified.
- `stylo/ua.css:328`: D?. list-box select `overflow: hidden scroll; vertical-align: text-bottom`, white. Gecko's values are unverified.
- `stylo/ua.css:337`: `img, video, canvas, iframe, embed, object { overflow: clip; overflow-clip-margin: content-box }`. Firefox computes `overflow: visible` on these (unverified for embed and object).
- `stylo/ua.css:348`: color input is 50x27, `1px solid black`. Firefox's color swatch has a different size and border (unverified values).
- `stylo/ua.css:360`: D?. progress 10em x 1em, meter 5em x 1em, `vertical-align: -0.2em`. These match Gecko's forms.css sizes, but `box-sizing`, border and background may differ.
- `stylo/ua.css:378`: `::placeholder { color: rgb(117,117,117) }`. Gecko styles the placeholder through opacity or GrayText rather than this rgb (unverified current rule).
- `stylo/ua.css:393`: D?. fieldset `2px groove rgb(239,239,239)` (Chromium's ThreeDFace). Firefox's ThreeDFace resolves to a different gray (unverified).
- `stylo/ua.css:793`: `caption { text-align: -webkit-center }`. Gecko uses `text-align: center` (or `-moz-center`, unverified), so gCS doesn't report `-webkit-center`.
- `stylo/ua.css:989`: `li { text-align: inherit }` stands in for Chromium's `match-parent`. Gecko keeps `match-parent`, and Stylo's Gecko build resolves it to `left`/`right`, so Firefox reports e.g. `left` where Chromium reports `start`.
- `stylo/ua.css:1239`: D?. marquee `inline-size: 100%; white-space: nowrap`. Gecko uses `inline-size: -moz-available`, `vertical-align: text-bottom` (unverified).
- `stylo/carried.rs:88`, `:525`: D?. `resize: auto` is accepted and computes to `both`. Gecko's `resize` probably has no `auto` and its textarea UA rule is `resize: both`, so authored `resize: auto` would be dropped (unverified).

#### Serialization (CSSOM declarations and gCS strings)

- `stylo/profile/chromium.rs:224`, `:226`: `patch_chromium`. Firefox would output Stylo's serialization unpatched.
- `stylo/profile/chromium.rs:228`, `:239`, `:243`, `:284`, `stylo/sheets.rs:26`, `:121`, `stylo/declarations.rs:369`, `stylo/serialize.rs:108`: font family names are re-quoted and re-normalized Chromium's way. Gecko keeps the author's syntax (identifiers stay unquoted).
- `stylo/profile/chromium.rs:230`: `-moz-left/center/right` becomes `-webkit-*`. Firefox reports `-moz-*`.
- `stylo/profile/chromium.rs:316`, `:319`, `stylo/declarations.rs:10`, `:382`, `:387`: the order of border/border-image longhands in a declaration block (`item()`) is Chromium's. Firefox uses Stylo's order.
- `stylo/declarations.rs:3`, `:53`, `:130`, `:244`, `:511`: longhands set implicitly by `outline`, `list-style`, `text-decoration`, `background` or `text-emphasis` report `initial`. Firefox reports the initial value itself (Stylo's serialization).
- `stylo/declarations.rs:247`, `:477`, `:480`, `:598`, `:620`, `:621`, `:622`, `:624`, `:701`, `:706`: `animation` is serialized in Chromium's component order with `auto` for an omitted duration. Firefox uses Stylo's shorthand form; whether its initial duration is `0s` or `auto` is unverified.
- `stylo/declarations.rs:249`: D?. `transform-origin` without z drops the `0px`. This depends on what Stylo writes (Firefox = Stylo); unverified.
- `stylo/declarations.rs:494`, `:546`, `:549`, `:717`: `outline` shorthand in color/style/width order with the given components. Firefox uses Stylo's (initial values omitted).
- `stylo/declarations.rs:502`, `:532`, `:535`, `:722`: `text-emphasis` drops the implicit color. Firefox uses Stylo's `filled currentcolor`.
- `stylo/declarations.rs:712`, `:751`, `:777`: `border`, its sides, `border-block` and `border-inline` serialize as "" when every longhand has its initial value (and `border-block`/`border-inline` also when the sides differ), and cssText falls back to `border-width`/`border-style`/`border-color`/`border-image`, the sides or the longhands. Firefox uses Stylo's `border: medium`.
- `stylo/declarations.rs:850`: `removeProperty(shorthand)` returns "". CSSOM and Firefox return the shorthand's serialized value.
- `stylo/serialize.rs:4`, `:5`, `:110`: these call sites apply the Chromium patches above.
- `stylo/mod.rs:219`, `:220`: a colon-less `pseudoElt` ("before") is treated as a legacy pseudo-element. Per CSSOM, Firefox ignores an argument without a colon and returns the element's own style.
- `stylo/mod.rs:216`: D?. `pseudoElt` is parsed as CSS (escapes, case, no trailing whitespace, single colon only for legacy pseudo-elements). Firefox's exact acceptance is unverified.

#### Resolved values (getComputedStyle)

- `stylo/engine/values.rs:373`: `user-select` is reported as inherited from the flat-tree parent. Stylo/Firefox treat it as not inherited and report `auto`.
- `stylo/carried.rs:528`: `-webkit-text-stroke-width` keywords become `0.333333px/1px/1.66667px`. Gecko maps thin/medium/thick to the line-width scale (probably 1/3/5px, unverified).
- `stylo/serialize.rs:30`: D?. a textarea's `overflow: visible` computes as `auto` (Chromium's style adjuster). Gecko's UA sheet may set `overflow: auto` but has no adjuster, so author `visible` would stay (unverified).
- `stylo/profile/chromium.rs:69`, `:74`, `:75`, `:106`, `:123`, `:124`, `:137`, `:139`, `:141`, `:180`, `:193`, `:196`, `stylo/engine/values.rs:6`, `:335`, `stylo/serialize.rs:96`: D?. Resolved `transform`. Both browsers return `matrix()`/`matrix3d()` with 6 significant digits. Chromium adds exact sin/cos for multiples of 90 degrees, double precision and its zoom unzooming. Firefox reportedly gives `6.12323e-17` for `rotate(90deg)` (unverified), and its zoom handling is unverified.

#### Prefs (feature set)

- `stylo/profile/chromium.rs:12`, `stylo/mod.rs:39`, `stylo/engine/mod.rs:7`: `init_prefs` turns on Chromium's shipped features. A Firefox profile needs Gecko's shipped set.
- `stylo/profile/chromium.rs:35`: D?. These prefs are enabled for Chromium; Firefox may not ship all of them (e.g. `text-box`, `corner-shape`, `initial-letter`, `field-sizing` support; unverified per property).

#### Inheritance

- `stylo/engine/values.rs:373`: `user-select` inheritance (listed above under resolved values).

#### Fonts and text metrics

- `layout/text.rs:25`: D?. ascent, descent and line gap are rounded as Chromium rounds them. Gecko rounds to app units (1/60 px) and uses its own line-height normal (unverified).
- `stylo/device.rs:78`: D?. `ch`, `ex` and `cap` use the Liberation metrics Chromium reports on Linux, at the size truncated to 1/64 px. Firefox's font metrics and size rounding differ (unverified).

#### Layout and intrinsic sizes

- `layout/mod.rs:777`, `:865`, `layout/tree.rs:23`, `:29`, `:30`, `:33`, `layout/text.rs:121`, `:122`, `:136`, `layout/replaced.rs:565`: geometry uses Chromium's 1/64 px LayoutUnit truncation and ceiling. Gecko uses 1/60 px app units, so the snapping differs.
- `layout/transform.rs:9`: D?. transforms are composed in doubles. Gecko's `gfx::Matrix4x4` is float, so results differ only in precision (unverified).
- `layout/replaced.rs:167`: the default input labels are "Submit" and "Reset". Firefox's submit label is "Submit Query" and its reset label is "Reset".
- `layout/replaced.rs:507`, `:512`, `:576`, `:577`: a textarea adds a 15px classic scrollbar. Firefox on Linux uses GTK or overlay scrollbars of a different thickness (unverified).
- `layout/replaced.rs:525`: menu-list select width is the widest option plus 20px; height is the line plus 2px. Gecko's dropdown sizing differs (unverified values).
- `layout/replaced.rs:535`: list-box select sizing is Chromium's. Gecko's differs (unverified).
- `layout/replaced.rs:549`: the color input content box is Chromium's 50x27 border box. Firefox's differs.
- `layout/replaced.rs:555`: the file control is 34 zero-digits wide with a "Choose File" button. Firefox shows a "Browse…" button and a "No file selected." label, with a different width.
- `layout/replaced.rs` (`date_time_size`) and `stylo/ua.css` (date and time inputs): Chromium's shadow-tree sizes of date and time inputs, in monospace with a 1px start padding. Firefox draws them in the page's font with its own fields and button (unverified).
- `layout/fieldset.rs`: the rendered legend's block-start margin is ignored and `justify-self` (the `align` hint) places it, as in Chromium's `ComputeLegendInlineOffset`. Gecko's legend placement may differ (unverified).
- `layout/inline.rs` (`textarea_scrolls`): text inputs, selects and buttons keep their text baseline whatever their `overflow`; a textarea takes its bottom margin edge (Chromium's `ShouldIgnoreOverflowPropertyForInlineBlockBaseline`). Gecko's rule is unverified.
- `layout/replaced.rs:596`, `:603`: text-field width uses Chromium's `GetAvgCharWidth` and `TextFieldIntrinsicInlineSize` formulas. Gecko computes `size` from its own average and max char width (unverified).
- `layout/replaced.rs:417`: D?. `field-sizing: content` sizing. Firefox's support for `field-sizing` is unverified.
- `layout/mod.rs:83`, `layout/inline.rs:885`: D?. an empty editing host is one line tall. Gecko's behavior for an empty contenteditable is unverified.
- `layout/table.rs:360`: D?. a cell's `height` is taken as its border-box height whatever its `box-sizing`. Gecko's cell height handling is unverified.
- `layout/tree.rs:353`: D?. a column-wrap flex container in a min-content grid row keeps one column. Firefox's intrinsic sizing of column-wrap flex is unverified.
- `layout/clip_path.rs:121`: D?. an inset() pair larger than the box gives an empty rect. CSS Shapes says to scale it proportionally; Firefox's behavior is unverified.

#### Parser, selectors and DOM limits

- `query/servo.rs:213`: the list of parseable pseudo-elements is Chromium's. Firefox parses `::-moz-*` and lacks some Chromium names.
- `query/servo.rs:223`: D?. unknown `::-webkit-*` pseudo-elements parse and never match. The Compat spec has this and Firefox implements it, so this likely agrees (unverified).
- `query/servo.rs:246`: D?. state pseudo-classes after `::-webkit-scrollbar` parts. Firefox has no `::-webkit-scrollbar` (unverified whether `:hover` after it parses).
- `query/servo.rs:83`, `document/language.rs:3`: D?. `:lang()` takes a single identifier. Selectors 4 allows strings and lists, and Gecko's Stylo may accept them (unverified).
- `document/language.rs:207`, `stylo/dom.rs:833`: an empty language matches no `:lang()` (Chromium rejects `:lang("")`, so Stylo's string form never matches `lang=""`). Selectors 4 lets `:lang("")` match an empty language; Firefox is unverified.
- `document/node_iterators.rs:182`: D?. only removals inside an iterator's root move its pointers. That narrows the DOM spec's pre-removing steps; Firefox follows the spec (unverified).
- `document.rs:163`: D?. content-language comes from the first `<meta http-equiv>` inserted. By the HTML spec each insertion sets it; Firefox is unverified.
- `napi/state.rs:191`: D?. removing a dialog's `open` attribute doesn't clear "is modal". Firefox and current HTML spec behavior are unverified.

#### Forms (`:disabled`, `:optional` and similar)

- `stylo/forms.rs:138`, `:175`, `:179`: D?. a disabled select disables its options and optgroups, and any ancestor optgroup disables an option. The spec only counts the parent optgroup; Firefox is unverified.
- `stylo/forms.rs:972`: D?. `:optional` matches buttons. The spec limits it to input, select and textarea; Firefox probably doesn't match buttons (unverified).

#### Other (presentational hints, focus, animations)

- `stylo/hints.rs:270`: `align=middle|center` on images adds no hint (Chromium uses `-webkit-baseline-middle`, which Stylo doesn't parse here). Gecko maps it to `-moz-middle-with-baseline`, so a Firefox profile could emit that.
- `stylo/hints.rs:277`: D?. cell borders from `rules`, `border` and `bordercolor` (`bordercolor` makes them `solid`). Gecko's `bordercolor` handling is unverified.
- `document.rs:122`: D?. the runtime decides `:focus-visible` with Chromium's heuristics. Firefox's heuristics differ in edge cases, such as script focus after a mouse click (unverified).
- `stylo/engine/animation.rs:238`: D?. an animation canceled before its first frame fires neither event. Firefox's event timing is unverified, though it is likely the same per the spec's phase model.

### 3. Agreements (compact)

- `document.rs`: 697 nothing focused, spec; 740 form-associated custom element, spec definition
- `layout/build.rs`: 278 order-modified document order, spec
- `layout/font_tables.rs`: 2 font advances are font data
- `layout/inline.rs`: 882 trailing `<br>` adds no line, standard
- `layout/mod.rs`: 156 standard zoom, CSSOM divides; 516 scroll offsets clamped, standard; 610 sticky scrollport limit, spec; 759 resolved insets, CSSOM definition; 764 unzoomed px, standard zoom
- `layout/replaced.rs`: 141 listbox and 4 rows, HTML spec; 226 textarea break-word, Gecko too; 336 ratio-only SVG fills width, spec
- `layout/text.rs`: 192 default face serif, both browsers
- `lib.rs`: 60, 67, 75, 93, 97 profile enum scaffolding, not behavior
- `napi/state.rs`: 14, 21 profile option text, not behavior
- `parser/sink.rs`: 8, 262 depth cap, pathological markup only
- `query.rs`: 904, 918 `:disabled` applicability, HTML spec
- `query/parser.rs`: 5 nesting limit, implementation guard
- `query/servo.rs`: 95 `:-webkit-autofill` alias, Firefox too
- `stylo/carried.rs`: 3 module header, items classified separately; 167 logical/physical cascade order, standard; 234 logical side resolves physical, standard; 376, 377, 379 grammar and shortest form, Stylo too; 457, 471 box shorthand shortest form, standard; 511 textarea gCS `resize: both`, Gecko too; 745 invalid declarations dropped, standard
- `stylo/css_animations.rs`: 164 transition skips past delay, spec events; 183 cancel ends at end value, spec
- `stylo/dom.rs`: 760 script over CSS composite order, Web Animations
- `stylo/effects.rs`: 2 animations cascade level, spec
- `stylo/engine/animation.rs`: 192 run and start same frame, spec
- `stylo/engine/values.rs`: 98 pseudo transitions reported, standard; 322 transform percentages use layout box, CSSOM resolved value
- `stylo/forms.rs`: 4 header, HTML spec plus Chromium; 139 form-associated custom elements disabled like listed elements, spec; 418 range value sanitization, spec; 468 inserted checked radio unchecks group, spec; 542 range max below min, spec; 626 barred controls need no value, spec; 636 too long/short only after user edit, spec; 689 nameless radio has no group, spec; 915 in-range rules, spec
- `stylo/media.rs`: 10 light preference default, both; 19 media feature serialization, standard; 151 meta color-scheme selection, HTML spec
- `stylo/mod.rs`: 189, 191 SVG pointer-events keywords, Gecko accepts too
- `stylo/profile/chromium.rs`: 1, 2 module header; 29 `@property`, Firefox ships; 32 `word-break: break-word`, Gecko enables
- `stylo/profile/mod.rs`: 1, 5 profile scaffolding
- `stylo/serialize.rs`: 114 line-height unzoom, standard zoom
- `stylo/sheets.rs`: 209, 225 sheet cache, no observable behavior
- `stylo/validity.rs`: 1 header, HTML spec; 40 range clamp and step, HTML spec; 310 non-negative integer parsing, HTML spec
- `stylo/ua.css`: 10, 11, 89, 92 section-label comments; 20 initial color CanvasText, both; 75 shared gap (area/SVG links), Firefox likely like Chromium; 383 `::marker` defaults, css-lists UA sheet; 951 Mark is yellow on black, Gecko too; 1272 `rt` 50%, Gecko too; 1353 popover, Firefox ships it (comment is stale)

Test-only (`#[cfg(test)]`): `lib.rs` 107, 110, 111, 112, 115; `stylo/carried.rs` 1001, 1002, 1046; `stylo/declarations.rs` 1065, 1130, 1159, 1215.

## Chromium mentions in packages/runtime/src: phase 1 classification

Measured with `git grep -n -i chromium -- packages/runtime/src ':!*test*' ':!*fixtures*'`.
284 mentions: 63 divergence, 103 divergence?, 105 agreement, 13 profile-option plumbing (neither: the `browser` option this phase adds). "Divergences" column = divergence + divergence? (the latter in parentheses); the "Other" column counts plumbing.

### 1. Per file

| File                        | Mentions |   Divergences | Agreements |  Other |
| --------------------------- | -------: | ------------: | ---------: | -----: |
| html-interaction.ts         |       27 |       20 (18) |          7 |      0 |
| editing/editing.ts          |       17 |       16 (13) |          1 |      0 |
| layout/layout.ts            |       15 |        14 (9) |          1 |      0 |
| layout/scrolling.ts         |       15 |        14 (9) |          1 |      0 |
| top-layer.ts                |       14 |       13 (13) |          1 |      0 |
| dom/document.ts             |       12 |         8 (3) |          4 |      0 |
| window/window.ts            |       12 |         7 (2) |          5 |      0 |
| events/event.ts             |       11 |         2 (1) |          9 |      0 |
| range.ts                    |       11 |         5 (5) |          6 |      0 |
| html/html-element.ts        |       10 |         3 (1) |          7 |      0 |
| css/cssom.ts                |        9 |         4 (3) |          5 |      0 |
| profile/chromium.ts         |        9 |         9 (0) |          0 |      0 |
| dom/element.ts              |        8 |         5 (4) |          3 |      0 |
| html/document-metadata.ts   |        8 |         1 (1) |          7 |      0 |
| html/form-controls.ts       |        8 |         6 (1) |          2 |      0 |
| errors.ts                   |        7 |         1 (0) |          0 |      6 |
| layout/rendering.ts         |        7 |         1 (1) |          6 |      0 |
| platform/platform.ts        |        7 |         2 (0) |          5 |      0 |
| svg/members.ts              |        7 |         5 (1) |          2 |      0 |
| css/style-declaration.ts    |        6 |         3 (0) |          3 |      0 |
| window-options.ts           |        6 |         0 (0) |          2 |      4 |
| window/window-support.ts    |        6 |         6 (2) |          0 |      0 |
| dom/node.ts                 |        5 |         0 (0) |          5 |      0 |
| forms.ts                    |        5 |         3 (3) |          2 |      0 |
| idl-reflection.ts           |        4 |         3 (2) |          1 |      0 |
| custom-element-lifecycle.ts |        3 |         0 (0) |          3 |      0 |
| editing/selection-modify.ts |        3 |         3 (3) |          0 |      0 |
| element-internals.ts        |        3 |         0 (0) |          3 |      0 |
| events/ui-events.ts         |        3 |         2 (2) |          1 |      0 |
| register-globals.ts         |        3 |         0 (0) |          1 |      2 |
| svg/elements.ts             |        3 |         2 (0) |          1 |      0 |
| html/forms.ts               |        2 |         1 (1) |          1 |      0 |
| svg/geometry.ts             |        2 |         2 (1) |          0 |      0 |
| animations/animations.ts    |        1 |         0 (0) |          1 |      0 |
| aria-element-references.ts  |        1 |         0 (0) |          1 |      0 |
| clone-state.ts              |        1 |         0 (0) |          1 |      0 |
| custom-elements.ts          |        1 |         1 (1) |          0 |      0 |
| document-io.ts              |        1 |         0 (0) |          1 |      0 |
| events/media-query-list.ts  |        1 |         0 (0) |          1 |      0 |
| html/embedded.ts            |        1 |         1 (1) |          0 |      0 |
| html/resource-loading.ts    |        1 |         0 (0) |          1 |      0 |
| html/scripting.ts           |        1 |         0 (0) |          1 |      0 |
| input-values.ts             |        1 |         1 (1) |          0 |      0 |
| internal-symbols.ts         |        1 |         0 (0) |          1 |      0 |
| layout/geometry.ts          |        1 |         0 (0) |          1 |      0 |
| layout/observers.ts         |        1 |         0 (0) |          1 |      0 |
| select-options.ts           |        1 |         1 (1) |          0 |      0 |
| profile/browser.ts          |        1 |         0 (0) |          0 |      1 |
| wrapper-factory.ts          |        1 |         1 (0) |          0 |      0 |
| **Total**                   |  **284** | **166 (103)** |    **105** | **13** |

### 2. Divergences by area

Paths are relative to `packages/runtime/src`. `divergence?` entries carry a `[?]` tag.

#### navigator/platform (10: 10 divergence, 0 divergence?)

- `platform/platform.ts:12` — imports navigatorProductSub/Vendor from profile/chromium.ts
- `profile/chromium.ts:1` — profile module header (the per-browser values)
- `profile/chromium.ts:4` — reduced Chrome UA / platform; Firefox UA "Mozilla/5.0 (X11; Linux x86_64; rv:N) Gecko/20100101 Firefox/N"
- `profile/chromium.ts:5` — Chrome 158 version pin; Firefox needs its own version
- `profile/chromium.ts:9` — chromiumMajorVersion 158
- `profile/chromium.ts:15` — OS token per Chrome reduced UA; Firefox OS tokens differ (frozen "Intel Mac OS X 10.15", "Windows NT 10.0; Win64; x64")
- `profile/chromium.ts:26` — defaultUserAgent string (AppleWebKit/Chrome/Safari tokens)
- `profile/chromium.ts:28` — navigator.platform mapping; Firefox reports "MacIntel"/"Win32"/"Linux x86_64" (similar, unverified per OS)
- `profile/chromium.ts:40` — platform fallback via Chromium UA OS
- `profile/chromium.ts:43` — productSub "20030107", vendor "Google Inc."; Firefox "20100101" and ""

#### events (6: 0 divergence, 6 divergence?)

- `dom/document.ts:1022` [?] — createEvent table = DOM list + KeyboardEvents/TransitionEvent/DeviceMotion/DeviceOrientation; Gecko's extra names differ (unverified list)
- `dom/document.ts:1024` [?] — createEvent("TouchEvent") rejected because desktop has no ontouch*; Gecko gates it on legacy touch API pref, probably same on desktop
- `events/event.ts:976` [?] — submit/reset bubbling stops at a nested form (HTMLFormElement::HandleLocalEvents); Gecko equivalent unverified
- `events/ui-events.ts:58` [?] — which on UIEvent ignoring init's which, mouse button+1, keyboard keyCode; Firefox returns charCode for keypress and may honor init (unverified)
- `events/ui-events.ts:182` [?] — offsetX/Y from padding edge as fractional values; Firefox rounding/coordinates may differ (unverified)
- `range.ts:537` [?] — text control in shadow tree reports selectionchange at document; Firefox unverified

#### API availability (16: 11 divergence, 5 divergence?)

- `css/style-declaration.ts:598` — CSSStyleDeclaration camelCase property list is Chromium 158's; Firefox (CSS2Properties) has its own set (Moz*/fewer webkit*)
- `css/style-declaration.ts:760` — CSS-name and capital-W `Webkit*` attributes and no Moz, ms or O ones, as Chromium; Firefox has `Moz*` attributes
- `dom/element.ts:1174` — scrollIntoViewIfNeeded is Chromium/WebKit-only; Firefox has no such method
- `events/event.ts:587` — no ontouch* handlers but TouchEvent/Touch constructible; desktop Firefox does not expose TouchEvent/Touch at all (no ontouch* either)
- `idl-reflection.ts:4` [?] — obsolete presentational attributes Chromium exposes; Firefox's set differs slightly (unverified)
- `range.ts:173` [?] — getComposedRanges also takes shadow roots as rest args (legacy Chromium form); Firefox takes the dictionary (unverified)
- `svg/elements.ts:1` — SVG element interfaces as Chromium 158 has them; Firefox set differs (e.g. no SVGDiscardElement, unverified)
- `svg/elements.ts:19` — SVG interface inheritance per Chromium 158
- `svg/members.ts:137` — SVG interface members placed as Chromium 158; Firefox placement differs (unverified details)
- `svg/members.ts:450` — SVG Web IDL constants as Chromium 158 (e.g. SVGZoomAndPan constants); Firefox removed some
- `svg/members.ts:804` — Chromium additions (zoomAndPan, setOrientToAngle, redraw stubs); Firefox removed zoomAndPan/SVGZoomAndPan (unverified)
- `svg/members.ts:838` — zoomAndPan stored apart from attribute; Firefox has no zoomAndPan
- `svg/members.ts:876` [?] — suspendRedraw returns 1 no-op; Firefox likely same, unverified
- `window/window-support.ts:253` [?] — innerWidth [Replaceable]; Gecko's innerWidth has a setter (replaceable for content?) unverified
- `window/window-support.ts:256` [?] — assignment replaces with data property; Firefox unverified
- `wrapper-factory.ts:361` — SVG local name -> interface map per Chromium 158

#### editing (29: 10 divergence, 19 divergence?)

- `dom/document.ts:134` — imports chromiumEditingCommands for queryCommandSupported (see window-support.ts:190)
- `dom/document.ts:1159` — execCommand: only plain-text commands run; Firefox execCommand semantics/return values differ (formatting commands exist, clipboard with user activation)
- `dom/document.ts:1162` — formatting/clipboard commands return false as Chromium without clipboard access; Firefox allows copy/cut with user activation
- `dom/document.ts:1163` — queryCommandSupported() gives Chromium's answers; Firefox's supported set differs (e.g. contentReadOnly, insertBrOnReturn, enableObjectResizing; unverified list)
- `dom/document.ts:1221` — queryCommandSupported lookup in Chromium table
- `editing/editing.ts:5` — whole editing module measured against Chromium 158 (beforeinput/input/undo/clipboard); Firefox editor differs in many details
- `editing/editing.ts:76` [?] — open typing command coalesces typing into one undo step; Firefox transaction merging differs (unverified)
- `editing/editing.ts:80` [?] — undo stack capped at 1000 steps (Chromium UndoStack); Firefox limit differs (unverified)
- `editing/editing.ts:91` [?] — email/number edited with caret kept internally; Firefox number/email editing unverified
- `editing/editing.ts:95` — number field filters characters (only [0-9+-.,eE]); Firefox lets any character be typed into type=number (value then invalid/empty)
- `editing/editing.ts:155` [?] — focused editing host gets caret at its start when selection is elsewhere; Firefox unverified
- `editing/editing.ts:233` [?] — read-only field: beforeinput fired for typing and nothing else; Firefox unverified
- `editing/editing.ts:254` [?] — typing extends one undo step (Chromium typing command); Firefox grouping differs (unverified)
- `editing/editing.ts:370` [?] — undo/redo picks latest step with connected element, moves focus; Firefox per-editor undo (each text control has own history) likely differs
- `editing/editing.ts:396` [?] — cancelled historyUndo beforeinput keeps step; Firefox unverified
- `editing/editing.ts:424` [?] — change event after input when undo moves focus; Firefox unverified
- `editing/editing.ts:540` [?] — maxlength truncation details (empty paste still fires input); Firefox unverified
- `editing/editing.ts:585` [?] — Ctrl+Backspace/Delete word rule (Chromium on Linux); Firefox word_select prefs give different stops (unverified)
- `editing/editing.ts:837` [?] — paste sanitizer drops scripts/styles/metadata as Chromium; Firefox paste sanitizing differs (unverified)
- `editing/editing.ts:909` — Enter in contenteditable: first line stays in host, rest in <div>; Firefox (div separator) wraps lines differently, e.g. first line also in <div> (unverified exact output)
- `editing/editing.ts:1082` [?] — Ctrl+C/X/V event target and default actions per Chromium 158; Firefox unverified
- `editing/selection-modify.ts:4` [?] — Selection.modify word/char movement per Chromium; Firefox word stops (eat_space_to_next_word, platform) differ
- `editing/selection-modify.ts:36` [?] — granularities accepted (sentence, paragraph...); Firefox's accepted set differs (unverified)
- `editing/selection-modify.ts:125` [?] — caret affinity (upstream) after forward char move; Firefox unverified
- `range.ts:46` [?] — selection direction kept off macOS through collapse()/addRange(); Firefox direction handling unverified
- `range.ts:332` [?] — Selection.modify per Chromium (see selection-modify.ts)
- `range.ts:438` [?] — setStart outside document removes range from selection; Firefox unverified
- `window/window-support.ts:189` — queryCommandSupported table (Chrome 158)
- `window/window-support.ts:190` — chromiumEditingCommands set; Firefox needs its own list

#### focus/interaction (16: 2 divergence, 14 divergence?)

- `dom/document.ts:1294` [?] — :focus-visible input tracking per Chromium heuristics; Firefox heuristics differ in details (unverified)
- `html-interaction.ts:21` [?] — focus-visible: keys with Ctrl/Meta/Alt don't count; Firefox heuristics unverified
- `html-interaction.ts:40` [?] — focus-visible ignores untrusted key/pointer events; Firefox likely same, unverified
- `html-interaction.ts:65` [?] — primary press focuses pressed focusable area; Firefox on macOS doesn't focus buttons/checkboxes on click
- `html-interaction.ts:102` [?] — Chromium :focus-visible heuristics (text input always, script focus rule); Firefox differs in details (unverified)
- `html-interaction.ts:216` [?] — dialog itself focusable (SupportsFocus); Firefox unverified
- `html-interaction.ts:328` [?] — dialog focusing steps pick (autofocus then first focusable incl. tabindex=-1, shadow); Firefox unverified
- `html-interaction.ts:360` — removing focused element fires blur/focusout while connected; Firefox fires no blur on removal (spec focus fixup without events)
- `dom/node.ts` `blurMovedFocus` — moving (any insertion: appendChild/insertBefore/append/prepend/before/after/replaceChild/replaceWith/replaceChildren) the focused element or an ancestor within the document blurs it first, as removal does; moveBefore() keeps focus. Firefox keeps focus on such a move (unverified)
- `html-interaction.ts:377` [?] — focus fixup at next rendering step for unfocusable element; Firefox timing unverified
- `html-interaction.ts:414` [?] — immediate blur on hidden attribute / tabindex / contenteditable change; Firefox unverified
- `html-interaction.ts:434` [?] — immediate blur when ancestor fieldset disabled; Firefox unverified
- `html-interaction.ts:477` [?] — focusable areas must be rendered (Chromium rule); Firefox similar but details unverified
- `html-interaction.ts:479` [?] — display:contents element not focusable (Chromium 158); Firefox unverified
- `html-interaction.ts:480` [?] — area focusable when its image is rendered; Firefox unverified
- `html-interaction.ts:902` — scroll container keyboard focusable only with overflow and nothing focusable inside; Firefox makes scrollable containers focusable regardless of focusable content (unverified for current version)
- `window/window.ts:1236` [?] — press focuses pressed area (Chromium); Firefox on macOS doesn't focus buttons on click

#### scrolling/layout geometry (35: 12 divergence, 23 divergence?)

- `dom/element.ts:291` [?] — focus() scrolls newly focused element centered if needed; Firefox alignment for focus scroll likely differs (unverified)
- `dom/element.ts:479` [?] — currentCSSZoom = 1 for boxless element; Firefox value unverified
- `dom/element.ts:542` [?] — scrollLeft/Top as floats over zoom (Chromium float offsets); Firefox rounding under zoom unverified
- `dom/element.ts:557` [?] — boxless (display:none) element keeps scroll offsets, restored when laid out; Firefox unverified
- `html-interaction.ts:1112` [?] — Tab scrolls focused element centered if needed; Firefox alignment unverified
- `layout/layout.ts:386` — resolved margin/padding: fixed lengths as computed value; Firefox returns used values in 1/60 px app units
- `layout/layout.ts:437` [?] — ZoomAdjustedPixelValue division by zoom; Firefox zoom handling unverified
- `layout/layout.ts:499` — insets truncated to Chromium 1/64 px layout units; Firefox uses 1/60 px app units
- `layout/layout.ts:505` [?] — resolved transform (border-box %, none without box, inline zero); Firefox mostly same, details unverified
- `layout/layout.ts:534` — transform reference box in 1/64 px; Firefox 1/60 px
- `layout/layout.ts:548` [?] — SVG transform % against view box, none when unrendered; Firefox unverified
- `layout/layout.ts:624` — 1/64 px layout units; Firefox 1/60 px app units
- `layout/layout.ts:661` — clientWidth/offset* via AdjustLayoutUnit.Round on 1/64 units; Firefox rounds app units, pixel-snaps differently
- `layout/layout.ts:663` [?] — no pixel snapping of sizes to position (Chromium 158); Firefox unverified
- `layout/layout.ts:693` [?] — root scrollWidth ignores root's own zoom; Firefox unverified
- `layout/layout.ts:714` [?] — Chromium pixel snapping (round both edges); Firefox snapping unverified
- `layout/layout.ts:900` [?] — scroll offsets clamped to whole CSS px; Firefox can report fractional scrollTop (unverified at dpr 1)
- `layout/layout.ts:932` [?] — input scrollLeft is inner editor's; Firefox unverified
- `layout/scrolling.ts:5` [?] — header: Chromium scroll model is reference (event timing is HTML-standard; chaining/smooth curve are not)
- `layout/scrolling.ts:12` — smooth scroll duration sqrt(distance) and ease-in-out; Firefox uses its own smooth-scroll physics/durations
- `layout/scrolling.ts:87` [?] — snapping and animating as Chromium; Firefox snap selection may differ (unverified)
- `layout/scrolling.ts:143` — Chromium smooth scroll duration formula
- `layout/scrolling.ts:148` — Chromium cubic-bezier(0.42,0,0.58,1) curve
- `layout/scrolling.ts:178` [?] — scroll offsets over effective zoom (AdjustScroll); Firefox zoom handling unverified
- `layout/scrolling.ts:187` [?] — Math.fround float scroll offset; Firefox precision unverified
- `layout/scrolling.ts:283` [?] — snap types/alignments Chromium supports; Firefox supports similar set (unverified)
- `layout/scrolling.ts:311` [?] — scroll-padding auto = 0 (UA-defined); Firefox likely 0, unverified
- `layout/scrolling.ts:477` — proximity range = 1/3 snapport; Firefox uses a fixed threshold pref (layout.css.scroll-snap.proximity-threshold, 200px)
- `layout/scrolling.ts:555` [?] — CenterIfNeeded alignment (focus, scrollIntoViewIfNeeded); Firefox has no IfNeeded API, focus alignment unverified
- `layout/scrolling.ts:605` [?] — focus() scroll = center-if-needed; Firefox focus scroll alignment unverified
- `layout/scrolling.ts:720` — 40 px per wheel line; Firefox wheel events use deltaMode LINE (3 lines) and its own line height
- `layout/scrolling.ts:725` [?] — wheel scroll chaining ignoring overscroll-behavior; Firefox chaining/latching differs (unverified)
- `svg/geometry.ts:6` — SVG client rects = fill bbox without stroke; Firefox's getBoundingClientRect includes stroke
- `svg/geometry.ts:288` [?] — getCTM to nearest viewport incl. its x/y/viewBox; Firefox unverified
- `window/window.ts:1213` — trusted wheel scrolls as Chromium (40px lines, smooth); Firefox differs

#### serialization/CSSOM (13: 8 divergence, 5 divergence?)

- `css/cssom.ts:336` [?] — CSSImportRule.styleSheet null when supports() fails; Firefox behavior unverified
- `css/cssom.ts:494` — @keyframes cssText "{ \n" (space after brace); Firefox serializes "{\n" (unverified exact form)
- `css/cssom.ts:723` [?] — owner media attribute change overrides sheet.media edits; Firefox unverified
- `css/cssom.ts:848` [?] — cssRules list keeps identity across replace; Firefox unverified
- `css/style-declaration.ts:117` — readonly computed-style DOMException message text is Chromium's; Firefox wording differs
- `layout/layout.ts:629` [?] — CSS number serialization (6 significant digits, ties to even); Firefox's float printing differs (unverified)
- `layout/rendering.ts:806` [?] — disconnected element has no computed style (empty); Firefox returns values for some (unverified)
- `window/window-support.ts:278` — getComputedStyle pseudoElt without colon ("before") read as legacy pseudo; Firefox unverified, likely spec (no colon -> element style)
- `window/window-support.ts:286` — chromiumPseudoEltWithoutColon parser
- `window/window.ts:414` — imports chromiumPseudoEltWithoutColon
- `window/window.ts:1165` — legacy pseudo names without colon (Chromium)
- `window/window.ts:1167` — same, comment reference
- `window/window.ts:1170` — call to chromiumPseudoEltWithoutColon

#### forms/validation (19: 7 divergence, 12 divergence?)

- `forms.ts:108` [?] — label click focuses control then clicks it bypassing focus(); Firefox label activation order unverified
- `forms.ts:111` [?] — label's simulated click carries modifier keys; Firefox unverified
- `forms.ts:222` [?] — activation-behavior set (every non-hidden input, label, summary); Gecko's set unverified
- `html-interaction.ts:698` [?] — initial selection at offset 0 until value set; Firefox initial selectionStart may differ (unverified)
- `html-interaction.ts:751` [?] — no select event for select() on empty untouched control; Firefox unverified
- `html-interaction.ts:768` [?] — selectionchange on text control in shadow tree fires at document, no second pending; Firefox unverified
- `html-interaction.ts:796` [?] — setRangeText fires selectionchange only if selection moved; Firefox unverified
- `html/form-controls.ts:247` — validationMessage text is Chromium's English strings; Firefox's differ (e.g. email/type mismatch, range wording)
- `html/form-controls.ts:248` — first failing constraint in Chromium's order; Firefox order unverified
- `html/form-controls.ts:250` — chromiumValidationMessage function (needs Firefox table)
- `html/form-controls.ts:274` — patternMismatch omits title; Firefox appends the title ("Please match the requested format: <title>.")
- `html/form-controls.ts:307` — email typeMismatch detailed message ("Please include an '@'..."); Firefox says "Please enter an email address."
- `html/form-controls.ts:398` [?] — backtrack limit counts as mismatch; Firefox handling unverified
- `html/forms.ts:565` [?] — select.length growth past 100,000 ignored; Firefox limit unverified
- `html/html-element.ts:128` — imports chromiumValidationMessage
- `html/html-element.ts:1042` [?] — setRangeText selectionchange only when moved; Firefox unverified
- `html/html-element.ts:1269` — validationMessage uses Chromium strings
- `input-values.ts:186` [?] — stepUp/Down off-grid snap counts as one step (Chromium), spec snaps and stops; Firefox unverified
- `select-options.ts:77` [?] — documents a Chromium behavior not implemented (latest inserted selected option wins); runtime follows HTML; Firefox likely HTML, unverified

#### top layer (14: 0 divergence, 14 divergence?)

- `html-interaction.ts:643` [?] — modal dialog inerts popovers shown above it (Chromium 158); Firefox unverified
- `top-layer.ts:5` [?] — header: follows Chromium 158 where it and HTML differ (labeled places below)
- `top-layer.ts:241` [?] — toggle event coalescing fires even when states end equal; Firefox unverified
- `top-layer.ts:358` [?] — two popover stacks for popover=hint; Firefox support for hint popovers unverified
- `top-layer.ts:449` [?] — hint popover leaves auto popovers open; Firefox hint support unverified
- `top-layer.ts:453` [?] — nested hint hides auto popovers; Firefox unverified
- `top-layer.ts:533` [?] — beforetoggle source set on popovertarget hide; Firefox ToggleEvent.source support unverified
- `top-layer.ts:593` [?] — popover type change hides as old type; Firefox unverified
- `top-layer.ts:735` [?] — inapplicable built-in command fires no command event; Firefox unverified
- `top-layer.ts:835` [?] — dialog show()/showModal() fire beforetoggle/toggle, cancelable; Firefox unverified
- `top-layer.ts:865` [?] — dialog focusing steps per Chromium 158; Firefox unverified
- `top-layer.ts:867` [?] — dialog's own autofocus ignored; Firefox unverified
- `top-layer.ts:924` [?] — close-request anti-abuse (second Escape closes); Firefox close watcher rules unverified
- `top-layer.ts:968` [?] — cancelled Escape keydown closes nothing; Firefox unverified

#### other (8: 3 divergence, 5 divergence?)

- `custom-elements.ts:136` [?] — define() in Chromium's order of checks and option/prototype reads; Gecko order observable via getters, unverified
- `errors.ts:17` — error message prefix "Failed to execute 'reload' on 'Location'"; Firefox uses "Location.reload: ..." style
- `html/document-metadata.ts:57` [?] — content-language pragma content taken as-is for :lang(); spec takes first token; Firefox unverified
- `html/embedded.ts:324` [?] — iframe load fired synchronously for initial about:blank, in a task for src/srcdoc; Firefox timing unverified
- `idl-reflection.ts:77` [?] — clamped unsigned long above long range -> max (Chromium) vs default (HTML); Firefox unverified
- `idl-reflection.ts:271` — iframe loading accepts "auto", default "auto"; Firefox has lazy/eager only, missing default "eager"
- `platform/platform.ts:1146` — setDragImage TypeError messages are Chromium's; Firefox wording "DataTransfer.setDragImage: ..."
- `window/window.ts:1195` [?] — timeout set before rAF runs first; Firefox scheduling unverified

### 3. Agreements

Profile-option plumbing (not classified): errors.ts:82; errors.ts:85; errors.ts:86; errors.ts:87; errors.ts:91; errors.ts:96; profile/browser.ts:6; register-globals.ts:532; register-globals.ts:535; window-options.ts:8; window-options.ts:12; window-options.ts:66; window-options.ts:137

- animations/animations.ts: 13 process liveness only, not web-observable
- aria-element-references.ts: 263 HTML reflect-element sets ""
- clone-state.ts: 21 HTML input cloning steps
- css/cssom.ts: 373 import media forwards, CSSOM spec; 757 insertRule default index 0 (spec); 800 legacy rules/addRule, CSSOM spec; Firefox has them; 993 ObservableArray per WebIDL; 1012 adoptedStyleSheets checks per CSSOM
- css/style-declaration.ts: 57 prototype methods, both browsers; 544 CSSOM removeProperty steps; 579 style="" left after emptying (both)
- custom-element-lifecycle.ts: 209 HTML: no registry without browsing context; 428 HTML failed-upgrade state; 573 HTML custom element candidates only
- document-io.ts: 102 HTML: DOMParser doc has no registry
- dom/document.ts: 166 [LegacyUnforgeable] per HTML; 570 HTML meta color-scheme rule; 2232 HTML failed custom element constructor; 2363 HTML radio group insertion steps
- dom/element.ts: 549 scroll clamped after layout, both; 636 getAnimations subtree incl. pseudos, spec; 661 DOMRect floats, CSSOM View
- dom/node.ts: 725 internal insert, not page-patchable (all); 865 internal remove, not page-patchable (all); 934 DOM replace same node; 988 DOM replace mutation record; 1011 DOM replace-all mutation record
- editing/editing.ts: 217 Input Events: no beforeinput for execCommand
- element-internals.ts: 93 any string custom state, spec; 194 NotSupportedError per HTML; 232 setValidity anchor check per HTML
- events/event.ts: 150 case-sensitive getModifierState, UI Events; 421 composedPath empty after dispatch, DOM; 1017 event handler listener slot, HTML; 1362 ErrorEvent cancel = handled, HTML; 1394 unhandledrejection, HTML; 1398 no then() on returned thenable; 1440 unhandledrejection reporting, HTML; 1597 default passive listeners, DOM; 1649 handler slot kept/lost, HTML
- events/media-query-list.ts: 134 MQL change evaluation, CSSOM View
- events/ui-events.ts: 283 empty coalesced events for synthetic
- forms.ts: 399 null submitter, HTML; 878 select form data, HTML
- html-interaction.ts: 176 UA focus events trusted; 744 select event queued, bubbles, HTML; 832 HTML sequential focus starting point; 836 starting point stays live (HTML); 1002 radio group one Tab stop (both); 1056 Tab sequential navigation, HTML; 1116 Tab selects input text (both)
- html/document-metadata.ts: 241 HTML link stylesheet update; 259 disabled attribute on loaded sheet; 296 alternate sheets disabled, HTML/CSSOM; 353 HTMLStyleElement.disabled per HTML; 391 non-CSS type no sheet, HTML; 405 HTML update a style block; 418 style load event in task
- html/form-controls.ts: 343 pattern matched in native code (both); 374 pattern v flag, whole match, HTML
- html/forms.ts: 251 files null for non-file, HTML
- html/html-element.ts: 182 HTML upgrade constructs existing object; 271 HTML set inner text steps; 425 reflect element attribute, HTML; 1210 labels live list identity; 1385 input type change activation, WPT; 1396 HTML click in progress flag; 1633 details toggle task coalescing, HTML
- html/resource-loading.ts: 31 no-quirks requires text/css, HTML
- html/scripting.ts: 256 template tree methods, DOM
- idl-reflection.ts: 516 HTML rendered text fragment
- internal-symbols.ts: 18 no window.happyDOM in any browser
- layout/geometry.ts: 18 live ValidityState, WebIDL
- layout/layout.ts: 454 logical insets mapping, CSS Logical
- layout/observers.ts: 273 gBCR is border box, CSSOM View
- layout/rendering.ts: 260 preferred sheet set name, CSSOM; 265 sheet activation, CSSOM; 314 adopted sheet cascade (spec); 380 unrendered doc after close; 705 invalid pseudoElt empty declaration; 1020 CSS animation/transition events bubble, cancelable
- layout/scrolling.ts: 630 scroll-margin/padding, CSS Scroll Snap
- platform/platform.ts: 217 [LegacyUnforgeable] Location, HTML; 836 desktop orientation lock rejects (both); 1144 WebIDL argument check; 1145 drag image unobservable; 1194 webkitGetAsEntry null (Firefox has it)
- range.ts: 51 getComposedRanges, Selection API; 140 addRange ignores foreign range, spec; 171 boundaries rescoped to host, spec; 529 selectionchange coalescing, Selection API; 1169 selection ignores disconnected nodes, spec; 1170 shadow tree nodes selectable
- register-globals.ts: 839 [LegacyUnforgeable] window.location
- svg/elements.ts: 193 SVGStyleElement.disabled per HTML
- svg/members.ts: 858 SMIL begin methods exist in both; 1080 SVG a focusable (both)
- top-layer.ts: 1051 light dismiss at pointerup, HTML
- window-options.ts: 15 quirks without doctype, HTML; 59 integer timer ids (all browsers)
- window/window.ts: 969 [LegacyUnforgeable] window members; 1086 integer timer ids (all browsers); 1105 shared timer id pool, HTML; 1483 stubbed matchMedia doesn't affect sheets; 1734 report exception, HTML

## Chromium mentions in packages/{vitest,jest-environment,vitest-environment}/src (non-test)

Measured on `0f87ede`, without this phase's changes. Command: `git grep -n -i chromium -- packages/vitest/src packages/jest-environment/src packages/vitest-environment/src ':!*.test.ts' ':!*fixtures*'`.
54 mentions in 16 files: 24 divergences (13 firm, 11 "divergence?"), 30 agreements. vitest-environment/src has none.
The Firefox claims below come from knowledge of Firefox and Playwright's Juggler protocol, not from probing. Anything marked "unverified" needs a Playwright-Firefox probe.

### 1. Per file

| File                                                     | Mentions | Divergences | Agreements |
| -------------------------------------------------------- | -------- | ----------- | ---------- |
| packages/jest-environment/src/index.ts                   | 1        | 0           | 1          |
| packages/vitest/src/browser/commands.ts                  | 3        | 1 (?)       | 2          |
| packages/vitest/src/browser/commands/actionability.ts    | 3        | 3 (?)       | 0          |
| packages/vitest/src/browser/commands/fill.ts             | 9        | 5           | 4          |
| packages/vitest/src/browser/commands/keyboard-session.ts | 1        | 0           | 1          |
| packages/vitest/src/browser/commands/locate.ts           | 1        | 0           | 1          |
| packages/vitest/src/browser/commands/main.ts             | 4        | 0           | 4          |
| packages/vitest/src/browser/commands/upload.ts           | 1        | 1 (?)       | 0          |
| packages/vitest/src/browser/context.ts                   | 5        | 1           | 4          |
| packages/vitest/src/browser/index.ts                     | 5        | 1           | 4          |
| packages/vitest/src/browser/input/caret.ts               | 1        | 1 (?)       | 0          |
| packages/vitest/src/browser/input/keyboard.ts            | 6        | 6 (3 ?)     | 0          |
| packages/vitest/src/browser/input/pointer.ts             | 10       | 4 (3 ?)     | 6          |
| packages/vitest/src/browser/internal-browser.ts          | 1        | 0           | 1          |
| packages/vitest/src/browser/vitest-internals.ts          | 2        | 1           | 1          |
| packages/vitest/src/node/environment.ts                  | 1        | 0           | 1          |
| **Total**                                                | **54**   | **24**      | **30**     |

### 2. Divergences

- `packages/vitest/src/browser/commands.ts:5`: divergence?. This header says commands use "Chromium's event order" and points to input/pointer.ts. It needs a profile branch only if pointer.ts does (see pointer.ts:1/4). Unverified.
- `packages/vitest/src/browser/commands/actionability.ts:129`: divergence?. This models scroll-into-view on CDP `DOM.scrollIntoViewIfNeeded` (CenterIfNeeded per scroll container). Playwright-Firefox goes through Juggler's own scrollRectIntoViewIfNeeded, which I believe uses `scrollIntoView` with a block/inline policy that does not leave partly visible boxes at the nearer edge. Final scroll offsets can differ. Unverified.
- `packages/vitest/src/browser/commands/actionability.ts:217`: divergence?. This is the same scrollIntoViewIfNeeded emulation for clipping scroll containers. It depends on the line 129 result. Unverified.
- `packages/vitest/src/browser/commands/actionability.ts:278`: divergence?. This copies CDP `DOM.getContentQuads`, where an inline `<label>` starts with its first child's quad, so the click lands on the checkbox. Juggler builds quads with Gecko's `getBoxQuads`, which gives only the inline's own fragments, so Firefox likely clicks the label text. Unverified.
- `packages/vitest/src/browser/commands/fill.ts:1`: divergence. The fill()/clear() header promises "Chromium's input events and editing". In Firefox, Playwright's fill also selects all and then calls Juggler insertText (beforeinput/input insertText). The details below differ, so the header has to name the profile.
- `packages/vitest/src/browser/commands/fill.ts:130`: divergence. Chromium inserts multi-line text into a textarea one line at a time: one input per line plus `insertText`/data:null per line break. Gecko's editor most likely inserts the whole string as one `insertText` input with the full data. Unverified.
- `packages/vitest/src/browser/commands/fill.ts:133`: divergence. The per-line input sequence was "Measured ... in Chromium 158" for textarea and contenteditable. It needs a Firefox measurement (see 130).
- `packages/vitest/src/browser/commands/fill.ts:143`: divergence. This is Chromium's contenteditable DOM for multi-line insertText: the first line inline, then `<div>` per line with `<br>` for empty lines, whatever the white-space. Gecko's insertText of "\n" into contenteditable most likely produces `<br>` line breaks (or follows white-space: pre), not `<div>` paragraphs. Unverified.
- `packages/vitest/src/browser/commands/fill.ts:147`: divergence. The contenteditable result and caret placement were "Measured in Chromium 158". They need a Firefox measurement.
- `packages/vitest/src/browser/commands/upload.ts:20`: divergence?. This is Chromium's extension-to-MIME table. Firefox's MIME service differs on some entries (for example `.ico` gives `image/vnd.microsoft.icon`, and `.wav`/`.md` may give `audio/x-wav`/empty). Juggler passes paths to Gecko, which picks the type. Unverified per entry.
- `packages/vitest/src/browser/context.ts:37`: divergence. `server.browser: "chromium"` is exposed to tests (`server.browser`). A Firefox profile must report `"firefox"`.
- `packages/vitest/src/browser/index.ts:183`: divergence (doc). The public JSDoc says the provider acts "with Chromium's input semantics". It must name the active profile.
- `packages/vitest/src/browser/input/caret.ts:1`: divergence?. These are Chromium's caret defaults: ArrowUp on the first line goes to 0, ArrowDown on the last line goes to the end, and ArrowLeft/Right collapse a selection. Firefox on Linux/Windows likely does not jump to the start/end on the first/last line (a macOS-only convention in Gecko). Unverified.
- `packages/vitest/src/browser/input/keyboard.ts:1`: divergence?. The key descriptions come from Playwright's shared US layout, but real Firefox `keyCode`s differ for `;` `=` `-` (59/61/173 vs 186/187/189). It is unknown whether Juggler keeps Playwright's keyCode or Gecko recomputes it. Unverified.
- `packages/vitest/src/browser/input/keyboard.ts:3`: divergence. "Chromium 158's default actions" for keys (text edits, undo, Tab, activation, implicit submission) need a Firefox set (see 401/457).
- `packages/vitest/src/browser/input/keyboard.ts:6`: divergence. "Probed against Chromium 158", plus docs/design/editing.md. These need Firefox probes.
- `packages/vitest/src/browser/input/keyboard.ts:280`: divergence?. Space arms a button on keydown and activates it on keyup; a cancelled keydown or a focus move cancels. Gecko also activates on keyup, but its handling of a cancelled keydown or keyup and of a focus move in between differs historically. Unverified.
- `packages/vitest/src/browser/input/keyboard.ts:401`: divergence. Chromium's keydown defaults: Tab, Backspace/Delete (Ctrl=word), Arrow/Home/End caret, Ctrl+A/Z/Shift+Z/C/X/V, and Enter-on-link click on keydown with no keypress. Firefox activates links from Enter's keypress, not keydown, so a keypress fires. Its Ctrl+Backspace/caret/selectAll details and its Ctrl+Y redo also need checking. Partly unverified.
- `packages/vitest/src/browser/input/keyboard.ts:457`: divergence?. Chromium's keypress defaults: Enter clicks button-like inputs except checkbox/radio, Enter fires insertLineBreak beforeinput then implicit submission, and contenteditable gets insertParagraph (insertLineBreak with Shift). Gecko is broadly similar (its defaultParagraphSeparator is `div`), but it is unverified whether Gecko fires beforeinput insertLineBreak on an `<input>` before submission.
- `packages/vitest/src/browser/input/pointer.ts:1`: divergence?. This is Chromium's boundary-event order: pointerout, pointerleave (inner to outer), pointerover, pointerenter (outer to inner), then the mouse equivalents, then pointermove/mousemove. Gecko follows the same spec shape, but its relative order of the mouse boundary events and pointermove differs in edge cases (and it dispatches pointerleave/mouseleave per ancestor). Unverified.
- `packages/vitest/src/browser/input/pointer.ts:4`: divergence?. This is the same event-order statement as line 1.
- `packages/vitest/src/browser/input/pointer.ts:81`: divergence?. Chromium dispatches pointer events but no mouse events or clicks to disabled form controls and their descendants. Firefox has shipped the spec change at different times (mouse events except click/mousedown/mouseup now reach disabled controls; older Gecko sent nothing at all, not even pointer events), so the event set differs. Unverified for the Playwright-Firefox version.
- `packages/vitest/src/browser/input/pointer.ts:177`: divergence?. Double-click word selection (`[\p{L}\p{N}_]` word chars) and triple-click whole-text selection. Gecko's word selection follows `layout.word_select.stop_at_punctuation` / `eat_space_to_next_word`, and its triple-click in a textarea selects the line or paragraph, so the boundaries can differ. Unverified.
- `packages/vitest/src/browser/vitest-internals.ts:126`: divergence. `browserConfig.name: "chromium"` is the browser-mode config the client reads. A Firefox profile must use `"firefox"`.

### 3. Agreements

- **packages/jest-environment/src/index.ts**: 18, [LegacyUnforgeable] window members are spec'd (Firefox matches).
- **packages/vitest/src/browser/commands.ts**: 3, framing: the action point and actionability are Playwright's own; 248, "Chromium mode" means the replaced provider.
- **packages/vitest/src/browser/commands/fill.ts**: 23, change fires on blur after a user edit (both browsers); 46, change dispatched before blur (Gecko does the same); 108, `select()` queues a select event (spec'd); 119, caret ends after the inserted value (both).
- **packages/vitest/src/browser/commands/keyboard-session.ts**: 7, routes to keyboard.ts, no behavior of its own.
- **packages/vitest/src/browser/commands/locate.ts**: 150, the Chromium-mode locator error text, which the Firefox iframe shares.
- **packages/vitest/src/browser/commands/main.ts**: 2, 7, 93, 191, the main-process command runner mirrors Chromium mode (provider, not browser).
- **packages/vitest/src/browser/context.ts**: 55, perf: cheap "inside Chromium" (any browser); 82, perf note on selector generation; 87 and 92, "as in Chromium mode" means the provider's timing.
- **packages/vitest/src/browser/index.ts**: 52, real browser mode evaluates deps per file; 184, commands run in the main process (provider); 215, integer timer ids (Firefox too); 236, main-process commands as in browser mode.
- **packages/vitest/src/browser/input/pointer.ts**: 8, focus on mousedown (Gecko on Linux too; macOS Gecko skips focusing buttons); 146, :focus-visible, close requests and light dismiss are spec'd and alike; 175, caret at the press point (same in both); 222, Playwright passes clickCount as detail (both); 240, contextmenu on press (Linux Gecko too; Windows is on mouseup in both); 261, click/auxclick as PointerEvent (Gecko shipped it, version unverified).
- **packages/vitest/src/browser/internal-browser.ts**: 11, perf: pretty-format "cheap inside Chromium".
- **packages/vitest/src/browser/vitest-internals.ts**: 100, testPath as browser mode passes it.
- **packages/vitest/src/node/environment.ts**: 394, integer timer ids (Firefox too).

## Added after the inventory

Mentions added since `0f87ede`, classified the same way (unverified in Firefox unless noted).

- Pointer Lock (`packages/runtime/src/events/pointer-lock.ts`, `dom/document.ts`,
  `dom/element.ts`): divergence?. The lock follows headless Chromium 158: a request needs no
  user activation, is granted on a later task, the promise settles before `pointerlockchange`,
  a document holding the lock moves it at once, and `unadjustedMovement: true` rejects with
  `NotSupportedError`. Gecko asks for the document to be focused and may refuse a request
  without user activation; whether its `requestPointerLock` returns a promise depends on the
  version. `requestPointerLock.length` 0 is IDL (agreement).
- `events/ui-events.ts` `movementX/Y` as WebIDL `long`s: divergence?. Pointer Lock 2.0 makes
  them doubles; Gecko's are longs too as far as known.
- `packages/vitest/src/browser/input/pointer.ts`: movement in whole pixels from the previous
  move (truncated positions, none on the first move), and while locked no boundary events and
  a frozen position: divergence? (Gecko's movement comes from its own widget events).
- `packages/vitest/src/browser/commands/actionability.ts`: locator actions wait while the
  pointer is locked because Playwright's Chromium hit check sees the root element:
  divergence? (Playwright's Firefox checks the hit through Juggler).
