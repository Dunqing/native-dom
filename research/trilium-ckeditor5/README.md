# Trilium ckeditor5 in browser mode (t751)

TriliumNext/Trilium a85fb8cb65, `packages/ckeditor5` (232 files, 3,324 tests), copied with `packages/commons` into a standalone pnpm workspace with Trilium's pins (vitest 5.1.2, playwright 1.66.0, ckeditor5 49.2.1, mathlive 0.111.4, katex 0.19.1) and its `tsconfig.base.json`. Native-dom main 4566ea5, release binding (layout), packed and installed from tarballs. Chromium 158.0.8127.88 (headless shell 1243, linked as revision 1259 for Playwright 1.66). Node 22.23.5, 4-core cloud container. `trilium-config/vitest.native.config.ts` is the report's setup: `nativeDomBrowser()`, `pool: "forks"`.

## Runs

| Run                                                               | Pass  | Fail | Skipped | Wall  |
| ----------------------------------------------------------------- | ----- | ---- | ------- | ----- |
| Chromium 158                                                      | 3,323 | 1    | 0       | 169 s |
| native-dom 4566ea5                                                | 2,988 | 93   | 243     | 395 s |
| + browser resolve conditions, content alt text, ivya alt text (1) | 3,055 | 51   | 217     | 172 s |
| + `/@fs/` stylesheets read from disk (2)                          | 3,165 | 159  | 0       | 150 s |

(1) `vitest.native-c.config.ts` (conditions), commit c645d96 (Stylo pref), `ivya-alt-text.diff` (patched `@vitest/browser` locators in node_modules). No test went from pass to fail; 42 failures pass and 26 skipped tests run and pass. One debug spec is excluded from the counts.
(2) `runtime-fs-stylesheet.diff` (patched runtime dist). The 217 skipped tests run: about 109 pass and 108 fail. Many of those 108 load the sheet in `beforeAll` and hit the first-flush bug below, so they overstate what a real fix leaves.

The report had 127 failures on 0.0.12; 4566ea5 has 93. emoji_mention (6 in the report) passes here.

Data: `data/*.json.gz` (Vitest JSON reports), `data/diff.txt` (per-file status changes, Chromium to native-dom 4566ea5), `data/failures.txt` (first line of each failure). Repros: `repro/` (run with `vitest.config.ts` for Chromium and `vitest.native.config.ts` for native-dom).

## (a) Vite-served stylesheets: native-dom gap

`import url from "ckeditor5/ckeditor5.css?url"` gives `/@fs/<abs path>`, so the link's href is `http://localhost:3000/@fs/...`. `docs/design/resources.md` loads only `data:` and same-origin `file:` sheets, so the link fires `error` and the specs skip (`repro/src/a-stylesheet-url.spec.ts`). Nothing listens on the tester's origin in native-dom browser mode.

What Vite serves for the link equals the file: `transformRequest(id + "?direct")` returned ckeditor5.css byte for byte except the stripped `sourceMappingURL` comment.

Proposal (fits `resources.md`: in-process, synchronous, browser mode only, as images load `http:` only in browser mode):

- In browser mode, map URLs on the tester's origin to files as Vite's static rules do: `/@fs/<abs>`, `/<path>` under the Vite root, then `publicDir`, within `server.fs.allow`. Read a `.css` file synchronously, for links and `@import`.
- A sheet Vite would transform (Sass, Less, Stylus, a project PostCSS config with plugins) fires `error` as now, with a documented gap. Full fidelity needs an RPC to the main process's `environments.client.transformRequest(url + "?direct")`, which makes link loading asynchronous; not proposed.
- Cost: about 100 lines (the plugin passes root, publicDir and fs.allow to the runtime as an internal option; `readLinkedStylesheet` and the `@import` reader consult it), tests, a `resources.md` section. The same mapping would serve `import png from "./a.png"` images, which fetch `http://localhost:3000/src/a.png` today (not checked).

## (b) MathLive: native-dom bug

