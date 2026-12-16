# t730: per-file realm setup cost

Investigation only. No runtime change landed.

## Setups measured

- **CI.** monitor-native-dom Benchmark run 49730904575 on native-dom `674dc5dcf` (GitHub runner, Linux x64, Node 26.13.1, release binding). Per-run JSON is in `data/ci-674dc5dcf/`. The run the report cites (`eba6ce61c`) has no artifacts left.
- **Local.** native-dom `1cef0d0` with a release binding (19.1 MB), monitor-native-dom `c5ab77a`, Linux x64 container with 4 vCPU and 15 GB. Node 22.23.5 unless stated; Node 24.22.3 for one comparison.
- **Phase timings.** `patches/t730-timing-instrumentation.diff` adds about 30 `performance.now()` marks per file. These numbers come from that build. It was reverted and is not on main.
- **Fixture.** 120 one-test files (`scripts/fixture-trivial.test.ts`) and 60 DOM-heavy files (`scripts/fixture-heavy.test.ts`), with 3 workers unless stated.

## 1. Why own cost stays flat under realmPool

Own cost is Vitest's summed `environmentLoad` (wall time) plus profiled `domCpuMs` (monitor-native-dom `docs/harness.md`, "Own cost"). realmPool cuts what own cost leaves out (Node startup and Vitest's module graph) and halves the environment part. The DOM part then rises, mostly from double counting.

CI `674dc5dcf`, profiled runs:

| | forks env | forks domCpu | realm env | realm domCpu | worker CPU forks → realm |
| --- | --- | --- | --- | --- | --- |
| mui-material (192 files) | 11.3-12.5 s | 18.8-19.7 s | 5.0-5.6 s | 20.0-22.4 s | 164-174 → 97-105 s |
| element-plus (166 files) | 10.4-10.7 s | 10.2-10.6 s | 3.9-4.2 s | 13.5-15.6 s | 139-148 → 88-98 s |

**Cause of the domCpu rise: per-file setup is counted twice.** `src/realworld-own-cost.ts` opens its setup window on a sample under `setupBaseEnvironment` or `loadEnvironment`.

- In vm pools, Vitest's `runVmTests` (vitest 5.1.2 `dist/chunks/vm.DNr3Eju_.js:1223-1242`) calls `loadEnvironment` and then `environment.setupVM`.
- With the environment module cached, `loadEnvironment` takes about 0.12 ms of CPU per file (local Element Plus profiles), so the 1 ms sampler almost never hits it.
- `setupVM` (the runtime factory, `new Window`, `installWindowGlobals`) therefore runs outside the window. Its samples go to `domCpuMs`, while Vitest's `environmentLoad`, already in own cost, includes the same time.

Evidence:

- **Local Element Plus** (`data/main-*.json`, `data/realm-*.json`; profiles in `profiles/`). Adding `setupVM` to the window's start frames (`patches/monitor-own-cost-setupVM.diff`, one line) changes realm `domCpuMs` from 14,560 to 12,219 ms and from 12,965 to 10,799 ms. Forks stay at 13,114 and 13,164 ms. That is about 13-14 ms per file counted twice.
- **Local own cost.** With the fix, local Element Plus own cost is about 20.4 s on forks and about 14.4 s on realm: 30% lower on realm instead of flat. That is timed env (forks 7.6 and 6.9 s, realm 3.0 and 2.8 s) plus profiled domCpu.
- **DOM-heavy fixture** (59 files). Outside setup, realm DOM CPU equals forks' (7.0-7.6 s against 7.1-7.4 s). The setup samples (400-480 ms) are the whole realm excess (`scripts/leak.py` reproduces the harness's totals to the millisecond).
- **CI.** Element Plus realm domCpu is 3-5 s above forks. About 2.2-2.5 s of that is the double count. The remaining 1-3 s did not reproduce locally on Node 22, where the corrected realm DOM CPU is below forks'. Unverified candidates are Node 26 and finding 3.

## 2. Where the per-file setup goes

Medians per file, warm workers, with each worker's first file left out:

| Phase | Fixture, Node 22 | Fixture, Node 24 | Element Plus, Node 22 | CI EP, Node 26 |
| --- | --- | --- | --- | --- |
| Vitest `environmentLoad` | 11.1-12.1 ms | | 19.2 ms (mean) | 21.3-24.2 ms |
| native-dom `setupVM` | 9.2-10.2 ms | 14.6 ms | 13.2 ms (mean 14.9) | |
| runtime factory (top level in the realm) | 4.6-5.0 ms | 7.9 ms | 6.3 ms | |
| `new Window` | 2.1-2.2 ms | 2.6 ms | 2.7 ms | 3.2-3.6 ms (`createWindowMs`) |
| `installWindowGlobals` | 0.9 ms | | 1.2 ms | 1.2-1.6 ms (`populateGlobalMs`) |
| `vm` context + prelude | 0.6 ms | 0.9 ms | 0.7 ms | |
| teardown (outside `environmentLoad`) | 0.4 ms | | 0.7 ms | |

- **Rust is not in it.** Compilation isn't either: `runInContext` takes 0.08-0.27 ms because the worker compiles the script once and realms share bytecode.
- **The factory builds 418 interfaces per realm.** That is 7,898 prototype keys: 4,882 accessors and 2,432 methods (`scripts/fixture-count.test.ts`). Half of its self time is the bundle's top-level function itself (class definitions), spread with no line above 2.3% of the factory's ticks. Installers follow, per file on Node 22 at 50 µs sampling:

  | Installer | Per file |
  | --- | --- |
  | `defineStyleAttributes` | 0.22 ms |
  | `defineEventHandlerAttributes` | 0.16 ms |
  | `installIndexedCollectionAccessors` | 0.15 ms |
  | SVG installers | about 0.25 ms |
  | `defineReflectedAttributes` | about 0.15 ms |
  | `platformBinary` (resolve and platformTargets) | 0.12 ms |
  | realm `DOMException` and errors | 0.1 ms |
