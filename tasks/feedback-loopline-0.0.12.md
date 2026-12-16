# native-dom 0.0.12: feedback from migrating Loopline

Scope: 250 test files, 2,640 tests, Vitest 5.1.2, macOS arm64, Node 24.22+ not available for testing. The migration itself was clean once the runner was on Vitest 5. All 52 failures after 0.0.10 → 0.0.12 were tests asserting non-Chromium behaviour, and I found no native-dom gap.

## 1. Warn about Node 24 below 24.22.0 when realm mode is selected

This replaces my earlier SIGSEGV report. That crash is the Node 24 V8 bug [nodejs/node#62393](https://github.com/nodejs/node/issues/62393), not native-dom. The fix (V8 `0b94a9fd23ba`) shipped in Node 24.22.0; Node 22's V8 predates the bug, and Node 25+ has the fix.

- **Repro:** Node 24.14.1 with `nativeDom()`: 2 of 3 full runs and 2 of 11 runs of `packages/captions-client` (13 files) died with SIGSEGV in a `native-dom-vm-forks` worker, on random files including pure-logic ones. `forks` never crashed in about nine full runs.
- **Why realm mode hits it more:** one advisory for the same crash (GHSA-j3v4-xfqw-7r96) says it triggers when baseline-compiled code is reused in a new `vm` context, which is what `realmPool()` does on every file.
- **Suggestion:** when `nativeDom()` or `realmPool()` is active on Node `>=24 <24.22`, print a warning (in the style of `NATIVE_DOM_REALM_*`) naming #62393, 24.22.0 and `--no-sparkplug` as the interim workaround. The packages' `engines` (`^24.0.0`) and docs currently send Node 24 users straight into the affected setup.
- **Not verified:** whether 24.22+ clears it. I could only run 24.14.1.

## 2. 0.0.10 → 0.0.11 is a breaking jump with no notes

- The Vitest peer moved from `>=4 <5` to `>=5 <6`, so an existing user cannot follow the guide's "keep a runner upgrade separate".
- The 0.0.11 release notes list only package names; 0.0.12's upgrade notes are the format I needed.
- An "upgrading native-dom itself" section would have saved most of the triage below.

## 3. Failure kinds the migration guide does not key on

| Failure | Tests | Checked in Chromium | In the guide |
| --- | --- | --- | --- |
| `visualViewport.width = n` throws `TypeError` | 24 | yes, 147 (strict code) | one sentence, no table row |
| `Object.assign(getComputedStyle(el), …)` throws `NoModificationAllowedError` | 23 | yes, Playwright build 1255 | no |
| `textarea.value = v` then `fireEvent.change` no longer reaches React `onChange` | 2 | not run; standard React value tracking | no |
| `textarea.value` normalizes CRLF to LF | 1 | yes, build 1255 | no |
| `select()` focuses the control, so an `onFocus` handler that calls `select()` runs twice | 1 | yes, 147 | no |
| Accessible name loses a space | 1 | yes, build 1255 | yes |
| `ResizeObserver` initial delivery lands mid-test | 1, intermittent | yes, 147, including 0×0 and `display:none` targets | yes, but only as "state update outside `act()`" |

- **Contradiction:** `docs/agents.md` says failures from assigning read-only members "aren't Chromium behavior: native-dom allows both", while `migration.md` says other read-only members still throw. Read literally, the agent guide would have had me file the 24 `VisualViewport` failures as a gap.
- **Intermittent symptom:** the `ResizeObserver` case failed in about 5 of 41 runs, which a single before/after comparison cannot catch.

## 4. `compare-runs.mjs` reports renamed tests as MISSING

Vitest 5 formats `it.each` titles differently (`'English only'` became `English only`), so ten files and 86 passing tests looked like they had been lost. Printing new titles next to missing ones, or noting when a file's pass/skip counts are unchanged, would make renames obvious.

## 5. Realm-mode ergonomics

- **`NATIVE_DOM_REALM_LEAK` is noisy:** eight or more warnings per run, mostly naming different files each time. One end-of-run summary, like `NATIVE_DOM_REALM_ENVIRONMENT`, would be easier to act on. I did not run the retention diagnostic.
- **jsdom docblock files:** both such files failed, because `fake-indexeddb` round-trips a `Date` that then compares as `{}`. The warning named them and removing the docblock fixed it; `fake-indexeddb` is worth naming in that doc section.
- **No speed verdict:** this suite's wall time is set by a 26 s Miniflare file, and Vitest's own hint put worker reuse at about 1.7 s. Realm runs took 28.7–34.5 s against 25–33 s on forks, inside the noise.
