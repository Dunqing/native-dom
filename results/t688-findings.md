# t688: audit of 92a04782..6e686c65 and refreshed 0.0.12 release audit

Main head audited: `6e686c65` ("Collect garbage synchronously at managed fork teardowns"). Release draft: `wip/perf-2-t679-release` at `eabc756` (rebased on `6e686c65`, Dunqing/Dunqing).

Verdict: **ready to release 0.0.12** once the user confirms the actions at the end. The three t679 blockers are cleared (README fixed by `cde837f`, CI green on `6e686c65`, t677 landed as `1f9b70c`). One new review finding (below) is an edge case in `1f9b70c` and doesn't block.

## (a) Independent review of 92a04782..6e686c65

`/code-review` at medium on `7cac727 1f9b70c d79bb92 f529ff3 6e686c6`. It reported three findings; two are already in the tasks' known gaps and are skipped:

- skipped: `Object.create(target)` shares the target's listener table (`f529ff3`, `packages/runtime/src/events/event.ts:1174`), t683 known gap 1.
- skipped: `createElementNS(HTML_NS, "BR")` serializes `<BR>` but acts void / raw text (`1f9b70c`, `packages/native-core/src/serializer.rs:80`), t677 known gap 3.

### Finding 1 (important, small; regression from 1f9b70c)

- Commit: `1f9b70c`. File: `packages/native-core/src/parser.rs:327` (SVG branch of the fragment-parser context).
- Defect: the context's local name is the stored tag name split after its first colon, meant for a created prefixed name (`createElementNS(svg, "s:foreignObject")`). Parsed elements have no prefix, so a parsed SVG element whose local name contains a colon is split too: `<svg><x:desc>` has local name `x:desc`, and the context becomes `desc`, an HTML integration point.
- Failure scenario: `div.innerHTML = '<svg><x:desc></x:desc></svg>'; div.querySelector('svg').firstChild.innerHTML = '<p>hi</p>'` makes `<p>` an HTML element. In Chromium the context local name is `x:desc` (not an integration point), so `<p>` is an SVG-namespace element, as native-dom did before `1f9b70c`.
- Fix direction: split only when the element was created with a prefix (record the prefix or local name in `set_element_name` when the qualified name has a colon) and use the whole local name otherwise.
- Verified by reading the code (`element_tag_name` returns the default name `x:desc` for a parsed element with no side-table entry, and the split applies to it); not run against Chromium in this task. Rare in real tests: it needs a colon in a parsed SVG tag name plus `innerHTML` on that element.

### Optimization comments and docs (user rule, decisions.md 2026-12-15 ~18:55)

- `f529ff3`: comment at `EVENT_LISTENERS` (`packages/runtime/src/events/event.ts`) gives the reason, V8 sources (`src/ic/ic.cc`, `js-generic-lowering.cc`) and the numbers (233 to 182 ns on Node 22, 276 to 211 on 24, 265 to 204 on 26; Mantine 32.65 to 31.25 s), and `node.ts` points to it. They match the commit message and `docs/design/performance.md` "Read a target's listeners with one load". OK.
- `d79bb92`: comment in `createBuiltinHTMLElementWrapper` (`packages/runtime/src/wrapper-factory.ts`) gives `IsSwitchOptimizable` (`bytecode-generator.cc`), 1.4 ns per case, 60-68 vs 98-118 ns, DIV 2-5 ns more; matches the commit and performance.md "Look up element interfaces in a Map". Nit: performance.md's DIV range (12-17 to 15-22 ns) gives 3-5 ns, the comment and commit say 2-5.
- `6e686c6` (managed fork GC; not a perf-2 board task): **nit, rule gap.** The code comments (`packages/vitest/src/node/realm-gc.ts`, `packages/native-core/src/v8_hints.rs`) give the mechanism (external-memory hard limit, synchronous footprint-reducing GC) but neither a measurement nor a pointer to it, and no V8 source reference. `docs/design/realm-mode.md` has the numbers (peak RSS -14.9%/-17.7% at 12 workers, -29.9%/-33.8% at 4; wall +3.0%/-0.1% and +1.7%/+0.7%), which match the commit message. Fix: add "measured in docs/design/realm-mode.md, Effect of the hints" and the V8 function the report reaches (`Heap::ReportExternalMemoryPressure` in `src/heap/heap.cc`; name not rechecked in this task) to the comment at the margin constant.
- `1f9b70c` and `7cac727` are not optimizations.

## (b) Release audit refresh (19d4b60..6e686c65)

### New commits since t679's range, by package and kind

- **@native-dom/runtime + @native-dom/native-core** — behavior (Chromium match): `1f9b70c` element names keep their case outside HTML (native `element_names` side table, serializer, SVG fragment context, clone/import). Perf: `d79bb92` element interface Map, `f529ff3` one-load listener table (Proxy of a target now shares its listeners).
- **@native-dom/vitest + @native-dom/native-core** — behavior: `6e686c6` managed forks run a synchronous full GC at small-heap teardowns (new napi `v8CollectGarbage`; lower peak RSS, up to ~3% wall).
- **CI** — `7cac727` wpt.yml merge job skips cancelled runs (plus doc wording).
- **Docs only** — `23ae62a 307ffc4 3791d55 1c9f3cf 92a0478 cde837f` (cde837f fixes the shipped `packages/vitest/README.md` worker-count paragraph, t679 blocker 1).

