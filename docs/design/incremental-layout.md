# Incremental layout

Native layout rebuilds its box tree from the document on every layout, as before.
What is incremental is the Taffy pass: each new box is matched to the box it
replaces, and a box whose subtree is unchanged keeps its layout cache and the
layout of its subtree from the previous pass
(`packages/native-core/src/layout/reuse.rs`). Taffy then lays out again only the
boxes on the paths from changed boxes to the root, and the unchanged subtrees
whose inputs changed (a new available width, for example).

## Decisions

- **Rebuild the box tree, reuse layout results.** Taffy was about 75% of native
  layout time on the Vuetify browser-mode suite (build 0.42 s, Taffy 1.28 s over
  2,700 layouts), so the tree build stays a full rebuild. Its indices are then
  those of a full rebuild, which keeps the comparison below index by index and
  keeps Taffy's out-of-flow candidates (box indices inside cached outputs) valid.
  Skipping the build for unchanged subtrees would need per-node dirty tracking
  from the store and Stylo.

  With reuse, the split has turned around for small changes: after one leaf's
  style change in a 5,000-element flex list with a system font stack, the build
  and the reuse matching (`LayoutStats::build_ns`) were about 90% of the
  relayout (5.4 of 5.7-6.0 ms; release `--features layout` binding at 02939c3).
  Resolving family names once per thread, font metrics only for the controls
  that size to their text, and smaller boxes (rare fields behind one pointer,
  placing states by index) bring that relayout to 2.5-2.7 ms in the commit that
  adds this paragraph, and the build and matching are still about 80% of it. A
  native profile of that loop, taken in the same change before the box-size
  steps, splits a relayout into the build 45%, `reuse::carry_over` 29%, Taffy
  11%, placing 9% and dropping the old boxes 6%. The decision stands (t258 D10,
  default): skipping the build of clean subtrees is the next step if relayouts
  of large documents matter, and it needs the dirty tracking above.

- **A box is unchanged** when it has the same node (anonymous boxes: the same
  position among their parent's anonymous children), the same parent, the same
  computed style by pointer, the same replaced content, column span, control text
  and inline content, and all its children are unchanged. Stylo keeps an
  element's computed values when it does not restyle it, so pointer equality is
  exact and cheap; a restyle that produces equal values counts as a change.
- **Exact layout cache.** Taffy's `Cache` answers a request from an entry made
  for different but compatible inputs and keeps only the size of measurements,
  dropping their baselines. Its answers depend on which requests came first, so
  carried-over entries made incremental layouts differ from full ones (an inline
  formatting context lost its inline-block's baseline and grew 6 px on bits-ui).
  Boxes use `ExactCache` instead (`layout/cache.rs`): a hit needs bit-identical
  inputs and returns the whole stored output, with one final-layout entry (the
  one the descendants' layouts come from) and eight measurements. A box's result
  is then a function of its inputs and its subtree.
- **What is never reused:** boxes between an out-of-flow box and its containing
  block when the out-of-flow box's index changed, and boxes that lay out in a
  block formatting context with floats (Taffy's cache does not key on the float
  context), in the old tree or the new one. A new viewport lays everything out.
- **Checked against full layouts.** Debug builds, and release builds with
  `NATIVE_DOM_LAYOUT_VERIFY=1`, lay the document out again from scratch after
  each incremental layout and panic where any box's layout, fragments, hoisted
  boxes, grid info, origin, transform or clip differs. The Rust layout tests run
  this way, and so did the Vuetify and bits-ui browser-mode suites (all 423 and
  792 tests passing) before this landed.
- **Layout generation.** `layoutGeneration(version)` returns a counter that
  stays the same while a layout found the whole tree unchanged under the same
  viewport. `ResizeObserver` checks after mutations skip targets whose
  document's generation (and `devicePixelRatio`) is the one their size was last
  checked at, when that size came from native layout.
- **Changes in detached trees keep the layout.** Layout lays out again when its
  key changes: the style version the runtime passes, Stylo's full restyles, the
  store's `layout_version` and the viewport. The runtime advances its style
  version for every child-list change, also in a tree outside the document, and a
  new key rebuilds the whole box tree (3.6-4.5 ms on a 9,000-box page). So
  `layout_version` advances only for child-list and text changes in connected
  trees, and `layout_flush` keeps the style version it last laid out with while
  the store logged no other style change (`rendered_style_changes`). A recycled
  row built off the document and a measuring read then cost about 10 us instead
  of a layout; inserting the tree lays out what it holds then. Attribute changes
  layout reads (`layout_reads_attribute`) still advance `layout_version` in a
  detached tree.
- **A scroll write places only the scroller's subtree.** Setting a scroll offset
  moves only the scroller's descendants (its children and the boxes it hoists):
  the next read places them again from the transform and clip the scroller's
  stored placing gives them, not the whole document (0.48 ms against 0.02 ms per
  `scrollTop` write and read at 20,000 boxes, release binding with layout).
  Origins are unscrolled, so nothing outside the subtree moves. When that placing
  finds different transformed overflow (a sticky box moved a transformed one),
  every box is placed again, since scroll ranges were clamped with the old
  extents; so does a viewport scroll, which sticky boxes anywhere follow.
