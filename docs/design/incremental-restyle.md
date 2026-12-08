# Incremental restyle

The style flush (`packages/native-core/src/stylo/mod.rs`, `StyleEngine::flush`)
was already incremental in the way Servo and Gecko are: the store logs the
elements whose attributes, state or child lists changed (`StyleLog`), the flush
re-syncs only those into the style tree, records Servo snapshots for attribute
and state changes, invalidates `:has()` subjects itself (as Gecko does), and
Stylo's traversal visits only elements with restyle hints or dirty descendants.
A flush with nothing logged returns at once.

## Where the flush time goes

Counted with temporary per-phase timers on de72472, release binding with
`--features layout`, one browser-mode run each, summed over 4 workers:

| suite   | flushes (no-op) | flush total | sync   | traversal | of which animation ticks |
| ------- | --------------- | ----------- | ------ | --------- | ------------------------ |
| Vuetify | 40,100 (90%)    | 2.29 s      | 0.19 s | 1.90 s    | 0.74 s                   |
| bits-ui | 97,200 (96%)    | 1.18 s      | 0.69 s | 0.40 s    | 0                        |

That is 1-2% of the suites' CPU time (about 110 CPU-seconds each), so making
the flush free would not move browser-mode wall time measurably.

## Decisions

- **No whole-subtree restyle for child-list changes under `:has()`.** When any
  sheet used `:has()`, every child-list change restyled the parent's whole
  subtree, a fallback from before `:has()` insertion and removal invalidation
  existed. Since ea5d107 the flush runs Gecko's relative-selector handlers for
  changed child lists, and Stylo's selector flags cover `:empty`, `:nth-*()` and
  sibling combinators outside `:has()`, so the fallback is gone. On Vuetify,
  whose sheets use `:has()`, it was about 750 subtree restyles per run.
- **Sync each element once per flush.** A sync reads the store as it is at
  flush time, so an element the log names several times (one entry per
  attribute or child-list change) is synced once. Syncs compare attributes,
  children and custom states with the synced copy in place and copy only what
  changed. Syncs fell from 158,000 to 76,000 on Vuetify and from 229,000 to
  94,000 on bits-ui.
- **A subtree sync honours `lang`, `dir` and `contenteditable`.** A subtree
  synced because it was inserted restyles itself when one of its elements'
  inheritance-affecting attributes changed, as a change logged for the element
  does.
- **A moved element is styled as new.** An element inserted with styles from
  somewhere else (moved, or removed and inserted again after a flush) loses its
  styles, selector flags and CSS animations and transitions for its whole flat
  subtree, and the traversal styles it as a fresh insertion: it inherits from and
  matches in its new place, nothing transitions from its old style, and its CSS
  animations and transitions are canceled (with their cancel events) and its
  animations start again, as in Chromium. Web Animations keep running, as in
  Chromium. Fresh insertions have no styles, so this costs only on moves.
- **Moves under `:has()` restyle the anchors they left.** `:has()` invalidation
  for a removal puts the removed node back at its old parent while every other
  node keeps its new links, as Gecko sees a removal. With only the flush's end
  state, a node moved elsewhere makes those links no tree: Stylo's walks left
  their scope, and could cycle (it left `s`, then `s` moved into it), so a flush
  never ended. So a removed node now under another parent skips the removal
  pass; instead the `:has()` anchors (elements Stylo flagged when it evaluated a
  `:has()` on them) a search could have reached it from restyle with their
  subtrees: its old parent's inclusive ancestors up to the first one no `:has()`
  search entered (Stylo flags each element a search enters), the siblings of
  those that searched their siblings, and such old siblings of the moved node. An
  anchor outside its rule's subject (`.a:has(.b) + .c`) also restyles its later
  siblings' subtrees, and one under a parent flagged for `:nth-child(of)` all its
  siblings'. The other removals in the flush keep the removal pass: only they use
  old links, so the walks stay finite. Insertions are still invalidated precisely.
  Moving a 60-element subtree out of a `:has()` anchor, in a document of 60 rows
  that are anchors too, costs 0.08 ms per move against 0.09 ms before the move
  fixes, and 0.6 ms when every flagged sibling of the old ancestors restyled
  (microbenchmark, release binding).
