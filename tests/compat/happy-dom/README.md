# happy-dom compatibility

This directory tracks compatibility against upstream happy-dom tests.

- Upstream: https://github.com/capricorn86/happy-dom
- License: MIT
- Pinned commit: `cd6f87ff6bcf9636294272e49c8265d12d8439ec`

The MVP does not gate on the full happy-dom suite. The manifest marks each
upstream area as `pass`, `expected-fail`, `out-of-scope`, or `not-yet-run` so
compatibility can improve without hiding intentional scope boundaries.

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
pnpm compat:happy-dom:upstream -- --areas nodes
pnpm compat:happy-dom:upstream -- --areas query-selector,event --keep
pnpm compat:happy-dom:upstream -- --areas html-parser --limit 5 --report tmp/parser-smoke.json
pnpm compat:happy-dom:upstream -- --areas range,selection,tree-walker --report tmp/dom-traversal.json
```

The report is a compatibility manifest, not a strict CI gate. It records area
and file totals, aggregate `gapSummary` buckets, capped per-file failure
samples, and the first 500 in-scope gap samples. Any `unexpected-fail` means
the runner itself found an unclassified breakage.

The default area list intentionally stays on folders that are already green.
Additional upstream folders are still tracked in `manifest.json` as
`not-yet-run`, `expected-fail`, or `out-of-scope` so new compatibility work can
be pulled into the runner one classified area at a time.

Use `CHECKLIST.md` for the working gap list and implementation priorities.

If tests are vendored into this directory, preserve the upstream copyright and
license notice.
