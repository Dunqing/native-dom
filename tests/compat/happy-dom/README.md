# happy-dom compatibility

This directory tracks compatibility against upstream happy-dom tests.

- Upstream: https://github.com/capricorn86/happy-dom
- License: MIT
- Pinned commit: `cd6f87ff6bcf9636294272e49c8265d12d8439ec`

`manifest.json` marks each upstream area as `pass`, `expected-fail`,
`out-of-scope`, or `not-yet-run`, and lists every failing test that is expected,
with a reason: `deliberateDifferences` where native-dom follows Chromium and
happy-dom doesn't, `knownGaps` for native-dom gaps, and `outOfScope`.

## Full upstream runner

Run the pinned upstream target folders with:

```sh
pnpm compat:happy-dom:upstream
```

The runner clones/checks out the pinned commit into `.cache/happy-dom-upstream`,
generates a temporary aliased suite under `tmp/happy-dom-upstream-compat`, and
writes `tests/compat/happy-dom/upstream-report.json`.

Useful focused runs:

```sh
pnpm compat:happy-dom:upstream -- --areas=nodes
pnpm compat:happy-dom:upstream -- --areas=query-selector,event --keep
pnpm compat:happy-dom:upstream -- --areas=html-parser --limit=5 --report=tmp/parser-smoke.json
```

The report is a compatibility manifest, not a strict CI gate. It records area
and file totals, aggregate `gapSummary` buckets, capped per-file failure
samples, and the first 500 in-scope gap samples.

Each failing test's status comes from `manifest.json`. It is `out-of-scope`
only when `outOfScope` lists the test, or its whole file, with a reason, and
`expected-fail` only when `deliberateDifferences` or `knownGaps` lists it.
Any other failure, and any import or shim error, is `unexpected-fail`, so a
new failure cannot pass as expected because of its name. Classify it in the
manifest with a reason, or fix it.

The default area list stays on folders that are classified. Before landing a
change to runtime DOM APIs, the run reports 0 unexpected failures.

`subset/` describes the smaller selected subset that
`packages/bench/src/happy-dom-compat-subset.test.ts` runs in `pnpm -w test`,
comparing native-dom with the installed happy-dom package.

If tests are vendored into this directory, preserve the upstream copyright and
license notice.