- **`:nth-child(of S)` restyles the siblings an index moves.** Snapshot
  invalidation reaches only the element whose class, id, attribute or state
  changed, while `S` starting or stopping to match it moves every sibling's index.
  So, as Gecko's `RestyleManager::MaybeRestyleForNthOf*`, a change Stylo's
  `nth_of_*` dependency sets name, under a parent Stylo flagged
  `HAS_SLOW_SELECTOR_NTH_OF`, restyles all the parent's children with their
  subtrees. A `:has()` in `S` (`:nth-child(2 of .a:has(> .b))`) is the same through
  its anchor: Stylo's invalidation restyles the anchor only when the rule can style
  the anchor itself, so every anchor it reaches under such a parent restyles its
  siblings too. A shadow root's children have no parent element to flag, so there
  every child counts.
- **A removal is invalidated against the tree as last styled.** Nodes inserted
  into a tree after it left the document have no style entry until it is inserted
  again, and the tree's elements keep the attributes and `:empty` of their last
  sync. The `:has()` invalidation of its removal walks the tree as it was last
  styled: those nodes are skipped, not taken as the end of their sibling list, and
  `:empty` reads the synced bit while removals are invalidated (every connected
  element is synced by then, so the bit is current there).
- **Slots are assigned before the sync.** The sync marks flat-tree ancestors
  dirty, and the previous flush's assignment could make a slotted node that moved
  around its host its host's ancestor, a cycle.
