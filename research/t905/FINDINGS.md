# t905: on-demand computed style, measured

Negative finding: no prototype was built. Question 1 of the brief showed that even a perfect on-demand read can't reach the go bar (antd wall time at least 3% better beyond the A/A spread).

Measured on 18b724b plus `patches/on-demand-replay-counters.diff`, release binding (19.4 MB), Node 22.24.0, monitor-native-dom 4544c97, 4 vCPU / 15 GiB cloud container, one run per suite (`data/*.run.txt`). Pass counts as usual: antd 1980/2011, Mantine 14839/17275.

## The model

The patch times each element's `recalc_style_at` in the traversal and replays every flush under an on-demand model (`stylo/engine/research.rs` in the patch):

- A flush started by a single-element read (`styloComputedValue(s)`, `styloCheckVisibility`, `styloTransform`, `styloResolveLength`, `styloComputedAll`) pays only for restyles of the read element and its flat-tree ancestors. The rest wait.
- Any other flush (animation frames, layout, `getAnimations()`, `styloContainsAbsolutes`) pays for its own restyles and for everything waiting.
- A waiting element that a later read's chain reaches is paid then, once.
- A waiting element restyled again before anything needs it is paid once (merged).
- A waiting element that leaves the document is never paid.

So the model assumes exact, free invalidation and no extra cost per read. It is an upper bound.

## Results (`data/q1-*.txt`)

| per run                                  | antd            | Mantine (12 Jest workers) |
| ---------------------------------------- | --------------- | ------------------------- |
| wall                                     | 149.3 s         | 176.5 s                   |
| flushes (from reads / other)             | 9,434 / 377     | 62,825 / 564              |
| restyles today                           | 108,391, 2.30 s | 164,747, 1.22 s           |
| paid at the read (its chain)             | 5,634, 0.48 s   | 12,772, 0.41 s            |
| waiting, paid by a later read            | 1,861, 0.15 s   | 19,726, 0.14 s            |
| waiting, paid by a frame or layout flush | 1,137, 0.03 s   | 5,001, 0.06 s             |
| restyles of non-read flushes             | 2,286, 0.17 s   | 3,003, 0.05 s             |
| never paid: element removed first        | 91,554, 1.23 s  | 117,784, 0.51 s           |
| never paid: merged into a later restyle  | 4,399, 0.21 s   | 1,631, 0.03 s             |
| never paid: still waiting at the end     | 1,520, 0.03 s   | 4,830, 0.03 s             |
| CPU saved (upper bound)                  | 1.47 s (64%)    | 0.57 s (47%)              |

Most deferred work is never needed: tests render components, read one element's style and unmount. But antd's restyles total 2.30 s of CPU per run, on a 4-thread pool. Saving 1.47 s is about 1% of the wall time even if it all sat on the critical path, and t860's 10-round antd timing moved -3.1% with an A/A of +0.5% and was still a tie. Mantine's saving is 0.3% of its wall. The brief's 1.37 s bound (t871) was right about the size; it can't reach 3% of a 149 s run.

## What correct reads would need (question 2)

For the record, in case the cost of a restyle grows:

- **Pending invalidation.** Stylo handles a snapshot (attribute or state change) in `note_children` while it walks (`traversal.rs`, `invalidate_style_if_needed`), so before the traversal the engine can't tell what a change reaches. A read would have to run it first for every element with a snapshot, as Gecko's `Servo_ProcessInvalidations` does, and propagate dirty bits to the root. Sibling combinators, `:nth-child()` and `:empty` invalidate through it. `:has()` and `:nth-child(of)` invalidation already runs before the traversal (`invalidate_relative_selectors*`, `invalidate_nth_of_siblings`), as does sheet invalidation (`Stylist::flush(..).process_style`).
- **Inheritance and custom properties.** The read element's ancestors must be current, so the read styles its flat-tree path from the first one with a restyle hint or no style down to the element.
- **Styling a path.** Stylo has no entry point for it. `resolve_style` computes an unstyled element's style without storing it and ignores pending restyles, which is only right when nothing on the path is pending. `RecalcStyle::process_preorder` could run on each path element with a `note_child` that only notes, keeping `dirty_descendants` set for the siblings left waiting. `StyleEngine::flush` could then no longer return early with nothing logged while work waits.
- **Full flushes.** Sheet changes that rebuild cascade data (`ForCSSRuleChanges`; about 1,000 per antd run), queried containers (they need layout), animation ticks, layout and `getAnimations()` keep the whole traversal.
- **Animations and transitions.** Deferring a styled element's restyle moves the start of any transition it triggers to the next read or frame (t803's no-go for lazy reads). Deferring a new element's first style moves the start of its CSS animations: antd's motion classes start animations on insertion, and under fake timers they would start at the next frame instead. Deferral would have to be limited to unstyled elements in documents whose sheets declare no animations (`SHEET_CAP_*`), or to elements whose first style starts none, which is unknown before styling them.
- **`display: none` subtrees.** Stylo doesn't style below one; the existing on-demand path for those reads (`values.rs`) stays.
- **Slots and shadow roots.** The path is the flat tree (`flat_tree_parent`). Slot assignment already runs in the sync, before any styling.

With those limits the saving would be smaller than the model's: the model also defers restyles of styled elements and new elements that start animations.
