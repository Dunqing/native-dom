# Code structure

A plan to reorganize the code so new browser profiles and web APIs each have one place to
go. Nothing here is implemented yet; each phase below is a separate task that waits for a
go from the user.

## Goals

- **One place per feature.** A web API (an interface, or a feature such as dialogs or
  Web Animations) lives in one runtime module or folder, with its tests next to it, and
  its native side in one native-core module.
- **Profiles as a seam, not branches.** Chromium-specific code sits in profile files that
  a Firefox profile can mirror ([browser-profiles.md](browser-profiles.md)), instead of
  being spread over about 520 "Chromium" mentions in 80 files.
- **Small files.** No source file over about 2,000 lines, so parallel tasks rarely edit
  the same file.
- **No behavior or API change.** Package `exports`, built entry names (`dist/index.js`,
  `dist/register.js`, `dist/internal.js`), the napi surface and `index.d.ts` stay as
  they are. Every phase is moves and splits only.

## Current structure

Measured on `6c028a0`. Lines include tests unless noted.

| Package                       | Lines | Notes                                                                 |
| ----------------------------- | ----: | --------------------------------------------------------------------- |
| `packages/runtime`            | 73.9k | 94 files in one flat `src/`; 17.8k lines of tests in 13 files         |
| `packages/native-core`        | 36.9k | Rust modules `document/`, `query/`, `parser/`, `stylo/`, `layout/`    |
| `packages/vitest`             | 10.9k | `src/` (Node environment) and `src/browser/` (browser mode)           |
| `packages/bench`              |  9.0k | real-world harness, happy-dom comparison, WPT runner, microbenchmarks |
| `packages/oxlint-plugin`      |  2.8k |                                                                       |
| `packages/jest-environment`   |  0.7k |                                                                       |
| `packages/vitest-environment` |     2 | alias                                                                 |

Largest files:

| File                                   | Lines | What's in it                                                                                                                                            |
| -------------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runtime/src/index.ts`                 | 17.3k | 172 classes (Window, Node, Document, Element, every HTML/SVG/MathML element, canvas, media, text tracks), 179 top-level functions, 62 Chromium mentions |
| `runtime/src/runtime-elements.test.ts` |  6.2k | element tests of every kind                                                                                                                             |
| `native-core/src/stylo/mod.rs`         |  4.9k | the `StyleEngine` impl (2.1k lines), state snapshots, serialization, Chromium value patches, restyle traversal, tests                                   |
| `runtime/src/svg.ts`                   |  3.9k | SVG DOM types; the SVG element classes themselves are in `index.ts`                                                                                     |
| `runtime/src/runtime-platform.test.ts` |  3.6k |                                                                                                                                                         |
| `native-core/src/lib.rs`               |  2.9k | all 252 `#[napi]` items: document, tree, CSSOM, style, layout, selector state                                                                           |
| `runtime/src/css.ts`                   |  2.8k | CSSOM and `CSSStyleDeclaration`                                                                                                                         |
| `runtime/src/events.ts`                |  2.7k | every event interface and dispatch                                                                                                                      |
| `bench/src/realworld.ts`               |  2.6k | the real-world runner, install checks and reporting                                                                                                     |

Hot spots:

- **`index.ts` is both the barrel and the core.** It holds 2.3k lines of helpers, then
  `Document` (3.0k lines with its helpers), `HTMLElement` (1.7k), `Node` (1.7k),
  `Window` (1.5k), `Element` (1.4k) and about 165 smaller classes (5.7k). Nineteen
  modules import values from it, and it imports 18 of them back (`wrapper-factory`,
  `forms`, `rendering`, `top-layer`, `element-internals` and others), so most runtime
  modules are part of one import cycle. Any feature that
  adds an element, a `Window` member or a `Document` member edits this file; t209-t214
  all would.
- **Chromium behavior has no home.** The inventory in
  [browser-profiles.md](browser-profiles.md) lists 214 mentions in native-core (most in
  `stylo/mod.rs`, `stylo/declarations.rs`, `ua.css`, `stylo/carried.rs`,
  `layout/replaced.rs`), 260 in the runtime and 49 in the Vitest package.
  `patch_chromium`, `chromium_transform`, `chromium_rotation`, `chromium_number` and
  `chromium_font_shorthand` sit between generic serialization code in `stylo/mod.rs`.