- **`new Window`.** The constructor's self time is 0.9 ms. `installInterfaceTags` is 0.35 ms: each realm's first window runs `isInterfaceClass` over the whole tagged list, because `firstWindowTagged` is per realm (`packages/runtime/src/interface-tags.ts:390`).
- **About 4-5 ms of Element Plus's 19.2 ms is outside native-dom.** That is the gap between Vitest's `environmentLoad` and `setupVM`. `loadEnvironment` uses 0.12 ms of CPU per file, so the gap is mostly waiting, likely on the `rpc.resolve` round trip to the main process that `loadEnvironment` makes for every file in vm mode (`init.dGO4K2C0.js:72-80`). This is inferred, not instrumented.
- **The "15 ms vs happy-dom's 2 ms" comparison doesn't hold in the suites.** happy-dom's 1.3 ms per file (fixture, `vmForks`) comes from sharing its classes across a worker's windows. The benchmark runs happy-dom on forks: on CI, mui-material's env is 42.5-43.7 s (220-230 ms per file), and still 41.5-43.4 s with `--no-isolate`. native-dom realm's env (4.6-4.9 s) is the lowest of every side. Fixture `environmentLoad` per file: native-dom realm 11-12 ms, native-dom forks 67-71 ms, happy-dom forks 190-211 ms, happy-dom vmForks 1.3 ms (`data/envload.jsonl`).

## 3. The runtime factory is about 1.6x slower on Node 24

On the same fixture, the factory takes 7.90 ms on Node 24.22.3 against 5.02 ms on Node 22.23.5. `setupVM` takes 14.55 ms against 10.24 ms. Each figure is the median of 351 warm files over 3 runs per version, with the versions run one after the other, not interleaved.

The slowdown is spread across the factory: the top level is 1.4x slower and `defineStyleAttributes` 2.8x (`profiles/fixture-profiles.tar.xz`, `prof-fine` against `prof-fine24`). CI runs Node 26.

## Proposed fixes

Ranked. Gains are per file, and per suite for Element Plus (166 files) and mui-material (192).

1. **Harness: count `setupVM` as environment setup** (monitor-native-dom, one line plus a harness.md sentence; `patches/monitor-own-cost-setupVM.diff`).
   - Gain: realm `domCpuMs` falls by the setup it double-counted, 2.2-2.3 s locally on Element Plus. On CI, likely 2.5-3 s each on mui-material and Element Plus, unverified. Own cost then shows realmPool's saving (local Element Plus about -30%).
   - Risk: low. Only the vm-pool and realm sides' classification changes, and happy-dom's and jsdom's vm sides become consistent too. Their dashboard trends get a step.
   - Not landed: it changes the metric behind the 4x target, so it is the user's decision.
2. **Move worker-constant work into the realm-shared data**, as the CSS attribute table already is (realm-mode.md, "Per-file setup"). Candidates: the binding path (`platformBinary`), the first window's interface-tag scan, and descriptor prep in the event-handler and reflected-attribute installers. Objects stay per realm.
   - Gain: about 0.5-1 ms per file (5-8% of `setupVM`), so 0.1-0.2 s per suite.
   - Risk: low.
3. **Skip Vitest's per-file environment resolve in realmPool.** Pass the child an absolute environment path (`loadEnvironment` skips `rpc.resolve` for names starting with `/`), or ask Vitest to cache the resolve per worker.
   - Gain: up to about 4 ms per file of `environmentMs`, so 0.7-0.8 s per suite. Unverified until `loadEnvironment` is instrumented.
   - Risk: medium. The environment name reaches Vitest's environment checks and docblock handling.
4. **Find what makes the factory slower on V8 12.4+** (Node 24 and 26). Run a microbenchmark of `defineProperty` on dictionary-mode prototypes (`beginPrototypeSetup`) and of class definition across Node 22, 24 and 26. If the dictionary-mode trick or a particular installer pattern regressed, choose per V8 version.
   - Gain: up to about 3 ms per file on Node 24, unknown on 26.
   - Cost: about half a day.
5. **Lazy install of accessors.** Already measured and rejected (t617: -3 ms per file on Preact, with no end-to-end change; deferring the CSS accessors made radix-ui 13% slower in CPU). With fix 1 the -3 ms would show in own cost: about 0.5-0.6 s per suite, 2-4%.
   - Risk: medium (key order and descriptor parity, and deoptimization from defining on prototypes already in use).
   - Not recommended unless the target needs it.
6. **Share prototypes across realms**, as happy-dom does in vm pools. Gain: about 6-8 ms per file, toward happy-dom's 1.3 ms.
   - Risk: high. It drops the isolation realm mode exists for (realm-mode.md, "Why a realm per file"): prototype patches would reach later files, and `instanceof` against the realm's built-ins would break.
   - Not recommended.
7. **Not available:**
   - **V8 context snapshot.** Node's `vm` can't make a context from a snapshot: `node:v8` startup snapshots cover the main context and are set at process start.
   - **More code caching.** Realm mode already compiles once per worker.

## Out of scope, noted

- GC is 12-14 s of worker CPU on local Element Plus under both pools. That is 15% of realm worker CPU and 9% of forks'. Own cost doesn't count it, since GC samples carry no stack.
- On CI's realm side, DOM CPU is 77-80% of own cost on mui-material and Element Plus, even before fix 1. Per-file setup can't get the happy/native ratio to 4x. DOM CPU (t729, t731) is where the gap is.
