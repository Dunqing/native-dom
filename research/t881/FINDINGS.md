# t881: the 23 unverified ckeditor failures

Trilium `30d9a544` `packages/ckeditor5` in browser mode (standalone hoisted workspace, `workspace-package.json` and `pnpm-workspace.yaml` here), native-dom `main` at `b02410a` with a release binding built from it (19,351,448 bytes; the runtime resolves `@native-dom/native-core` to the checkout, `linkChunk(0).length` is 2304). Chromium side: the package's own `vitest.config.ts` (Playwright provider 1.66.0 driving Chromium 158's build 1243, linked as 1259). Probes: `probes/`, run with `probe.sh` in both engines; outputs in `runs/`.

The 12 spec files that hold the 23 tests: Chromium 299/299 pass. native-dom: 33 fail. All 23 still fail on `b02410a`; the other 10 are the known groups (8 `<col>` widths, 1 anchor positioning, 1 scroll-driven animations).

## Classification

All 23 are native-dom gaps. None is a Chromium match or an assumption of ckeditor's tests. One (math unavailable) is in native-dom's browser-mode harness, not in the DOM.

| Tests                                   | Class                            | Cause                                                                                    | Where                                      |
| --------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------ |
| inline_widget_caret (6)                 | native-dom bug                   | U+2060 (CKEditor's inline filler) and other zero-width characters take a full advance in monospace text | `native-core/src/layout/text.rs` (t879 holds) |
| format_painter_ui click (1)             | native-dom bug, fixed here       | A press doesn't place the caret in editable content that inherits `user-select: none`   | `packages/vitest/src/browser/input/pointer.ts` |
| format_painter_ui drag (1)              | native-dom bug                   | Same press cause, and a held-button mouse move doesn't extend the selection (no drag-to-select) | `pointer.ts`                               |
| hidden_blocks while dragging (4)        | native-dom bug                   | An inline `<svg>` with only a viewBox sizes to the available width in shrink-to-fit layout, so the drag handle covers the viewport | layout (t879 holds)                        |
| collapsible/open_state (1)              | native-dom bug, fixed here       | `setAttribute`/`removeAttribute("open")` on `<details>` queued no `toggle`; the event wasn't a `ToggleEvent` | runtime `dom/element.ts`, `top-layer.ts`   |
| table_column_bar 305 (1)                | native-dom bug                   | A `direction: rtl` table places its cells left to right                                 | layout (t879 holds)                        |
| table_column_bar 648 (1)                | native-dom bug, t879             | `<col>` percent widths                                                                   | t879                                       |
| table_touch_selection 130 (1)           | native-dom bug                   | A finished CSS animation doesn't restart when its element is shown again after `display: none` | `native-core/src/stylo/engine/animation.rs` (t871 holds) |
| table_distribute_columns rtl (1)        | native-dom bug                   | RTL table cells, as 305                                                                  | layout (t879 holds)                        |
| table_scroll 338 (1)                    | native-dom bug                   | A `width: 100%` table in a flex row shrinks below its min-content width                  | layout (t879 holds)                        |
| main_form_view, resized form (1)        | native-dom bug                   | The viewBox-only SVG icons make the form 532 px tall, so +200 px hits `max-height: 80vh` | layout (t879 holds)                        |
| main_form_view, tall formula (1)        | native-dom bug                   | `min-height: min-content` on a flex item is ignored                                      | layout (t879 holds)                        |
| math_command (1)                        | native-dom bug                   | The SVG icons make the balloon 1376 px tall, so it can't flip above                      | layout (t879 holds)                        |
| math_input_view menu headings (1)       | native-dom bug                   | The resolved `border-*` shorthand leaves out `none`                                      | Stylo serialization (t871 holds `stylo/`)  |
| math_input_view_unavailable (1)         | native-dom harness gap           | Browser-mode `vi.mock` returns the factory's object; Vitest's browser mocker reads its exports at import, so a throwing getter rejects the import | `packages/vitest` browser mocking          |

## Evidence

Values are Chromium first, then native-dom.

### inline_widget_caret (6)

CKEditor puts its inline filler, seven U+2060 WORD JOINERs, before the chip. In the spec's `font: 16px/20px monospace` editable, the filler takes 67.22 px in native-dom and 0 in Chromium, so the chip starts mid-line and wraps over 4 lines instead of 3. Chip rects: Chromium `0,18,279.36,19 | 0,38,279.36,19 | 0,58,221.56,19`; native-dom `67.22,19,163.23,18 | 0,39,… | 0,59,… | 0,79,48.02,18` (`chip.spec.ts`).

Minimal (`mini1.spec.ts`): `<span style="font:16px monospace">` with 7 × U+2060 is 0 wide vs 67.22. 3 × U+200B: 0 vs 28.81. U+FEFF then `x`: 9.64 vs 19.2. In Arial both give 0.

Cause: `TextStyle::advance` (`layout/text.rs`) checks `is_zero_width` only in its proportional branch. The `Face::Mono` branch gives every non-wide character 1229 units. The fix is to check `is_zero_width(c)` first in the mono branch (and maybe skip letter spacing for those characters). `layout/` is held by t879.

### format_painter_ui (2)

Event log (`dbg_fp.spec.ts`), click test. Chromium: after `mousedown`, the editable takes the focus, and the DOM selection is a caret at `p[1]` offset 12 by `pointerup`. The model selection is `1,12` at `mouseup`, where the plugin paints. native-dom: the DOM selection stays empty until CKEditor renders the old model selection (`0,0~0,3`) at `click`, so the paint goes to paragraph 0.

Cause: both engines compute `user-select: none` on the unfocused editable's paragraphs (it is inherited). `placeCaret` (`pointer.ts`) returned on `user-select: none`, but Blink starts a selection in editable content regardless (`Node::CanStartSelection` returns true for editable nodes). Minimal (`usel.spec.ts`): `<div style="user-select:none"><div contenteditable><p>first</p><p id=p>second text</p></div>…`, click `#p`: Chromium caret `"second text"`, 11; native-dom no selection. Fixed in this task (see Fixes).

The drag test also needs drag-to-select. Chromium's log shows `selectionchange` with a caret at `p[1]:0` after the CDP `mousePressed`, then a range `p[1]:0 → p[2]:20` after `mouseMoved` with `buttons: 1`. native-dom's `pointer.ts` doesn't extend the selection on a move with the button held. This is a medium-sized feature for `pointer.ts`: extend the focus with `caretPositionFromPoint` on a held left-button move, outside `user-select: none` and controls. Not done here.

### hidden_blocks while dragging (4)

`dbg_hb.spec.ts`: the drag handle is CKEditor's `BlockButtonView` in an absolutely positioned container. It holds `<svg viewBox="0 0 20 20">` with no width or height, and a label. Chromium: svg 80.02 × 80.02 (the label's width), button and container 96 × 104 at 0,0. native-dom: svg 398 × 398, container 414 × 422, the whole viewport. So `elementFromPoint` at the drop point (105, 204) returns the handle's svg, not `<p>c1`. DragDrop gets a `drop` on the svg, finds no target range and fires no `clipboardInput`, so the section is removed but not inserted. Chromium: `drop@P`, `clipboardInput method=drop`, range `7,1`.

