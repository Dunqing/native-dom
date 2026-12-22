# t951: review of t950 (ended-animation listing cost)

Reviewed 4fb4487..aea70db on wip/perf-2-t950 (92803b4 = t919's 3b40b04 rebased, aea70db = t950's
fix) against Chromium 159.0.8154.112 (Playwright), on release bindings with a target dir per side.
Fix for the remaining cost: 1c44b6e on wip/perf-2-t951.

## Bugs t950 claims to fix (`outputs.txt`, Chromium in `../t920/outputs.txt` of wip/perf-2-t920, same today)

- busyThenHide: Chromium [0,idle]; main [1,finished]; aea70db [0,idle]. Fixed.
- pauseStale: Chromium [false,running,paused]; main [true,paused,paused]; aea70db [false,running,idle].
  New run fixed; the stale object ends idle, not paused (t950's known gap).
- removed, playAfterEnd identity, hideRunning identity, pseudoGone (after a listing): match Chromium on
  aea70db and 1c44b6e; main gets them wrong. The other differences are the recorded "getters don't flush" gap.
- reverseAfterEnd / reverseDetail (t920 finding 4): aea70db stays running at its end forever and listed
  (main ran back and finished). 1c44b6e matches Chromium on reverseAfterEnd ([running,0,finished,0]) and
  runs reverseDetail back to 0 and finishes, like main (opacity still differs: pre-existing).

## Cost (release, `cost-*.txt`, element.getAnimations() median us, interleaved rounds)

- t920's probe (1,000 ended non-filling animations, one held object): main 24.5-30.0, aea70db 26.4-33.0,
  fix 29.2-33.9. Finding 1 fixed.
- Remaining gap (`held` probe: document.getAnimations() during n short animations, then each
  element.getAnimations()):
  - n=200: main 9.1-13.6, aea70db 418-427, 1c44b6e 41-43.
  - n=1000: main 24.4-29.9, aea70db 2,269-2,374, 1c44b6e 127-129.
  - idle-frame CPU: same range on all sides.

## Real-world (browser mode, monitor-native-dom harness, release bindings, `suites.txt`)

bits-ui 1609/1620 (0 failed, 11 skipped) and base-ui-solid 10166/10644 (0 failed, 478 skipped) on both
main 4fb4487 and the fix c1458d1 (same code as 1c44b6e apart from a native allocation tweak).

## Running

Copy `probe-t951.test.ts` into `packages/runtime/src/animations/`, fix the scenarios path, and run
`pnpm exec vp test run src/animations/probe-t951.test.ts` in `packages/runtime` (PROBE_OUT, PROBE_TAG).
`node chromium.cjs` runs the scenarios in Chromium.
