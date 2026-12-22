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

| per run                                  | antd            | Mantine (12 Jest processes) |
| ---------------------------------------- | --------------- | --------------------------- |
| wall                                     | 149.3 s         | 176.5 s                     |
| flushes (from reads / other)             | 9,434 / 377     | 62,825 / 564                |
| restyles today                           | 108,391, 2.30 s | 164,747, 1.22 s             |
| paid at the read (its chain)             | 5,634, 0.48 s   | 12,772, 0.41 s              |
| waiting, paid by a later read            | 1,861, 0.15 s   | 19,726, 0.14 s              |
| waiting, paid by a frame or layout flush | 1,137, 0.03 s   | 5,001, 0.06 s               |
| restyles of non-read flushes             | 2,286, 0.17 s   | 3,003, 0.05 s               |
| never paid: element removed first        | 91,554, 1.23 s  | 117,784, 0.51 s             |
| never paid: merged into a later restyle  | 4,399, 0.21 s   | 1,631, 0.03 s               |
| never paid: still waiting at the end     | 1,520, 0.03 s   | 4,830, 0.03 s               |
| CPU saved (upper bound)                  | 1.47 s (64%)    | 0.57 s (47%)                |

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

## Check of the method (t906)

The conclusion holds. Arithmetic: each column of the table adds up to the restyle total (antd 108,391, 2,299 ms; Mantine 164,747, 1,220 ms), and the saving equals merged plus removed plus still pending.

- **What the replay leaves out.** It times `recalc_style_at` of elements with a restyle kind only. The traversal is sequential (`traverse_dom(.., None)`), so nothing runs on other threads, but the rest of a flush isn't counted: the author cascade-data rebuild in `Stylist::flush` (about 0.75 s per antd run, t871), visits of elements on dirty paths that don't restyle (about 9% of visits, t871), the work around each visit in `process_preorder`, and the work after the traversal (`settle_animations`, rule tree collection). On antd the three wrapped read methods take 3.18 s, 1.05 s more than the restyles inside read flushes (2.13 s). If on-demand reads saved all of that as well, the saving would be about 2.5 s, 1.7% of the 149.3 s wall time. That is generous: the 9,434 read flushes include about 2,900 from methods the preload doesn't wrap, so the 1.05 s is approximate, and most of it is not saved (below).
- **Cascade-data rebuilds.** They rightly stay out. A read must bring the cascade data up to date before it styles its path, and 93% of antd's restyles are first styles of new elements (t871), which need it. Skipping a rebuild would need the cascade data itself to be rebuilt lazily, which Stylo doesn't support (`Stylist::flush` rebuilds the origin), and is a different change; at most it is the 0.75 s counted above.
- **CPU against wall.** The numbers are CPU seconds summed over workers. antd runs in one process (Vitest threads); its per-file durations sum to about 400 s over 148 s, about 2.7 busy workers on 4 vCPUs, so a CPU second on the critical path costs about one wall second. Spread over the workers, 1.47 s would save about 0.5 s of wall time (0.4%); the worst case is all of it on the critical path, 1.0%, or 1.7% with the left-out work above. Mantine's counters come from 12 Jest processes, and the data doesn't show how many ran at once. If all 12 shared the 4 vCPUs, a CPU second on the critical path could cost up to 3 wall seconds: 1.7 s, 1.0% of its wall time. Neither reaches the 3% bar, which is set on antd.
- **Small items.** Removed elements' styles are freed at removal, outside the timer, and the replay counts two traversal passes of one element in one flush as a merge. Both are small against the margin.
