# Shadow DOM

How the runtime signals slot changes, retargets events and decides which elements can be
shadow hosts. Chromium 158 is the reference where it and the DOM Standard differ; those
places are labeled in the code.

## slotchange

The DOM Standard's model, as Chromium runs it: a mutation that changes a slot's assigned
nodes signals the slot (adds it to the signal slots list and queues a mutation observer
microtask), and that microtask fires one `slotchange` per signaled slot after it has called
the mutation observers back. Slots signaled by those callbacks fire at the next checkpoint.

- **The store records the signals.** Every mutation method reaches native-core's tree
  links, so the store records signals where links change
  (`packages/native-core/src/document/slots.rs`) and the runtime takes the list once per
  checkpoint (`takeSlotChanges`, one napi call; `packages/runtime/src/slots.ts`). The runtime
  used to snapshot every slot's assigned nodes before and after an insertion or removal on
  a connected host, in six of the twenty mutation methods: O(children) per call, and
  synchronous.
- **What signals**, as the DOM Standard's insertion, removal and attribute change steps
  do. A slottable (element or text) inserted into or removed from a host, or whose `slot`
  attribute changes, signals the slot its name finds (the first slot of that name in the
  host's shadow tree, from a per-tree cache). A child inserted into or removed from a slot
  in a shadow tree signals the slot if its assigned nodes are empty when the list is
  taken (fallback content); a text node's data changing doesn't. An inserted or removed
  subtree with a slot in it, or a slot's `name` changing, runs "assign slottables for a
  tree" there and then: each slot's assigned nodes are compared with what the store knew,
  kept per slot as a count and a wrapping sum of mixed ids, which the slottable signals
  update in place. Only a change of the tree's slots moves nodes between slots, and that
  never reorders them, so a set comparison is enough. A markup setter's parse builds under
  a wrapper element the store doesn't count; the children left behind are signaled.
- **As in Chromium, not the snapshot.** Signals keep mutation order (two slots fire in the
  order their changes happened, not tree order); a change undone before the checkpoint
  still fires (a slottable appended and removed, a slot inserted and renamed); detached
  hosts fire; connecting a host doesn't; a host adopted into another document signals
  nothing (the adoption copy takes each tree's assignment as what the store knows);
  declarative shadow roots fire for their slotted children.
- **Manual slot assignment** stays in the runtime: `assign()` signals, in tree order, the
  slots whose assigned nodes it changes and, as Chromium 158 does, the slot whose list of
  manually assigned nodes changes even when they belong to another host. For a tree with
  manual assignment the store reports the host's inserted and removed children, slots
  inserted into or removed from the tree, and fallback changes; the runtime resolves them
  against the manual assignment.
- **Cost.** A store without shadow roots pays one map check per mutation. With shadow
  roots, an insertion or removal walks to its root (pointer hops in the store) and looks
  for a slot in the moved subtree, and a document with shadow roots queues one take per
  checkpoint that mutated it. Appending to a host costs a name lookup in the cached slot
  list; a host's children are walked only when its tree's slots change. Appending to a
  host with 1,600 children, with the microtask that takes the signal and fires
  slotchange, costs about 6 us (it was over 1 ms: every append snapshotted every slot).
- **Measured against WPT.** `shadow-dom/` isn't in the WPT manifest's folders; run there,
  `slotchange.html`, `slotchange-event.html` and `imperative-slot-api-slotchange.html`
  pass every subtest. `slotchange-customelements.html`, whose custom elements attach
  their shadow roots while the page parses, fails as it did before (not investigated).

## Event retargeting

Dispatch follows the DOM Standard's path and Chromium agrees:

- A `MouseEvent`'s or `FocusEvent`'s `relatedTarget` is retargeted against each path entry
  when a shadow tree is in the path or holds it; the common path pays nothing.
- The path stops at the host the target climbs to when that host is the relatedTarget
  retargeted against it, so `focusin`/`focusout` and `mouseover`/`mouseout` between two
  elements of one shadow tree stay in it. Nothing runs when the relatedTarget retargeted
  against the target is the target (a `mouseover` at a host from inside its tree).
- After dispatch, `target` and `relatedTarget` are what the path's last entry saw, or
  `null` when that is in a shadow tree (the Standard's clearTargets): a composed event
  from inside a host leaves `target` at the host, a non-composed one `null`, so a closed
  tree's nodes don't leak.
- `relatedTarget`, like `target`, is a prototype getter over an internal slot, which
  dispatch retargets. Test helpers such as `@ariakit/test` shadow event members with own
  getter-only properties; dispatch never assigns the public property, so they keep
  working, and listeners see the helper's value, as in Chromium.

## Shadow hosts

`attachShadow()` checks the mode first (WebIDL), then the host: the DOM Standard's valid
shadow host names (`article`, `aside`, `blockquote`, `body`, `div`, `footer`, `h1`-`h6`,
`header`, `main`, `nav`, `p`, `section`, `span`) or a valid custom element name, and a
custom element definition whose `disabledFeatures` has `"shadow"` refuses it
(`"internals"` refuses `attachInternals()`). The Standard also requires the HTML
namespace; Chromium checks it only for custom element names, so an SVG-namespace `div`
can be a host, which the runtime follows.

`getRootNode({ composed: true })` goes through every shadow root to its host's root,
whether or not the host is connected.
