# Layout precision

With layout on, native-dom reports geometry the way Chromium 158 does, down to
the float values tests compare with `toBe`. Taffy lays out in `f32`; Chromium
lays out in `LayoutUnit`, a fixed-point 1/64 px. This note records how the
results are brought to Chromium's values and what still differs.

## Decisions

- **Layout units.** Every box's offset, size, border, padding and margin is
  truncated to 1/64 px when Taffy stores it (`layout_units` in
  `layout/tree.rs`), allowing 0.05 unit for float error, as Chromium's
  `LayoutUnit(float)` truncates. `33.3333%` of 1000 px is 333.328125, `1.3em` at
  13 px is 16.890625, and an edge that should be at 320 is not at 320.0012.
  `calc()` lengths were already truncated where Taffy resolves them.
- **Text widths round up per run.** Advances are the fonts' widths in font
  units (2048 per em, `layout/font_tables.rs`), scaled unhinted as Chromium
  scales them, so twenty `a` at 16px Arial are 177.96875. The part of one text
  node on one line is a run, rounded up to the next 1/64 px as a whole (`Pen` in
  `layout/inline.rs`), as Chromium sizes an inline item's shaped text
  (`LayoutUnit::FromFloatCeil`); words are not rounded one by one. Kerning and
  ligatures are not modelled.
- **Half-leading.** An inline box's leading is split as Chromium splits it
  (`InlineBoxState::CalculateLeadingSpace`): the floor of half the leading goes
  above the ascent and the rest below the descent, so 16px Arial (ascent 14,
  descent 3) on a 20px line has its text at y 1, not 1.5, and baselines move
  with it. `sub` and `sup` shift by a fifth and a third of the parent's font
  size in layout units, truncated, plus 1px. An empty span on a line without
  content is 0×0 at the line's top.
- **Line breaking.** Lines break at spaces, after hyphens, around CJK
  characters and around atomic inlines, the last only where the inline's parent
  wraps (`white-space: nowrap` keeps a row of inline blocks on one line).
  `word-break: break-all` allows a break after every character;
  `overflow-wrap: anywhere` and `break-word` break inside a word only when the
  line has no other break to take, and only `anywhere` lowers the min-content
  width. Text with one of these properties keeps a layout atom per character
  (12 bytes each) instead of per word. A `<wbr>` has no box and is a break
  opportunity even under `nowrap`, as in Chromium (`LayoutWordBreak`). There is
  no break after `/`, as in Chromium.
- **Button labels.** Chromium centers a horizontal button's inline content
  as one group in the content box. The inline layout pass splits only
  positive free space after height constraints, with the extra layout unit
  below the content. The offset moves fragments, atomic children, static
  positions and both baselines together. Flex and grid keep their own
  alignment rules.
- **Positioned inlines.** A `position: relative` span moves its fragments and
  everything laid out inside it (nested spans, atomic inlines, static
  positions), with percentages of the inline formatting context's content box.
  A relatively positioned or sticky span is the containing block of the
  absolutely positioned boxes inside it (CSS 2.1 §10.1): they are laid out,
  after the lines, against the rectangle from the padding box of the span's
  first fragment's start to that of its last fragment's end, and the context's
  root owns their geometry (it hoists them; `LayoutPass::span_hoisted`).
- **Transforms in doubles.** Transform matrices compose and map points in
  `f64` (`layout/transform.rs`), as Chromium's do, and getBoundingClientRect's
  width and height are the float difference of the edges, so a rotated or scaled
  box reports Chromium's exact floats.
- **Resolved insets.** getComputedStyle's `top`, `right`, `bottom`, `left` and
  the logical `inset-*` longhands of a positioned element follow Chromium's
  `ComputedStyleUtils::ValueForPositionOffset` (`LayoutEngine::insets`): a set
  inset resolves its percentages against the containing block (the scrollport
  for sticky boxes) and keeps its value even when over-constrained; an `auto`
  inset reports the laid-out position for absolutely positioned boxes, minus the
  opposite inset for relative ones, and stays `auto` for sticky ones. Static
  boxes and boxes without layout report the computed value. Percentages and
  `auto` truncate to layout units; a fixed length reports its specified value.
  Values are in the element's own CSS px, divided by its effective `zoom`
  (`ZoomAdjustedPixelValue`), so Vuetify's overlays place themselves correctly
  under a zoomed `html` or `body`.