- **`lib.rs` is the whole binding.** Every native feature adds its export there, next to
  unrelated ones, with `#[cfg(feature = "stylo")]` and `#[cfg(feature = "layout")]`
  repeated per item.
- **Tests are grouped by test file, not by feature.** A feature's tests are spread over
  `runtime-elements`, `runtime-platform` and `runtime-events`.
- **Vitest's command layer.** `browser/commands.ts` (1.1k lines) holds clipboard, drag,
  select, upload and Chromium input details together; `pointer.ts` and `keyboard.ts` are
  already split out.
- **Duplicated helpers.** The unforgeable-location helper that vitest-1 v12 reported is
  already deduplicated (`9f756f6`); the backlog entry can close. No other duplicate of
  that size was found; phase R3 looks for small ones (string and number helpers) while
  moving files.

Already in good shape, not changed: native-core's `document/`, `query/`, `parser/` and
`layout/` modules (each file under 1.4k lines), the `jest-environment` package, and
`tests/compat/` for WPT and happy-dom expectations.

## Target layout

### Runtime

`src/index.ts` becomes the export list only. Classes move into folders by area:

```
src/
  index.ts            exports only (same names as today)
  register.ts, internal.ts
  dom/                Node, Element, Document, CharacterData, Text, Comment,
                      DocumentFragment, ShadowRoot, Attr, collections, traversal, ranges,
                      mutation, tree links, slots, custom elements
  html/               one file per element group: forms (input, select, textarea, button,
                      form, label, output, meter, progress), media (+ text tracks), table,
                      embedded (iframe, img, object, canvas), dialog-popover, text-level,
                      document-metadata; plus element-names, idl-reflection
  svg/                SVG element classes (moved from index.ts), svg.ts, svg-geometry.ts
  mathml/
  css/                css.ts split into CSSOM rules and CSSStyleDeclaration,
                      css-properties.generated.ts
  events/             events.ts split per interface family, event-init, pointer capture
  editing/            editing, selection-modify, clipboard state
  animations/         animations.ts (t209 extends it here)
  layout/             geometry, scrolling, visual viewport, observers, rendering
  window/             Window, register-globals, host-globals, window-options,
                      window-reset, history, location
  platform/           navigator, cookies, XMLHttpRequest, File, FileReader, FormData
  profile/            chromium.ts: values and implementations that differ by browser
```

Rules:

- Base classes (`Node`, `Element`, `HTMLElement`, `Document`) don't import element
  subclasses. `wrapper-factory.ts` already maps tag names to classes; subclass modules
  register their constructors in its table, and `index.ts` imports them for that side
  effect after the base modules. This removes the cycle through `index.ts`.
- A web API's tests go next to it (`html/dialog-popover.test.ts`), replacing the
  per-kind `runtime-*.test.ts` files. Cross-cutting suites (`runtime-node-lifetime`,
  `runtime-threads`, `runtime-compile-cache`) stay in `src/` as today. So do
  `runtime-layout` (the tests that need the `layout` binding feature, skipped without it)
  and `runtime-query` (selector caches and query result storage across element kinds).
  Tests sit at the top level of their file (no wrapping `describe` per file), and a test
  that exercises several modules goes next to the one whose behavior it asserts.
- `profile/chromium.ts` holds what browser-profiles phase 1 classifies as a real
  divergence: `navigator` values, API availability lists, event details. Hot paths get an
  implementation installed once at window setup, as browser-profiles.md requires, not a
  branch per call. A Firefox profile adds `profile/firefox.ts` beside it.

### Native core

```
src/
  lib.rs              module list, init, feature gates
  napi/               the #[napi] surface, split by area: document.rs (tree, traversal,
                      ranges, iterators), tree.rs (mutation, attributes, serialization),
                      query.rs (selectors, ids, names, forms), state.rs (selector, form,
                      dialog, popover state), cssom.rs (sheet, rule and declaration
                      classes), style.rs (stylo_*), layout.rs (layout_*), lifetime.rs
                      (wrappers, freeing)
  stylo/
    mod.rs            module list, shared types and carrier helpers
    engine/           StyleEngine: mod.rs (struct, sheets, flush), sync.rs (side
                      table, slots), invalidation.rs (:has()), animation.rs (timeline),
                      values.rs (computed and resolved values)
    state.rs          attribute snapshots, element state, focus-within
    traversal.rs      RecalcStyle
    serialize.rs      serialize_property, shorthands
    device.rs         make_device, font metrics
    profile/
      mod.rs          the profile module list; t206 adds the profile enum read from
                      the process OnceLock
      chromium.rs     Chromium prefs, patch_chromium and the chromium_* helpers,
                      font-family syntax and longhand order from declarations.rs
    ua/               shared rules plus labeled Chromium rules (after t204);
                      firefox.css arrives with t207
    tests.rs
```

