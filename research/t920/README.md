# t920: review of t919 (CSS animation follow-ups)

Reviewed 3d0c091 (Stylo patch) and 3b40b04 (runtime) on wip/perf-2-t919, based on main f58785e.
Chromium 159.0.8154.112 (Playwright) is the reference.

Verdict: don't land 3b40b04 as it is. Finding 1 is a ~100x `getAnimations()` regression.
3d0c091 alone is fine.

## Findings

1. **Must fix (3b40b04, performance).** `syncCssAnimations` sets `holding` whenever the runtime
   holds any live `CSSAnimation` without a forwards fill (the default) or any finished one. In
   practice that's any page where `getAnimations()` has made an object. Each listing, meaning every
   `getAnimations()` and every animation frame while `live` or `endedCssAnimations` exists, then
   marshals every ended non-filling animation in the document, and the runtime keys each one.
   native-core keeps those animations until `animation-name` or `display: none` drops them, so a
   page that ran entrance animations keeps paying. `element.getAnimations()` with 1000 ended
   animations went from 20-23 µs to 1.75-1.88 ms, and with 200 from 10-11 µs to 321-334 µs
   (`cost.txt`, release bindings, 3 interleaved rounds). The cost grows linearly with ended
   animations, whatever the held object's fill. Fix: replace `ended: bool` with the node ids of
   the targets the runtime holds such objects for (the `endedCssAnimations` keys plus live
   non-filling or finished `CSSAnimation`s). native-core then builds `CssAnimationInfo` for ended
   non-filling animations of those targets only, so the cost is O(held objects). Files:
   `napi/style.rs`, `stylo/css_animations.rs`, `layout/rendering.ts`, `animations/animations.ts`
   and the tests that call `css_animations(…, true)`.
2. **Important, a residual gap of t919's claim (3b40b04).** An animation that ends and is then
   dropped (display: none, name, removal) with no listing in between leaves its object
   `finished` instead of `idle`. The drop loop goes by the previous listing's `_native.state`
   ("running"), so `endCssAnimation` holds it at its end. Probe `busyThenHide` gives
   `[0,"idle"]` in Chromium, `[0,"finished"]` on head and `[1,"finished"]` on base. Fix: when
   `endCssAnimation` would hold a `CSSAnimation` as finished but native-core should still have
   listed it (`fillsForwards(_native.fill) || holding`), cancel it. Otherwise move it to
   `endedCssAnimations`. Found by /code-review and confirmed here.
3. **Important, minor in practice (3b40b04).** A stale object still controls the new run.
   `styloHoldCssAnimation` and `styloControlCssAnimation` find a CSS animation by name and
   ignore the run in `transitionId`. Between a hide/show restart and the next listing,
   `old.pause()`, `cancel()`, `finish()` or a `currentTime` seek reaches the new run. Probe
   `pauseStale` gives `[new!==old, new running, old paused]` in Chromium, `[false,"paused","idle"]`
   on head and `[true,"paused","paused"]` on base. Fix: for a non-zero run, match it against
   `marks.run(key, name)` in hold and control, and return false on a mismatch.
4. **Pre-existing, extended by 3b40b04.** `reverse()` of an ended CSS animation freezes at its
   end. On f58785e this already happened with a forwards fill (`reverseFill`). It now also
   happens without fill (`reverseDetail`: running at 50 ms forever and listed). Before, the
   time ran back, though without its effect value. Chromium runs it back to 0 over 50 ms.
   Causes: `copyCssState` forces the end whenever native-core lists the animation as finished,
   and `_cssSetTimes` clears the pending reverse. Native-core's `apply_script_timings` also keeps
   an ended animation ended while `local >= end`, and nothing re-applies the timing later. Trusting
   the scripted object's own timing in `copyCssState` (`item.state !== "finished" ||
   animation.playState !== "finished"`) fixed playState and currentTime in a local try, but not
   the effect value, which needs the native-core side too.
5. Known, recorded gap: a restart during the delay keeps the old object (/code-review found it
   again).

## Checks with no finding

- **Stylo patch (`process_animations_for_pseudo`).** The Rust probes in `stylo-probes.patch` pass,
  with the verify mode on as in all Rust tests. They cover a nested hidden ancestor (also hidden
  together with the host), a `display: contents` host (a restyle keeps its animation; none to
  contents and contents to none to block restart it), no `::before` transition from the stale
  hidden style on show, and a host whose pseudo-element has no animation. They're worth keeping
  as regression tests.
- **Pages without CSS animations pay nothing.** On the runtime side, the early return is
  unchanged when neither map exists. The measurement screen against f58785e (`screen:side`
  alloc-counter builds, `--runs=3`) has every row within spread, no CHANGED row, and unchanged
  `rustCallsPerOp` for style and layout (`screen.log`).
- **Real-world, browser mode** (monitor-native-dom harness, release bindings). bits-ui passed
  1609/1620 (0 failed, 11 skipped) on both f58785e and 3b40b04, including its presence tests.
  base-ui-solid passed 10166/10644 (0 failed, 478 skipped) on both.
- **Bugs t919 claims to fix, compared with Chromium.** Removal (`removed`), the `::before`
  content going away (`pseudoGone`, after a listing), `play()` after the end keeping the
  object (`playAfterEnd`) and a new object after hiding (`hideRunning`) all match on head.
  Base gets them wrong. The other differences (`hideNoListing`, `renameOther` and the first read
  in `pseudoGone`) are the recorded "getters don't flush" gap.
- **GC.** A removed element whose ended non-filling animation had an object is collected
  (`leak` probe).

## Files

- `scenarios.cjs`, `chromium.cjs`: the probes and their Chromium runner (`node chromium.cjs`).
- `probe-t920.test.ts`: the same probes plus the leak and cost probes. Copy it into
  `packages/runtime/src/animations/` and run it with `vp test run`.
- `outputs.txt`: Chromium, base and head outputs. `cost.txt`, `screen.log`.