- **Zoom.** Layout runs in zoomed px, and each box carries its effective `zoom`
  (`BoxGeometry::zoom`, the last value of the geometry buffer). As in Chromium,
  `currentCSSZoom` is that zoom (a float32, so `0.8` reads `0.800000011920929`;
  1 for an element without a box), getBoundingClientRect and getClientRects stay
  in zoomed px, and the CSSOM getters report the element's own CSS px:
  `client*`, `offset*` and `scrollWidth`/`scrollHeight` divide the pixel-snapped
  value by the zoom, truncate to layout units and round
  (`AdjustForAbsoluteZoom::AdjustLayoutUnit`); `scrollLeft`/`scrollTop` keep
  whole zoomed px internally, multiply what a page sets and return the float32
  quotient (`AdjustScroll`); getComputedStyle's used `width`, `height`,
  `margin-*` and `padding-*` divide the layout-unit value
  (`ZoomAdjustedPixelValue`). The root element's values are the viewport's and
  the document's, which Chromium divides by the page zoom only (1 here), so
  `documentElement.clientWidth` stays the viewport width under `html { zoom }`.
  Without layout nothing changes: geometry is 0 and `currentCSSZoom` is 1.
- **Transformed overflow.** A scroll container's scrollable overflow includes
  the transformed border boxes of descendants with a transform (CSS Overflow 3
  §2.2), which Taffy leaves out. The extents are kept per scroll container only
  while one has such a descendant (`transform_overflow`), and boxes are placed a
  second time, to clamp scroll offsets to the new ranges, only when those
  extents changed since the last placing.
- **scroll-padding and scroll-margin.** scrollIntoView aligns the element's
  border box grown by its `scroll-margin` within each scrollport shrunk by its
  `scroll-padding`, with percentages of the scrollport, as snapping already did.
- **Text fields scroll.** A single-line text input's `scrollLeft` is settable
  within its value's overflow, as Chromium's is through its inner editor.
- **Hit-testing paint order.** `elementFromPoint` walks boxes in reverse CSS 2.1
  Appendix E order (`layout/hit.rs`), built in one pass on the first hit test
  after a layout: per stacking context, the box, negative z-index layers, in-flow
  blocks, floats, inline content (spans and atomic inlines), then z-index 0 and
  `auto` layers and positive ones. A positioned box with `z-index: auto` paints
  with the z-index 0 layers but leaves its positioned descendants and stacking
  contexts to the enclosing context; floats and atomic inlines paint atomically
  the same way. Stacking contexts follow Chromium's triggers, including
  `will-change: z-index|position|contain` (labeled in `creates_context`). A box
  is hit inside its border box mapped through its inverse transform and rounded
  by its `border-radius`; `overflow: clip` on one axis with `visible` on the
  other clips that axis only. Whether a box is in a `position: fixed` subtree is
  a bit set when boxes are placed, so hit tests and geometry reads don't walk
  ancestors.

- **Replaced sizes.** An image (`img`, `canvas`, `video`, an `<svg>` with a
  `viewBox`) resolves its used size itself (`image_used_size` in
  `layout/replaced.rs`): an `auto` dimension follows the other through the
  aspect ratio, then its own min/max constraints, and with both `auto` the
  natural size meets the constraints through CSS 2.1 §10.4's table. The `width`
  and `height` attributes hint `aspect-ratio: auto w / h` on `img`, `video`,
  `input type=image` and `canvas` (whose attributes no longer map to its CSS
  size), as Chromium's `ApplyAspectRatioToStyle` does. Taffy's flex and grid
  algorithms take a size the ratio transfers from the specified width as
  definite before flexing (a `flex: 1` image 400 px wide shrunk to 300 px stays
  100 px tall where Chromium gives 75), so Taffy lays such an image out with a
  copy of its style without the ratio (`LBox::layout_style`, one pointer per
  box), and the image's own layout applies its natural ratio, which overrides
  `auto w / h` anyway.
- **Form controls.** In a line, a textarea's baseline is its bottom margin edge,
  as it scrolls; text inputs, selects and buttons keep their text's whatever
  their `overflow` (Chromium). Date and time inputs are sized from Chromium
  158's measured content boxes for each face at 13.3333 px (the UA size) and
  16 px, interpolated in the font size (`date_time_size`), and the UA sheet
  gives them monospace and a 1 px start padding.
- **Fieldsets.** The rendered legend (`layout/fieldset.rs`) shrink-wraps, sits
  in the block-start border (centred on a taller border, else at the top, its
  block-start margin ignored) and is placed by auto margins or `justify-self`;
  the content starts below the border or the legend, whichever reaches further.
- **Scrollable overflow.** A block scroll container's overflow reaches its
  in-flow children's end margins (Taffy's block layout counts only negative
  ones). The document's scroll size includes a body whose `overflow` applies to
  the viewport, the absolutely positioned boxes of the initial containing block
  and transformed boxes no scroll container clips. A sticky table cell, row or
  row group sticks within its table.