`layout/replaced.rs` and `stylo/forms.rs` keep their structure; their Chromium intrinsic
sizes move into a table that browser-profiles phase 4 can key on the profile.

napi-rs accepts several `#[napi] impl` blocks for one class (confirmed in N1 on napi
3.10.5). The order of the `mod` declarations in `napi/mod.rs` decides the order of a
class's members in the generated `index.d.ts`, so each `mod` stands alone (rustfmt sorts
adjacent ones); a new napi module goes where its members should appear, and the change
diffs `index.d.ts`.

The Chromium resolved values that are `Declarations` methods (`chromium_outline`,
`chromium_text_emphasis`, `chromium_animation`) and the Chromium widths in `carried.rs`
stay in place: moving them needs field visibility changes, and browser-profiles phase 1
decides which are real divergences.

### Vitest package

```
src/
  index.ts, config.ts       shared: nativeDom(), options
  reset.ts, internal.ts,    built entries, loaded by path or package subpath
  testing-library-cleanup.ts
  node/                     environment, reuse-pool, file-reset, young-generation
  browser/                  index.ts, context, setup, vitest-internals, layout-check, and
                            the other built entries (commands.ts, commands-public.ts, ...)
    commands.ts             the command table and dispatcher
    commands/               locate, actionability, click, fill, keys, select, upload,
                            drag (dragAndDrop), cdp (the cdp() session), support (timers,
                            NeedsBrowserError), main (project commands run in Vitest's
                            main process)
    input/                  pointer.ts, touch.ts, drag.ts, keyboard.ts, caret.ts (Chromium
                            semantics labeled; browser-profiles phase 6 adds Firefox's here)
```

The exports map and built file names stay the same. Each `vp pack` entry's path is its
built file name, so the entries stay where they were: `testing-library-cleanup.ts` stays in
`src/` (`config.ts` adds `dist/testing-library-cleanup.js` to `setupFiles` by path), and
`browser/commands.ts` stays as the command table next to `commands/` instead of becoming
`commands/index.ts`. Clipboard shortcuts are in `commands/keys.ts`, too small for a file of its own. The split changes one
declaration file: the command declarations, shared by `commands.d.ts` and
`commands-public.d.ts`, are in a `commands-<hash>.d.ts` chunk both re-export (same names
and declarations as before).

### Tests and bench

- Runtime tests move next to their modules (above). Vitest's browser fixtures stay in
  `packages/vitest/test/`.
- `bench/src/realworld.ts` splits into runner, install check and report modules. The
  happy-dom comparison, WPT runner and microbenchmarks stay where they are.
- `tests/compat/` stays; browser-profiles phase 5 adds per-profile pass records there.

## Migration

Each phase is one task and one or more commits of moves and splits, no behavior change.
Each lands with the AGENTS.md gate, plus the native-core jobs when it touches
`packages/native-core`. A phase that moves hot-path code (marked "timed") also runs the
no-regression check before landing (decisions.md 2026-12-02 ~01:45): timing and peak
PSS against the parent commit on two real-world suites, with an A/A control, following
[performance.md](performance.md). Moving runtime code changes how Rolldown bundles it: a
module left in a cycle can be wrapped in a lazy initializer, which adds a check on every
access. Each runtime phase therefore also compares `dist/index.js` with the parent's
for new init wrappers, and checks that `Window` setup registers globals in the same
order (WPT and happy-dom upstream catch a change there). In native-core, moving small hot
helpers out of the module that calls them can cost a few percent under the release
profile (16 codegen units, thin-local LTO): element-plus lost about 3% in N2 until the
helpers got `#[inline]` (t217).

