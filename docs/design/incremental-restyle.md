# Incremental restyle

Status: in place since the commit that adds this file.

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
  `stylo-servo-gaps.md`.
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
  "+1.4 KB per flush" t48 measured was one unshared style per element touched,
  not a leak. Before matching an element that already has styles, the
  traversal offers the cache up to two element siblings on each side that are
  styled, have no pending hint or unhandled snapshot, share its traversal
  parent and were not visited by this traversal (which inserted them already).
  Stylo's own candidate test decides, as for any candidate, including the
  animation check above. On t48's 100-card fixture the styles kept by 200
  `aria-selected` flips fell from 286 KB to 128 KB; what remains is the second
  item of two-item lists, whose only sibling always differs. Chromium avoids
  this with its matched-properties cache, which outlives a recalc; Stylo has
  no equivalent.
- **Style entries are small for non-elements.** Every synced node has an
  `Entry`, text and comments included; the element part (`StyNode`, 256 B) is
  boxed, so a non-element entry is 32 B instead of 280 B. Style memory on
  t48's 1000-card fixture fell from 542 to 437 B per element. Elements pay one
  more allocation when first synced.
- **Attribute syncs update in place.** When an element's attribute names are
  unchanged, a sync rewrites the changed values in the synced copy and
  recomputes the id, classes or `style` declarations only if those changed,
  and the style log's change buffer swaps with an engine-owned one each flush.
  An incremental flush after one attribute change fell from 35.5 to 20
  allocator calls (verify off; the rest is the snapshot and Stylo's traversal
  context).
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
