# happy-dom selected compatibility subset

Cases taken from the API areas the pinned upstream happy-dom suite covers, reduced to the APIs native-dom supports.

- Upstream repository: https://github.com/capricorn86/happy-dom
- Upstream commit: `cd6f87ff6bcf9636294272e49c8265d12d8439ec`
- Upstream license: MIT, preserved in `tests/compat/happy-dom/LICENSE`

The runners are `packages/bench/src/happy-dom-compat-*.test.ts` (core, events, forms-style, observers and platform), so they can compare the native runtime with the installed `happy-dom` package (21.0.4 in the workspace catalog) in the same test.