### User-visible changes tests may see, and migration.md

| Change | Commit | Seen in | docs/migration.md |
| --- | --- | --- | --- |
| `selectionDirection` "forward" off macOS | `58eec0a` | ariakit `press()` (3 tests; Chromium match, t687) | not covered; library note warranted under "Notes per library" (ariakit) |
| data:/blob: `<img>` fires load/error itself | `b72e402` | n8n AgentSkillViewer/SettingsSkillsView, InstanceAiEmptyView (Chromium match, t686/t687) | not covered; note warranted in "From jsdom"/"From happy-dom": tests that fire load/error by hand race the real event |
| element names keep case outside HTML | `1f9b70c` | snapshots of mixed-case SVG/XML names | not needed (rare; CHANGELOG upgrade note) |
| more realmPool() workers by default | `1c9d82a` | peak memory | covered (`docs/migration.md:300`, `getting-started.md`, vitest README) |
| managed-fork synchronous GC | `6e686c6` | lower RSS, slight wall cost | realm-mode.md only; CHANGELOG note |
| new warnings NATIVE_DOM_REALM_ENVIRONMENT / LEFTOVER | `3cded53`, `bbeedad` | stderr | `docs/diagnostics.md` (t679) |

The CHANGELOG draft carries all six as upgrade notes. The two migration.md notes are outside this task's files: a docs-only follow-up (gate `pnpm -w fmt`, `docs:links`) can add them before or after the release.

### Gate on 6e686c65 (local, linux x64)

All passed: `cargo fmt --check` (1 s), `pnpm -w check` (106 s), `docs:links`, `typecheck` (14 s), `test` (202 s), `build` (144 s), `pack:js:check` (11 s), `test:consumer` (46 s), `release:packages:check` (192 s). `release:packages:pack` was not run separately. `release:packages:check` left a 310 MB debug `.node` in `packages/native-core`; the release binding was rebuilt afterwards (`build:native`, 19.1 MB).

### CI on 6e686c65

`CI` 49681309718 success, `WPT` 49681309606 success (full manifest), `CodSpeed` 49681309689 success.

### Draft

`wip/perf-2-t679-release` at `eabc756`: rebased on `6e686c65`; `CHANGELOG.md` gains upgrade notes for `58eec0a`, `b72e402`, `1f9b70c`, `6e686c6` and perf entries for `f529ff3`, `d79bb92`; the version bump (5 manifests, 8 platform packages, Cargo.toml, Cargo.lock to 0.0.12) rebased without conflicts. Formatting checked (`vp fmt --check CHANGELOG.md`).

## Release actions needing the user's confirmation

1. Version and dist-tag: **0.0.12 on `latest`** (recommended: no breaking API change; 0.0.11 is `latest`). Alternative: `0.0.12-next.0` on `next`.
2. Run `pnpm release` on `main` at `6e686c65` (or the head then, if it has a green CI): bumps the manifests and Cargo.toml, runs the gate, commits `release: native-dom v0.0.12`, pushes it to `main` with tags `native-core-v0.0.12` and `packages-v0.0.12`, which start the Native Core and JS Packages publish workflows to npm.
3. Release notes: land `CHANGELOG.md` from the draft in the release commit, or paste its 0.0.12 section into the GitHub release (the repo has no CHANGELOG so far; past releases used GitHub release bodies).
4. Optional before releasing: fix finding 1 (`1f9b70c` parsed `x:desc` context) and add the two migration.md notes.

## Follow-up: fixed in this session (user: "Fix here")

- Finding 1 fixed on main by `7242352`: `createElementNS` records every name with a colon in `element_names`, and the SVG fragment context splits off a prefix only for recorded names. Chromium 158.0.8127.88 check: a parsed `<svg><x:desc>` context parses `<x-a>` as SVG, a created `s:desc` as HTML. (The review's `<p>` example was wrong: `p` is a breakout tag and is HTML in every case.) A regression test in `serialization.test.ts` fails without the fix.
- The `6e686c6` comment gap fixed by `f5b2335`: the margin constant and `v8CollectGarbage` name V8 14.6 `Heap::HandleExternalMemoryInterrupt` and `external_memory_hard_limit` (src/heap/heap.cc) and the measurement, pointing to realm-mode.md.
- The migration.md notes landed separately as `2758429` (another session), so this session didn't add its own.
- Gate on the fix (plus native-core jobs and `release:packages:pack`; release binding rebuilt): all passed. `/code-review` medium on the fix: no findings.
- Release: run `pnpm release` at main `f5b2335` (or later) once its CI is green; the CHANGELOG draft on `wip/perf-2-t679-release` doesn't list `7242352`/`2758429` yet (a one-line fix entry).