- **Stretched flex items.** Taffy measures a stretched item's flex base size with
  the line's available height as its known height, even when that height isn't
  definite (a wrapping row, or a row without a definite height: CSS Flexbox 1
  §9.8). An aspect ratio then turned it into a width: a canvas in a flex box in
  a wrapping row took the whole container's height and twice its width
  (Vuetify's color picker). `compute_child_layout` measures such an item with an
  indefinite height instead (`stretch_measure_without_definite_height` in
  `layout/tree.rs`), until Taffy does.

## Known differences

- Taffy resolves percentages and distributes flex space in floats, so an offset
  after several fractional sizes can differ by 1/64 px: three `flex: 1` items in
  1000 px are 333.328125 each, where Chromium gives the middle one 333.34375,
  and a `flex: 1` item after two `33.333%` siblings ends at 319.984375 instead
  of 320. Matching it needs Taffy to work in layout units.
- Text has no kerning (Chromium kerns by default: `Hello World` in bold 13px
  Arial is 0.23px narrower there). `monospace` has Courier New's metrics
  (1229/2048 em advances); Chromium on Linux resolves it through fontconfig,
  usually to DejaVu Sans Mono (1233/2048 em). A default textarea (monospace) is
  1-2 px narrower than Chromium's, and text in monospace sits up to 1 px higher
  (DejaVu Sans Mono's ascent is larger): a textarea's or date input's first
  line baseline moves with it.
- Date and time inputs match Chromium's sizes at 13.3333 px and 16 px; at other
  sizes they are within a pixel or two, and with a font family outside the
  three generic faces they take the nearest face's.
- A floated first `<legend>` isn't the rendered legend, as in Chromium, but the
  later legend then laid out in the border doesn't make room for the float.
- `::before` and `::after` generate no layout boxes, so their resolved `width`
  and `height` stay `auto`.
- Ranges have no geometry: with layout, `Range.getBoundingClientRect()` is a
  zero rect and `getClientRects()` is empty, and `caretRangeFromPoint()` and
  `caretPositionFromPoint()` don't exist. Decided 2026-12-03 (t258 D11): later,
  as a feature task, not with the layout binding fixes.
- DOMMatrix rotations by angles other than multiples of 90 degrees can differ
  from Chromium's in the last bit: Chromium takes sines and cosines from the
  platform's libm, native-dom from V8 (`rotate(45)`'s `b` is
  0.7071067811865475 where Chromium gives 0.7071067811865476).
- Not laid out (the 2026-12-03 audit, C16; release `--features layout` binding
  at main `cbad2366` against Chrome for Testing 158). These lay out as if the
  property were absent, as plain blocks and inline text:
  - vertical `writing-mode` (`vertical-rl` lays out horizontally: 800 px wide
    where Chromium gives 20);
  - multi-column layout (`columns`, `column-count`): the children stack in one
    column;
  - `grid-template-columns: subgrid`: the subgrid's items size from its own
    auto tracks, not the parent's;
  - `content-visibility: hidden` and `auto` and `contain-intrinsic-size`: the
    skipped contents keep their size;
  - `perspective`, `translateZ()` and rotations about x or y (`rotate: x 60deg`,
    `rotateY()`), which are taken as a rotation about z;
  - `text-indent`;
  - an `<img>` without `src`: Chromium lays out its `alt` text, native-dom gives
    it no size;
  - the contents of a closed `<details>`: Chromium lays out the summary's
    sibling in its slot, native-dom gives it no box.
- Tables follow a simplified automatic layout (`layout/table.rs`): column widths
  from the cells' min- and max-content widths, `colspan`, separated borders with
  `border-spacing`, and rows as tall as their tallest cell. Approximated or
  ignored (measured as above):
  - anonymous boxes: `display: table-cell` children without a row are 0×0, and a
    lone `table-cell` fills its container's width;
  - captions are 0×0 and don't push the rows down;
  - `rowspan`: the spanned rows' heights are split differently;
  - percentage cell widths and `<col>` widths (200/200 against 100/300 in a
    400 px table);
  - `table-layout: fixed`;
  - `min-width` and `max-width` on the table (`min-width: 300px` gives a 15 px
    table);
  - a table `height` shared between rows;
  - collapsed borders (104×44 against 103×43 for two cells);
  - boxes the table pass doesn't visit (an absolutely positioned child, cells
    in an anonymous row) keep stale or zero geometry.
- A text field does not scroll its caret into view on Home, End or typing.
- Hit testing honours `clip-path` basic shapes (`inset()`, `rect()`, `xywh()`,
  `circle()`, `ellipse()`, `polygon()`, `path()`) and lone `<geometry-box>`
  values, but treats `shape()` and `url()` references to an SVG `<clipPath>` as
  `none` (Chromium clips to them), and a lone geometry box ignores
  `border-radius`.
- In hit testing, the text of an inline formatting context root that isn't in a
  span belongs to the root's block box, so a later block's background overlapping
  it (a negative margin) is hit instead, where Chromium hits the text's element.
  Flex and grid items paint as blocks, not atomically as the specs say.
