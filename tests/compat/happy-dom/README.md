# happy-dom compatibility

This directory tracks compatibility against upstream happy-dom tests.

- Upstream: https://github.com/capricorn86/happy-dom
- License: MIT
- Pinned commit: `cd6f87ff6bcf9636294272e49c8265d12d8439ec`

The MVP does not gate on the full happy-dom suite. The manifest marks each
upstream area as `pass`, `expected-fail`, `out-of-scope`, or `not-yet-run` so
compatibility can improve without hiding intentional scope boundaries.

Use `CHECKLIST.md` for the working gap list and implementation priorities.

If tests are vendored into this directory, preserve the upstream copyright and
license notice.