Minimal (`mini3.spec.ts`), viewBox-only `<svg>`:

| Case                                                        | Chromium                     | native-dom                  |
| ----------------------------------------------------------- | ---------------------------- | --------------------------- |
| absolute `div > button > svg + span"Label text"`            | div 73.8 × 81.8, svg 57.8    | div 414 × 422, svg 398      |
| absolute `div > button > svg` (no label)                    | svg 0 × 0, button 16 × 21    | svg 398, button 414 × 407   |
| `span{display:inline-block} > svg` in a 400 px block        | span 0 × 15, svg 0 × 0       | 400 × 403, svg 400          |
| svg as the flex item of a 400 px flex row                   | 400 × 400                    | 300 × 300                   |

Chromium gives a viewBox-only svg no min-content or max-content contribution and fills the available width when laid out. native-dom contributes the available width, and the 300 px default as a flex item. t850's `<img>` SVG gap is a different case. This is layout, held by t879.

### collapsible/open_state (1)

The plugin writes `open` through CKEditor's renderer (`setAttribute`) and the test waits for `toggle`. native-dom queued `toggle` only from the `open` IDL setter, and fired a plain `Event`. Minimal (`mini1.spec.ts`, `toggle2.spec.ts`): `setAttribute("open", "")`, `removeAttribute("open")`, `toggleAttribute("OPEN")`, then `open = false; open = true` in one task. Chromium: `ToggleEvent closed->open`, `open->closed`, `closed->open`, `open->open`. native-dom before the fix: one plain `Event`, from the setters. Fixed here.

### table_column_bar 305 and table_distribute_columns "measures right-to-left content" (2)

`<div dir=rtl><table><tr><td>a<td>bbbbbbbb<td>c</table></div>`: Chromium places cell 0 at x 404.89 and cell 2 at 329.78 (right to left). native-dom places cell 0 at 329.78 and cell 2 at 404.89. `<table style="direction:rtl">` gives the same result. In 305 the RTL editor's cells sit at 82 and 447 in native-dom, so both dividers land at x 435 and `elementFromPoint(x − 10, y)` is null. The LTR half of 305 passes (room 64, the divider is hit). `table_distribute_columns` negates x in RTL content, so reversed cells give negative widths, the command reads no widths, and the stored widths stay `[]`. This is layout, held by t879.

### table_column_bar 648 (1)

After the drag, `<col>` widths are 50.68%, 24.66% and 24.66% (model `tableWidth` 269.58%). native-dom draws three equal cells of 328.22 px; Chromium draws 486 / 243 / 243. This is the `<col>` widths work of t879, so it is left to t879.

### table_touch_selection 130 (1)

