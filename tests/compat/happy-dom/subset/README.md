# happy-dom selected compatibility subset

These selected compatibility cases are derived from the API areas covered by
the pinned upstream happy-dom suite, but are reduced to the MVP surface that
native-dom currently intends to support.

- Upstream repository: https://github.com/capricorn86/happy-dom
- Upstream commit: `cd6f87ff6bcf9636294272e49c8265d12d8439ec`
- Upstream license: MIT, preserved in `tests/compat/happy-dom/LICENSE`

The executable runner lives at
`packages/bench/src/happy-dom-compat-subset.test.ts` so it can compare the
native runtime with the installed `happy-dom@20.9.0` package in the same test.
