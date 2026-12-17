# t839: module-count diagnostic and pre-bundling check

Head 1ee5d52 (wip/perf-2-t839) on main 70c07b1; release binding md5 bb060a74; Node 22.23.5; 4 CPUs.

- modules-*.txt: NATIVE_DOM_VITEST_MODULES=1 reports under realmPool (monitor harness, --env=ND_COMPARE_POOL=realm).
  Element Plus: 799 modules per file (602 lodash-es); with lodash-unified pre-bundled via test.deps.optimizer.client: 213;
  with ssr only: 799 (no effect). Chatwoot: 351, no dominant package (date-fns 32).
- rounds-ep.txt: Element Plus under realmPool, base / client pre-bundling (bundle) / base again (aa), one warmup each,
  3 interleaved rotating rounds. Medians base 31.46 s, bundle 28.20 s (0.896x), aa 30.81 s.
  Per round bundle/base 0.925, 0.908, 0.886; aa/base 0.979, 1.025, 1.002. 2444/2611 passed on every run.
- screen.json: measurement screen, base 70c07b1 vs head 1ee5d52, --runs=3: no CHANGED row.