The overlay fades in with a CSS animation. The test hides it, which sets `display: none`, shows it again, and expects a new animation. Minimal (`mini2.spec.ts`): `.a { animation: fi 100ms }`. After the first animation finishes, add `display: none` and wait a frame (both engines report 0 animations), then remove it: Chromium `getAnimations().length` is 1 (at once and after a frame); native-dom 0. `stylo/engine/animation.rs` keeps an ended animation in its set ("paused at its end", for `animation-fill-mode`). `display: none` doesn't drop it, so on re-show Stylo sees the same animation and doesn't start a new one. Chromium drops an element's CSS animations at `display: none`. `stylo/` is held by t871.

### table_scroll 338 (1)

`dbg` dump (`tscroll.spec.ts`): the embedded figure is `display: flex; overflow-x: scroll`, 366 px wide. Its table (`width: 100%` from ckeditor's content styles) holds a cell with 400 × `x`. Chromium: table 3214.78 px, figure `scrollWidth` 3215. native-dom: table 366, the cell overflows it at 3214.8, `scrollWidth` 366. Minimal (`mini2.spec.ts`): `<div style="display:flex;width:300px"><table style="width:100%"><tr><td>` with 100 × `x`: table 806 vs 300 (without `width:100%`, both 806). A percentage-width table as a flex item shrinks below its min-content width. This is layout, held by t879.

### main_form_view (2) and math_command (1)

Balloon tree (`dbg_mc.spec.ts`). This spec doesn't load `ckeditor5.css`, so the icons are unstyled in both engines. Chromium: viewBox-only icon svgs of 52 and 42 px, balloon 426 px, form 350. native-dom: the svgs are 398 and 300 px, the hidden rotator buttons 422 px tall each, the save and cancel row 324, the form 532, the balloon 1376.

- math_command: with the 1376 px balloon, `getOptimalPosition` keeps `arrow_nw` after the body is padded down. This is the SVG gap above.
- "shares the height of a resized form": the form starts at 532 (Chromium 350). `height + 200` exceeds `max-height: 80vh` (716.8), so each field grows by (716.8 − 532) / 2 = 92.39, not 100. This is the SVG gap.
- "grows the math field to fit a tall formula": the fields are `flex: 1 0 60px; min-height: min-content`. Minimal (`mini3.spec.ts`): `<div style="display:flex;flex-direction:column"><div style="flex:1 0 60px;min-height:min-content;overflow:auto"><div style="height:100px">`: Chromium item 100, native-dom 60. native-dom ignores `min-height: min-content` on the flex item, so the container stays at 60 for any formula. This is layout, held by t879.

### math_input_view "lets a theme draw the menu headings" (1)

`dbg_miv.spec.ts`: every value matches except `getComputedStyle(heading).borderBottom`: Chromium `0px none rgb(33, 33, 33)`, native-dom `0px rgb(33, 33, 33)`. The chip probe shows the same for `border` (`0px none rgb(0, 0, 0)` vs `0px rgb(0, 0, 0)`). It differs for `outline` too (`3px none rgb(0, 0, 0)` vs `rgb(0, 0, 0) 3px`), though that test doesn't read it. Chromium serializes a resolved border or outline shorthand as width, style and color, keeping `none`. This is Stylo's shorthand serialization on the computed-style path, held by t871. The exact function isn't traced.

### math_input_view_unavailable (1)

`dbg_mock.spec.ts`, with the spec's mock, `vi.mock("mathlive", () => ({ get MathfieldElement() { throw … } }))`. Chromium: `await import("mathlive")` rejects with "Failed to fetch dynamically imported module", because Vitest's browser mocker builds a module whose exports are read at import. native-dom: the import resolves to the factory's object (keys `["MathfieldElement"]`; reading it throws). So `_loadMathLive` waits on `customElements.whenDefined("math-field")` forever and never shows the notice. native-dom's browser mode follows Vitest's Node mocker here. The fix belongs in `packages/vitest`'s browser-mode mocking: evaluate a factory mock's own enumerable keys at import, as the browser mocker does.

## Fix tasks needed

1. Layout (after t879, or folded into it):
   - zero-width characters in monospace (`text.rs`, a one-line check);
   - RTL table cell order;
   - viewBox-only inline SVG intrinsic contributions;
   - a percentage-width table's min-content as a flex item;
   - `min-height: min-content` on flex items.
   These fix 16 tests: 6 zero-width, 2 RTL, 6 SVG, 1 flex table, 1 min-content. table_column_bar 648 is t879's `<col>` widths.
2. Stylo (after t871): drop CSS animations at `display: none` (1 test). Serialize resolved `border-*` and `outline` shorthands as Chromium does (1 test).
3. `packages/vitest`: drag-to-select on held-button mouse moves (format painter drag, 1 test). Browser-mode `vi.mock` factory exports evaluated at import (1 test).

Fixed in this task: details `toggle` on attribute changes (1 test) and the caret in editable content under `user-select: none` (1 test, and half of the drag test).
