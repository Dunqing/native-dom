# t669: code review of native-dom main f66428b7..cd8b2b4c (2026-12-15 SGT)

`/code-review` at medium effort on the range (89 commits, 329 files, +13301/-27555), reviewed at cd8b2b4c in one pass. Five findings came back. I checked each against the code. One was refuted. Four remain: 2 important and 2 nits. No finding matched a known gap in the board results for the commits' tasks (t624, t631, t635, t640), so none were skipped.

## Important

### 1. Two transitions of one property listed in one call share a `transition_id`
- Commit: 198161f "Hold pending CSS transitions until their first rendered frame"
- Where: `packages/native-core/src/stylo/css_animations.rs:128`
- Defect: the id comes from `previous` (the map from the last listing), keyed by (element, property). Inside the loop, the code writes new ids to `self.listed_transitions.entries` but never checks that map, so every transition of the same property in one set gets the same id. The runtime keys CSSTransition objects by `t|${transitionId}` (animations.ts `cssKey`), so those transitions merge into one object.
- Failure scenario: an element has a finished width transition still in the set (its `transitionend` is pending) and a new width transition. `getAnimations()` returns one CSSTransition for the two. `listed_transition_start` then sends cancel and finish to whichever start was written last.

### 2. A replacing transition inherits the old transition's id before `forget` runs
- Commit: 198161f
- Where: `packages/native-core/src/stylo/css_animations.rs:128`
- Defect: reusing an id depends only on (element, property). If the listing runs before the `TransitionRun` event that calls `ListedTransitions::forget`, a new transition of the same property gets the old transition's id, and with it the old CSSTransition object.
- Failure scenario: script changes `width` during a running width transition, then calls `el.getAnimations()` in the same tick. The runtime's `live` map returns the old CSSTransition object. `anim !== oldAnim` is false, and the old object's `finished` and cancel promises follow the new transition. Possible fix: drop the id on replacement, or also compare the stored creation time before reusing it.

## Nits

### 3. A queued traversal shrinks `history.length` after a later `pushState()`
- Commit: 4234c4d "Keep queued history traversals and fragment events in sync"
- Where: `packages/runtime/src/history.ts:104` (bounds check at :91)
- Defect: the task sets `#length` to the entries count captured at `go()` time. The comment at :99 says this matches Chromium, and a later push becomes visible again on the next traversal. Meanwhile `length` and the bounds check in `go()` disagree with `#entries`.
- Failure scenario: entries [a,b,c] at index 2. Call `back()`, then `pushState(d)` before the task runs. The task sets length to 3, so `history.go(2)` is rejected although d exists. Rated a nit because the behavior is documented as intended: confirm it in Chromium before changing it.

### 4. WPT job summary can show ✅ on a run that failed because of dropped subtests
- Commit: 4d9d2cc "Run WPT as parallel shards in GitHub Actions"
- Where: `packages/bench/src/wpt/summary.ts:49`
- Defect: the verdict looks only at `totals.unexpected`. The file list at :67 also counts files with `dropped` subtests, and the merge fails on drops unless `--allow-pass-drops` is set.
- Failure scenario: some recorded passing subtests stop running, and no subtest fails unexpectedly. The workflow fails, but the header shows ✅ above a "Files with unexpected failures" list.

## Refuted (not reported)

- a3a93b0 `packages/vitest/src/node/environment.ts:1169`: the reviewer said Node exposes `Request` as a get/set accessor, so the `typeof original.value === "function"` check would always fail and the window Request would never be installed. On Node 22.23.5 (here, in the main thread and in a `worker_threads` worker), `Object.getOwnPropertyDescriptor(globalThis, "Request")` is a data descriptor (`value`, `writable`, `enumerable`, `configurable`), which matches the code comment ("lazy data property"). Not checked on Node 24/26, which the package also supports (`engines`). If Node 24+ ever exposes an accessor there, this finding becomes real.

## Correction (t670)

Findings 1, 2 and 4 are false positives, as t670 found (results/t670-a1.json). Stylo cancels a replaced transition, and every flush ends in `settle_animations`, which drops finished and canceled transitions and forgets the old id before any listing. The WPT summary verdict is correct because `checkPassCounts` adds every dropped subtest to `totals.unexpected`. 7fd298f adds regression tests for the transition cases.
