# Brief: native-dom test-time hot paths (from t829)

Goal: cut native-dom's own CPU during tests on its hottest paths, in every mode (realmPool, forks, browser mode), with Chromium behavior unchanged. t829 found this is the largest per-file cost native-dom owns: 21% of busy realm-worker CPU on base-ui-solid, 5-10% elsewhere. Keeping the code warm across realms moved it only about 7% (`research/t829/DESIGN-warm-runtime.md`), so the work is ordinary optimization of what these functions do, not of how they're loaded.

## Evidence

Self time of native-dom functions while tests run (setupVM excluded), from t829's realmPool profiles. Data: main `daf4918`, release binding (md5 `13b87c7a`), Node 22.23.5; `wip/perf-2-t829`, `research/t829/data/`; tool `scripts/nd-self.mjs`.

**base-ui-solid** (60.7 s native-dom test time of 271.7 s busy worker CPU):

| Function | Source | ms | Share of native-dom test time |
| --- | --- | ---: | ---: |
| `readLayoutBox`, own code plus its Stylo leaves | `packages/runtime/src/layout/layout.ts:303` | 4,665 | 7.7% |
| `_setInlineStyleProperty`, plus a Stylo leaf | `packages/runtime/src/dom/element.ts:1504` | 1,455 | 2.4% |
| `styloComputedStyleFor`, plus a Stylo leaf | `packages/runtime/src/layout/rendering.ts:1214` | 1,431 | 2.4% |
| `dispatchAlongPath` | `packages/runtime/src/events/event.ts:1504` | 833 | 1.4% |
| `#setAttribute` | `dom/element.ts` | 558 | 0.9% |
| `layoutGenerationOf` | `layout/layout.ts:192` | 554 | 0.9% |
| `computedStyleFor` | `layout/rendering.ts:1595` | 530 | 0.9% |
| `get cssText`, `documentSheetCaps` | `css/style-declaration.ts`, `layout/rendering.ts` | 877 | 1.4% |

A rough grouping of the same 60.7 s: style and CSS 18%, layout 14%, events 8%, the rest tree and attributes.

**Element Web** (34.1 s native-dom test time): `styloComputedStyleFor` 862 ms, `#setAttribute` 689 ms, `dispatchAlongPath` 424 ms, `runAnimationTick` 417 ms.

**Secondary, Element Web: the realm namespace workaround.** The getter installed on `vm.Module.prototype.namespace` (`packages/vitest/src/node/`; dist `environment-*.js` around line 100) creates a helper `SourceTextModule` per imported module per realm. Called from Vitest's `ExternalModulesExecutor.import`, it cost 3.9 s of CPU, about 5.6 ms per file and 0.7% of worker CPU. It exists because Vitest read `#namespace` from the worker context (t557, decision 2026-12-10 ~18:20).
- If a released Vitest now reads the namespace inside the context (t567), drop or bypass the workaround for those versions.
- Otherwise, check whether one helper per realm can link several modules, or whether a cheaper path exists.

## Steps

1. **Re-profile on current main** before changing anything: base-ui-solid browser mode and Element Web, through monitor-native-dom's harness.
   - Use `--env=ND_COMPARE_POOL=realm`; Preact's config pins `pool: 'threads'` otherwise.
   - Profile realm workers with t829's `fork-hook.cjs` and `patch-worker-entry.sh`, which write 15 s chunks; profiles written once at exit get lost on long workers.
   - Confirm the ranking above, then take the functions in order of measured time.
2. **For each hot function,** find what the time is. A few examples to check, not conclusions:
   - repeated layout or style reads the generation check could short-circuit;
   - Stylo calls that could be batched or cached per style generation;
   - string building in `cssText` and inline style serialization;
   - allocations in dispatch path building.

   Follow `docs/design/performance.md`, and keep Chromium behavior and the internal-state rules (`docs/design/internal-state.md`).
3. **Screen first.** Run `pnpm --filter @native-dom/bench screen`. Time a change only when the screen can't see it.
4. **Measure each kept change:**
   - release binding, confirmed by size and by the absence of the overflow-check panic text;
   - interleaved rounds with an A/A control on base-ui-solid and Element Web, plus VueUse or Preact as a check for short files;
   - pass counts next to every timing, and the commit and build for each number.

   This container's run-to-run spread was ±7-10% on these suites, and more after a restart, so use enough rounds and paired ratios, and report the per-function CPU change from profiles alongside wall time.
5. **Gate:** the "code in one or two packages" row of AGENTS.md. No WPT unless behavior changes, which it shouldn't. Follow the board's fix-task flow: push to `wip/perf-2-<id>`, and a separate review task lands it.

## Done when

Each targeted function either lands with a measured cut, with numbers in the commit message (and the screen counter change if one moved on purpose), or is recorded as investigated and left, with the reason.