Load order. An element module extends `HTMLElement`, `SVGElement` or `Element` when it
loads, so those classes must exist before it does. If `index.ts` kept them and imported the
element modules, ES modules would run the element modules first and fail. R1 therefore
moved the rest of `index.ts` into `core.ts`, and R2 split `core.ts` into `dom/` (`Node`,
`Document`, `Element`, character data, `DocumentType`, `DocumentFragment`, `ShadowRoot` and
their helpers), `window/` (`Window` and its helpers) and `html/html-element.ts` (with the
form-control, style sheet and script helpers beside it). The rule from R1 stays: a module
imports a class it extends, and any helper it uses, from that class's module; it imports
every other DOM class from `index.ts`, and uses it only inside functions. Without the
imports through `index.ts`, the runtime's import graph has no cycle (R5 removed the last
ones, below), so every base class loads before its subclasses. Removing the imports through
`index.ts` as well would mean late binding in every module that names an element class,
which is not a move, so `index.ts` stays the one place that cycles go through. `index.ts`
keeps only the exports: the modules its first exports name load first, each after the
modules it imports, then the DOM core, then the element modules. Statements that run at load time and touch classes from several element modules run in
`html/legacy-reflection.ts`, which `index.ts` loads last, in the order `index.ts` ran them,
so each prototype keeps the order of its properties.

`Document` stays one class of about 3,000 lines in `dom/document.ts`. It has 126 private
members (`#` fields and methods) that most of its methods use, and private members can't
be used outside the class body, so a split needs accessor functions for private state
(an extra call on hot paths such as wrapping and queries) or a change to the prototype
chain; neither is a move. `wrapper-factory.ts` keeps its `switch` over tag names:
registration by the element modules would not remove a cycle while other modules import
element classes through `index.ts`, and it changes the `createElement` hot path, so it is
a separate, timed change.

R3 moved the remaining modules into `css/`, `events/`, `editing/`, `animations/`,
`layout/`, `platform/` and `svg/`, and split the three large ones without creating a cycle
between their parts:

- `css.ts` into `css/typed-om.ts`, `css/css-namespace.ts` (the `CSS` object, the style
  mutation version, style-relevant attributes), `css/style-declaration.ts` and
  `css/cssom.ts`. Style sheets and their rules stay together in `cssom.ts`: an `@import`
  rule creates a sheet and a sheet builds its rules, so apart they would import each other.
- `events.ts` into `events/event.ts` (`Event`, `EventTarget`, dispatch and error
  reporting), `events/event-types.ts`, `events/ui-events.ts` and
  `events/media-query-list.ts`. `Event` and `EventTarget` share a file because the event
  path code checks `instanceof EventTarget`, and error reporting creates `ErrorEvent` and
  `PromiseRejectionEvent`, which therefore live in `event.ts` too; every other event
  interface extends `Event` when its module loads, so `event.ts` must not import them.
- `svg.ts` into `svg/values.ts` (lengths, numbers, strings and their animated forms),
  `svg/coordinates.ts` (points, rects, angles), `svg/transforms.ts` (matrices, transforms,
  `preserveAspectRatio`) and `svg/members.ts` (the per-interface member tables), with
  `svg-geometry.ts` as `svg/geometry.ts`.

`events/event.ts` no longer imports `FormData` (only `ui-events.ts` does), so it now loads
before the modules that the form-data cycle pulled in ahead of `events.ts`. Its load-time
statements touch only its own classes, and the own-property order of every exported class,
a `Window` and its `document` is unchanged. Cycles left after R3: `events/ui-events.ts`
with `forms.ts` and `platform/form-data.ts`; `custom-element-lifecycle.ts` with
`custom-elements.ts`; `layout/layout.ts`, `layout/rendering.ts`, `layout/scrolling.ts`
and `svg/geometry.ts`; `html/canvas.ts` with `html/media.ts`.

R5 removed them, so `load-order.ts`, which loaded the modules in the order `core.ts` had
(only that order worked while they were in cycles), is gone:

- `FormData` no longer imports `forms.ts`: `forms.ts` installs the entry-list steps
  `new FormData(form)` needs (`setFormEntryList`) when it loads.
- The map from custom element constructors to definitions is in
  `custom-element-definitions.ts`, which `custom-elements.ts` writes and
  `custom-element-lifecycle.ts` and `HTMLElement` read.
- `applyElementScroll` and its argument parsing moved from `layout/rendering.ts` to
  `layout/scrolling.ts`, and `svg/geometry.ts` installs `svgClientRect` in
  `layout/layout.ts` (`setSvgClientRect`), which calls it only for elements without a
  layout box.
- `html/media.ts` imports `HTMLCanvasElement` from `index.ts`, as the rule above says (it
  only checks `instanceof`).

A module that must not be imported by a module it imports installs its function in it at
load (a setter next to the variable), rather than importing it back. Without
`load-order.ts` the modules load in a different order; only statements that touch their
own module's objects moved relative to each other, and the own-property order of every
exported class, a `Window` and its `document` is unchanged.

