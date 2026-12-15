# t679: release readiness audit for native-dom 0.0.12

Verdict: **not ready yet** (three blockers below, all small). Audited `179e5f4e..19d4b60` (53 commits); main has since gained five docs-only commits up to `92a04782`.

## Blockers

1. ~~**Stale published doc.**~~ Resolved by t681 `cde837f4` on main (README now states the machine-based limit). Original finding: `packages/vitest/README.md:143` (shipped in the npm tarball, still stale on `92a04782`) says the plugins "cap Vitest's automatic choice at four" in a single project and leave multi-project counts alone. `1c9d82a` replaced that with min(CPUs-1, performance cores, quarter of memory / 600 MiB), applied to sequence groups of implicit-count realmPool() projects. Outside t679's files; needs a one-paragraph fix task.
2. **No green CI on a commit with every change.** Last completed green `CI`: `c379cb50` (49608270187). `CI` on `943376a` and `19d4b60` were cancelled by newer pushes; `CI` 49618077675 and `WPT` 49618077579 on `92a04782` were queued at audit time. CONTRIBUTING: release workflows don't run the gate, so the tagged commit needs a green `CI` (or the full gate run on it).
3. **t677 running** ("keep element name case outside HTML", runtime behavior change). Release after it lands, or explicitly without it. t674 (measurement) and t678 (V8 audit, no product files) don't block. t190 ("Release re-prep 0.0.11-next.1") is stale-blocked and can be cancelled.

## Commits since 0.0.11, by package and kind

No breaking changes. The one breaking change near this range, `d2bc6d24` (remove `nativeDom({ youngGeneration })`), shipped in 0.0.11 and already has its note at `docs/migration.md:289`, so no migration note is required.

- **@native-dom/vitest** — feature: `3cded53` NATIVE_DOM_REALM_ENVIRONMENT warning, `bbeedad` NATIVE_DOM_REALM_LEFTOVER warning, `d8b9b3b` key scrolling (browser mode), `8e1a1f3` input action queue, `b48036e` microtasks between mouse-move events. Behavior: `1c9d82a` implicit realmPool() worker count (more workers, ~2x peak memory on big machines), `cd8b2b4` inline projects reuse workers. Fix: `44c1d2a` page replacing `process`, `3925078` realm GC hints in managed forks, `7625976`/`64e996e` realm errors and Requests. Internal: `1211a96` + revert `49f91e9` (net zero), `d12cc84`.
- **@native-dom/runtime** — feature: `b72e402` data:/blob: img load/error. Chromium-match (may change snapshots): `315bf91` background shorthand, `943376a` svg "clippath", `58eec0a` selectionDirection "forward" off macOS, `82d8f8d`. Fix: `5b659c5` popstate microtasks, `19d4b60` replace children. Perf: `a5447b3`, `b7238fc`, `5f82eae`. Tests: `05802a6`, `7fd298f`, `2fcde51`.
- **@native-dom/native-core + platform packages** — build: `54d80d6` glibc 2.17 x64 binding, `b8ec2d6` static Windows CRT, `6294897` platform floor check, `6a7e64c` runner smoke tests, `f840613` platform packages' Node range, `946a5b0` abort on panic (10.5 -> 9.5 MB). Fix: `18d7f52` hanging space. Perf: `c371fa8` Latin-1 strings, `537cb88`. Style: `4202adc`.
- **vitest-environment-native-dom, @native-dom/jest-environment** — no own changes (ship the runtime/vitest changes above).
- **Docs/CI/WPT only** — `65ffc62 005b021 54e7c82 a8d9a3c 3ace529 e7f2433 24de314 a8341a6 80c65d2 27d9d67 18eb7a8 7006750 0c07e94 2e468d1 91a0136 c379cb5`.

## Docs vs behavior

- `docs/diagnostics.md`: both new warnings documented (`NATIVE_DOM_REALM_ENVIRONMENT` :159, `NATIVE_DOM_REALM_LEFTOVER` :121); only ENVIRONMENT has a row in the symptom table at :16 (nit). `getting-started.md:111` covers happy-dom/jsdom in realmPool(). Other `NATIVE_DOM_*` env vars are in `options.md` and predate 0.0.11.
- Worker count: stale in `packages/vitest/README.md:143` (blocker 1).

## Release steps (CONTRIBUTING.md "Releases") and status

| Step | Status |
| --- | --- |
| Choose version: 0.0.12 on `latest`, or `0.0.12-next.0` on `next` | needs the user |
| Green `CI` on the commit to release (or the full gate on it) | pending (blocker 2) |
| `pnpm release:unified:check` (notices, release:packages:check, native-core pack) | passed on `19d4b60` |
| `pnpm release` on main: bumpp the 5 manifests + Cargo.toml, napi version sync, gate, commit `release: native-dom v0.0.12`, tags `native-core-v0.0.12` + `packages-v0.0.12`, push main and tags | needs the user's approval |
| Native Core workflow builds 8 bindings, check:compat, publishes native-core | runs on tag |
| JS Packages dispatched after Native Core when both tags share a commit; publishes + smoke | runs on tag |
| Published Smoke (manual) | after publish |
| GitHub release notes | draft below |

## Gate on `19d4b60` (local, linux x64)

All passed: `cargo fmt --check`, `pnpm -w check`, `docs:links`, `typecheck`, `test`, `build`, `pack:js:check`, `test:consumer`, `release:unified:check`, `release:packages:check`, `release:packages:pack`. Release binding rebuilt afterwards (`build:native`, 19.1 MB). CodSpeed: success on `19d4b60` (49613274691) and `92a04782` (49618077846). WPT: last completed success on `c379cb50` (49608270214); later runs cancelled or queued.

## Draft

Branch `wip/perf-2-t679-release` at `88120827` (Dunqing/Dunqing, on `19d4b60`): `CHANGELOG.md` (upgrade notes, features, fixes, perf, bindings) and the 0.0.12 bump of the 5 manifests, 8 platform packages, Cargo.toml and Cargo.lock. Preview only: `pnpm release` redoes the bump on main. The repo has no CHANGELOG; past releases used short GitHub release bodies, so either keep CHANGELOG.md or paste its section into the release.

## Actions needing the user's confirmation (once blockers clear)

- Version and dist-tag: `0.0.12` on `latest` (recommended: no breaking changes; 0.0.11 was `latest`), or `0.0.12-next.0` on `next` to try the larger default worker count first.
- Run `pnpm release` on main at the green commit, which pushes the release commit to `main` and tags `native-core-v0.0.12` and `packages-v0.0.12` (publishes to npm).
- Whether to land `CHANGELOG.md` or use the text as GitHub release notes.