- **`:empty` follows text data.** An element remembers whether it was empty at its
  last sync (a bit of its selector flags, so `StyNode` stays 232 B); a child text changing between empty and not restyles it when Stylo
  flagged it for `:empty`, and its later siblings when its parent was matched with
  sibling combinators (Gecko's `RestyleForEmptyChange`), and feeds `:has()`.
- **`:focus-within` follows moves.** The flush re-syncs the elements whose
  `:focus-within` changed since the last flush, which covers a focused element
  moved under new ancestors that nothing logged.
- **Form states are recomputed only after changes that can move them.** A form
  state can depend on other elements (a radio group, a select's options, a form's
  controls and default button, a disabled fieldset), so after a change at a
  control or inside a form, select, optgroup, fieldset or datalist the flush
  recomputes every element that has such a state. A change only to `class`,
  `style`, `data-*` or `aria-*` attributes, which no form state reads, doesn't.
  A named radio, a form or an element with a `form` attribute entering or leaving
  a tree through any parent does, since its group or form can be anywhere in the
  tree; the removed subtrees are walked to drop their elements from that set, or
  the set is checked for disconnected elements when that is shorter. The lookups those states share (a select's selected option, a tree's radio
  groups, a form's default button, a tree's `form` attribute owners) are made once
  per flush instead of once per element, which made the recompute quadratic: a flush
  after a class change on a button cost 28.5 ms next to a 1000-option select and
  218 ms with 800 radios, and costs 0.02-0.04 ms now (t318, microbenchmark,
  release binding). Inserting a node checks it for checked radios, which uncheck
  the rest of their groups, by walking the inserted subtrees while that visits
  fewer nodes than there are elements that may be checked, and else by searching
  those elements: appending a leaf with 1000 checked checkboxes in the document
  fell from 28 to 0.8 us.
- **Verify mode.** `NATIVE_DOM_STYLE_VERIFY=1` (always on in the Rust tests)
  re-syncs the whole document after each flush, restyles it from scratch, and
  panics where a sync finds a change the log missed or an element's computed
  values (primary and eager pseudo-elements) differ, naming the rules each side
  matched. The incremental styles are put back afterwards, so later flushes and
  layout's reuse by style pointer run as without it. Animated elements are
  checked too: the full restyle runs on a copy of the running animations and
  transitions, so it applies their current values but starts or cancels
  nothing the page sees. Values Stylo counts equal though they serialize
  differently (the same color in two color spaces) are not reported; see
  `stylo-servo-gaps.md`. It also reports elements only one of the two restyles
  styled (the full restyle would otherwise repair them unseen), names the
  elements a sync found the log missed, compares custom properties, and compares
  which CSS animations and transitions run after each. It does not check flushes
  that return early with nothing logged, or Web Animations keyframes (the full
  restyle reuses each element's effect values). A seeded random test
  (`stylo/fuzz_tests.rs`) runs tree, attribute, text, focus, shadow-root and sheet
  changes through it, with and without moves.
- **No style sharing from animated elements.** `TElement::has_animations`
  also counts Web Animations effects and the `::before` and `::after`
  animation sets. Servo's version checks only the element's own CSS
  animations, so the style sharing cache handed a sibling the animated styles
  of an element fading out through `element.animate()` (a Svelte outro in
  bits-ui) or of a transitioning `::after` (Vuetify's `:focus-visible` ring).
- **Restyled elements share with their siblings.** Stylo's style sharing
  cache holds only elements styled earlier in the same traversal, so an element
  restyled alone (an attribute or state change) got a `ComputedValues` of its
  own, about 1.4 KB, and kept it after it matched its siblings again: the
  "+1.4 KB per flush" once measured was one unshared style per element touched,
  not a leak. Before matching an element that already has styles, the
  traversal offers the cache up to two element siblings on each side that are
  styled, have no pending hint or unhandled snapshot, share its traversal
  parent and were not visited by this traversal (which inserted them already).
  Stylo's own candidate test decides, as for any candidate, including the
  animation check above. On a 100-card fixture the styles kept by 200
  `aria-selected` flips fell from 286 KB to 128 KB; what remains is the second
  item of two-item lists, whose only sibling always differs. Chromium avoids
  this with its matched-properties cache, which outlives a recalc; Stylo has
  no equivalent.
- **Presentational hint blocks are interned.** Stylo's style sharing compares
  hint blocks by pointer, so a block per element kept every element with a
  presentational attribute (`<img width height>`, `<td width>`, `<path d>`)
  from sharing its `ComputedValues`: about 1.8 KB more per element than the same
  element without the attribute. The engine keeps one block per element name and
  hint attribute values (`hints::HintCache`), pruned of blocks nothing else holds
  when it doubles. An attribute sync recomputes the blocks only when a changed
  name can map to a hint, and restyles for them only when the interned block
  changed, so a class change on a `<table cellpadding>` no longer restyles its
  cells.
- **Style entries are small for non-elements.** Every synced node has an
  `Entry`, text and comments included; the element part (`StyNode`, 256 B) is
  boxed, so a non-element entry is 32 B instead of 280 B. Style memory on
  a 1000-card fixture fell from 542 to 437 B per element. Elements pay one
  more allocation when first synced.
- **Attribute syncs update in place.** When an element's attribute names are
  unchanged, a sync rewrites the changed values in the synced copy and
  recomputes the id, classes or `style` declarations only if those changed,
  and the style log's change buffer swaps with an engine-owned one each flush.
  An incremental flush after one attribute change fell from 35.5 to 20
  allocator calls (verify off; the rest is the snapshot and Stylo's traversal
  context).
- **Sheets are collected again only when their owners change.** A style read
  used to collect the document's sheets after any mutation, walking every
  `<style>` and `<link>`, and after a tree change pushed every shadow root's
  sheets again, which restyled every host's subtree and rebuilt slot
  assignment. Now the store tracks sheet owners (`style`, `link`, `base` and
  `meta` elements, `document/sheet_owners.rs`): a counter moves when an owner's
  attribute changes, and after a tree change a native check reports the trees
  (the document or shadow roots) whose owners were inserted, removed or moved,
  or whose `<style>` text changed. It reads the tag index, and an owner's
  signature includes its ancestors' child-list stamps (a move that reorders
  owners changes one), so it costs the owners and their depth, not the
  document's size. The runtime collects only those trees, or every tree
  when the CSS version, the viewport or an owner's attributes changed. The
  engine ignores the same sheets pushed again to a shadow root, and assigns
  slots only when a flush's changes can move a node (a host's or shadow tree's
  child list, a `slot` or `name` attribute, a host connecting or
  disconnecting). With 200 shadow hosts, a class toggle and a read fell from
  about 1000 to 14 µs, and an unrelated append or remove and a read from 3.3 ms
  to 26 µs; with 800 `<style>` elements a class toggle and a read fell from 360
  to 17 µs (t251's `bench/bench2.mjs` on the research branch, medians of 3
  alternating runs against a8f033e, release binding). mui-material and
  tanstack-lit-query wall times didn't change.
- **getComputedStyle of a running pseudo-element transition.** For `::before`
  and `::after`, `getComputedStyle` reads the style the traversal stored, which
  holds the transition's current value, as Chromium reports; it resolves on
  demand only pseudo-elements that generate no box.

## Not done

- **Animation-only restyles for ticks.** Each animation tick restyles the
  animating elements with `RESTYLE_SELF`, which matches selectors again. Gecko
  instead runs an animation-only traversal that replaces only the animation and
  transition rule nodes. Stylo supports it (`TraversalFlags::AnimationOnly`, the
  animation-only dirty-descendants bit), but its replacement covers only the
  primary style, so pseudo-element animations would go stale. Ticks are about 0.6-0.7 s of Vuetify's
  traversal CPU, under 1% of the suite.