| Phase                                              | Estimate                                                                 | Done when                                                                                                                                                                                                                                                       | Files                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| N1. Split the napi surface                         | 1 day                                                                    | `lib.rs` under 300 lines; `napi/` by area; generated `index.d.ts` byte-identical; native-core jobs pass                                                                                                                                                         | `native-core/src/lib.rs`, `src/napi/`  |
| N2. Split `stylo/mod.rs` (timed)                   | 1-1.5 days                                                               | no `stylo/` file over 2k lines; Chromium helpers in `stylo/profile/chromium.rs`; full WPT 0 unexpected; timing/PSS within noise                                                                                                                                 | `native-core/src/stylo` (not `ua.css`) |
| R1. Element subclasses out of `index.ts` (timed)   | 2-3 days, 3 commits (SVG and MathML, media and canvas, the rest of HTML) | the about 165 subclasses in `html/`, `svg/`, `mathml/`, registered through `wrapper-factory`; `index.ts` about 5.7k lines shorter; no new init wrappers; full WPT and happy-dom upstream 0 unexpected, real-world 14/14                                         | `runtime/src`                          |
| R2. Core classes into `dom/` and `window/` (timed) | 2-3 days                                                                 | `Node`, `Element`, `HTMLElement`, `Document` (split by area, none over 2k lines) and `Window` moved; `index.ts` is exports only; no runtime import cycle (checked with a cycle report); WPT, happy-dom upstream, real-world, browser-mode pass counts unchanged | `runtime/src`                          |
| R3. Group the remaining modules                    | 0.5-1 day                                                                | `css/`, `events/`, `editing/`, `animations/`, `layout/`, `platform/`; `css.ts` and `events.ts` split under 2k lines; small duplicate helpers merged                                                                                                             | `runtime/src`                          |
| R4. Tests next to their modules                    | 1 day                                                                    | `runtime-elements`, `runtime-platform`, `runtime-events`, `runtime-core` split by area; same test count before and after                                                                                                                                        | `runtime/src/*.test.ts`                |
| V1. Vitest `node/` and `browser/` folders          | 0.5-1 day                                                                | layout above; `commands.ts` split; exports map unchanged; browser-mode pass counts unchanged                                                                                                                                                                    | `packages/vitest/src`                  |
| B1. Split `realworld.ts`                           | 0.5 day                                                                  | runner, install check and report modules; `bench:real` output unchanged on one suite                                                                                                                                                                            | `packages/bench/src`                   |

Total: about 9-12 days of worker time. R1-R2 run in order, then R3 and R4; N1-N2, V1 and B1 are
independent of them and of each other.

Profile seams: N2 moves the existing Chromium helpers into `stylo/profile/chromium.rs`
without changing them, and R2 creates `runtime/src/profile/chromium.ts` for the values
`platform.ts` holds today. Deciding which of the 520 mentions are real divergences stays
browser-profiles phase 1 (t206).

## Order and conflicts

- **After the release, before the feature work.** The release (t190, t191, t203) and
  t204 (editing `ua.css`) come first; no phase starts while t204 runs. The phases then
  run before t206-t212 and t214, which would otherwise add to the same large files:
  N1-N2 before t206 and t207, R1-R3 before t208-t211 and t214, V1 before
  browser-profiles phase 6. t213 is research only and can run alongside.
- **Moving `ua.css` into `stylo/ua/`** waits for t204 to land, and is done in N2 only if
  t207 hasn't started.
- **Running tasks.** A move conflicts with every unlanded branch that edits the moved
  code. Each phase checks the board for running tasks in its files before starting, and
  lands in one push, so a running task rebases once.
- **Public API.** The exports maps, built entry names, the napi names in `index.d.ts`
  and the runtime's exported names are compared before and after each phase
  (`pack --dry-run` file lists, `typecheck:dts`, the `test:consumer` run).

## Open questions

1. Go or no-go for the reorganization, and which phases (all, or only N1, N2, R1 and R2,
   which carry most of the benefit).
2. Order: all phases before t206-t214 (delays them by about 9-12 days of worker time),
   or each phase just before the first task that needs it.
3. Tests next to modules (R4), or keep one `test/` folder per package.
4. Whether the profile seams (`stylo/profile/`, `runtime/src/profile/`) are created by
   this reorganization, as proposed, or by t206.
