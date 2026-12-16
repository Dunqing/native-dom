# t694 data

- `summary-main.txt`, `rounds-main/`: round set 1 (native-dom `efc8e2f`): realm, realm-vitest (Vitest loader prototypes), realm-gcoff, happy-off, native-off, project.
- `summary-margin.txt`, `rounds-margin/`: round set 2 (`0911225`): realm, m16, m32 (`T694_COLLECT_MB`), best (loader prototypes + GC hints off), happy-off.
- `summary-pin.txt`, `rounds-pin/`: round set 3 (`0911225`), React Query: realm, m16, pin (`scripts/pin-cwd-preload.cjs`), pin-m16, pin-m32.
- `*.cpu`: bash `time` of each harness invocation (real, user, sys). JSON reports have `outputTail` removed.
- `heap/`: `scripts/heap-preload.cjs` output per fork (max RSS, heap, native contexts, timeline [ms, contexts, used MB]).
- `profiles/`: summaries of the React Query worker CPU profiles (realm, realm with the loader prototypes, happy-off).