`nativeDomBrowser()` turns `browser.enabled` off, so Vitest resolves test files with its Node-mode conditions (`getDefaultResolveOptions`: Vite's server conditions without `module`). Chromium mode resolves with the client conditions (`browser`). mathlive's `exports` has `node` → `mathlive-ssr.min.mjs`, 7 exports, no `customElements.define`, so `<math-field>` is never defined, `whenDefined` never settles, and `initVirtualKeyboardInCurrentBrowsingContext` is undefined (`repro/src/b-mathlive.spec.ts`: 7 exports, `undefined`).

Fix: in `nativeDomBrowser()`, resolve with the client conditions (`browser`, `development|production`; Vitest drops `module` for a reason that still holds). `dependency-copies.ts` already compares the client conditions with Node's and inlines packages whose dependencies diverge, so externalized dependencies stay consistent. Evidence: aliasing `mathlive` to `mathlive.mjs` takes the math folder from 40 failed + 26 skipped to 6 failed (225 tests); the conditions change over the whole suite broke no test. Cost: about 10 lines, a test, a `vitest-integration.md` entry. Risk: packages whose browser builds need APIs native-dom lacks, and more inlined packages (transform time). Check the monitor browser projects (vuetify, bits-ui, umbraco-ui, bootstrap, preact, vueuse, base-ui-solid) before landing.

## (c) collapsible_headings click and hover timeouts: native-dom bug and a Vitest bug

The arrow is `::after { content: "\ea50" / "" }` inside `@supports (content: "x" / "")`, so the accessible name is "Beta". Two causes:

1. Stylo's Servo build leaves `content` alt text behind `layout.css.content.alt-text.enabled` (off). Native-dom answers `CSS.supports('content: "x" / ""')` false and computes `"\ea50"`; Chromium 158 computes `"\ea50" / ""`. Fix: one `set_pref!` line in `stylo/profile/mod.rs` (c645d96), a test, and a WPT run of the css-content folders if in the manifest.
2. Vitest's in-page locator engine (ivya, `Nt` in `@vitest/browser/dist/locators-*.js`) returns pseudo content verbatim: no alt text, no `visibility` check. In Chromium mode `userEvent.click(locator)` resolves the locator in Playwright 1.66, whose `parseCSSContentPropertyAsString` reads the alt text. Native-dom runs clicks through ivya. Chromium's own ivya also fails `getByRole("heading", { name: "Beta", exact: true })` there (`repro/src/c-accname.spec.ts` fails on Chromium for every pseudo case). Fix: report upstream (ivya should port Playwright's alt-text parsing; it also affects `expect.element` in Chromium mode); a native-dom patch in `browser/locators.ts` would patch Vitest internals.

With both (pref + local ivya patch), collapsible_headings goes from 11 to 3 failures. The 3 left: `Selection.toString()` (below), "label intercepts pointer events" (hit testing) and the arrow position with the plain heading style (geometry, (e)).

## (d) cdp Emulation: documented limitation, implementable

`Emulation.setEmulatedMedia` and `Emulation.setTouchEmulationEnabled` throw `NeedsBrowserError` (README). One test each.

- `setEmulatedMedia({ media, features })` maps onto the runtime's device settings (`mediaType`, `prefersColorScheme`, `prefersReducedMotion`; `window-options.ts`, `layout/rendering.ts`). About 40 lines and tests.
- `setTouchEmulationEnabled` needs `(pointer: coarse)`, `(any-pointer: coarse)`, `(hover: none)` and `navigator.maxTouchPoints`. Stylo's Servo `Device` has `set_primary_pointer_capabilities` and `set_all_pointer_capabilities`; native-dom leaves them at defaults (`stylo/device.rs:185`). About 100 lines across Rust and TypeScript.

## (e) Caret and geometry: native-dom gap (overlaps t741)

`Range.getBoundingClientRect()` returns an empty rect and `getClientRects()` an empty list (`runtime/src/range.ts:1070`), and `caretRangeFromPoint` and `caretPositionFromPoint` don't exist. `docs/design/layout-precision.md` records this as planned work. `repro/src/e-geometry.spec.ts`, 16px/20px monospace in a 200px box:

| Read                                      | Chromium 158                  | native-dom                    |
| ----------------------------------------- | ----------------------------- | ----------------------------- |
| wrapped span `getClientRects()`           | 3 rects, x 67/0/0, heights 19 | 3 rects, x 67/0/0, heights 18 |
| collapsed range `getBoundingClientRect()` | `[67, 0, 0, 19]`              | `[0, 0, 0, 0]`                |
| span-contents range `getClientRects()`    | 3 line rects                  | `[]`                          |
| `caretRangeFromPoint(x+50, y+30)`         | text node, offset 19          | not a function                |

The failing caret specs read these: inline_widget_caret (9), hidden_blocks (5), content_embed_caret (3), vim_adapter and vim_edges (2). format_painter (2) and the theme measurements likely do too; not checked per test. Building blocks: `layout/caret.rs` (`caret_line`: a caret's x on its line; `line_move`: the nearest position at an x on another line) and `layout/hit.rs` (`hit_test`). Cost: a native query from a text offset to a per-line rect and from a point to a text position, TypeScript bindings, tests; about a worker-day.

## Other native-dom bugs found

- **First style flush after a large linked sheet.** When a document's first style resolution comes after a `<link>` with ckeditor5.css loaded, the sheet is missing from the cascade; a later load of the same text applies, and reading any style before linking makes it apply (`repro/src/j-nokf.spec.ts` fails, `j-prewarm.spec.ts` passes, `i2-first-link.spec.ts`; Chromium passes all). Not `@keyframes` (stripped, still fails); a one-rule sheet applies. Root cause not found. It affects `data:` and `file:` links today, and most of the 217 specs (a) would unskip, which link the sheet in `beforeAll`.
- **`Selection.toString()`** concatenates the range's text: `"introa1b"` where Chromium gives `"intro\n\nb"` for `<p>intro</p><p style="display:none">a1</p><p>b</p>` (`repro/src/f-selection.spec.ts`). Chromium serializes rendered text, as `innerText` does. Fix: run the `innerText` algorithm over the range.
- **`navigator.vibrate`** is missing (Chromium has it), so `vi.spyOn(navigator, "vibrate")` throws in all 36 table_column_bar tests once (a) loads their sheet. Small.
- **`blob:` stylesheet links** fire `error`; Chromium loads them.

## Chromium matches and test-project issues

None among the native-dom failures checked. Chromium's one failure (`tabs/tabs_layout.spec.ts:281`, matcher timeout) is in a file native-dom skips under (a). The report's 28 Chromium failures didn't reproduce on Chromium 158 here.

## Landed (t751, after the user's "go ahead")

On main 8c62aee: 0924df3 (content alt text, plus a Stylo patch rejecting `"x" /`), f5f9fb8 (`browser` added to the client conditions, `node` kept), 2504f2c (`@import` hrefs as written; relative imports used to load the importing sheet itself), 8c62aee (Vite-served `.css` in browser mode, frames included).

Dropping `node` from the conditions, as first proposed under (b), failed 1,301 of Vuetify's 1,491 browser tests: `@vue/test-utils` names `node` first and switched from its CommonJS to its ESM build. Keeping `node` and adding `browser` gives the same counts as main on all seven monitor projects (vuetify 1,455/0, bits-ui 1,609/0, umbraco-ui 1,122/0, bootstrap 1,664/0, preact 1,486/0, vueuse 750/8, base-ui-solid 10,169/0; VueUse's 8 failures are on main too).

Trilium ckeditor5 on the landed code (before the final rebase, 299e160): 3,158 pass, 166 fail, 0 skipped, against 2,988 / 93 / 243 on 4566ea5; no test goes from pass to fail. The collapsible_headings clicks still time out until Vitest's in-page engine reads alt text (`vitest-issue-draft.md`, not posted).
