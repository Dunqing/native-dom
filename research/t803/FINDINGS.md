# t803: lazy single-element style for focus() and computed-style reads

Measured on native-dom 0025e8a (release binding, 19,258,824 B), monitor-native-dom 0540be6, Node 24, Linux 4 vCPU, one run per measurement. Probe: `probe.patch` (counts per worker, written at reads); summed with `sum.js`. Profile breakdown: `prof.js` over `--own-cost --save-profiles`.

## tldraw-ui, focus() → isRenderedForFocus → styloComputedValue

| Flushes | Count | Native ms | Elements styled |
| --- | --- | --- | --- |
| Target or a flat-tree ancestor dirty | 323 | 299 | 28,384 |
| Target chain clean | 96 | 12 | 2,514 |

Phases of the 323 dirty flushes: sync 135 ms, traversal 138 ms, the rest 25 ms. A lazy read still needs the sync, so it can save at most the 138 ms traversal, and only for deferred elements that are removed before the next full flush. A Chromium/Gecko-style skip (no recalc when the target chain is clean) saves at most 12 ms.

All 612 focus reads ran with `SHEET_CAP_MAY_ANIMATE` set: the sheets declare animations or transitions.

## radix-ui, computed-style getter (`_propertyValue`, 654 ms inclusive)

- `computedStyleFor` 432 ms: native `styloComputedValue` 244 ms (probe: about 65% traversal, 30% sync), `styloBindingFor` 144 ms (`pushDocumentSheets` 113 ms, `_flushDirtyStyles` 63 ms), the rest under 60 ms.
- `usedStyleValue` 185 ms, of which `sheetlessComputedValue` 161 ms.
- CSS animations were running (`StyleEngine::animating`) on 71 of 74 focus reads.

A lazy path reaches only the traversal share of the 244 ms, about 160 ms.

## Why the lazy path is unsafe here

Deferring other elements' restyle moves the creation of their transitions and CSS animations from the read's flush to a later one. On the real clock a transition's start moves to its first frame (`start_pending_transitions`). With fake timers it starts at the style change (`stylo-servo-gaps.md`). A later flush then gives a different start time and can deliver events in a different frame. Both suites read styles in documents that may animate. So the deferral changes animation timing, and the brief's done condition rules that out. Telling which deferred elements could start an animation needs their new styles, which is the work being deferred.
