# t963: cost of t935's float fix (14f32ac) and its removal

Not for main. Head measured: 5201c81 (wip/perf-2-t963, the code of 2b646e6; only the doc sentence differs).

- `final2.txt`: callgrind inclusive `LayoutEngine::update` instructions, `../t953-probe/blocks.mjs` (1,500 block sections,
  1 layout + 5 width relayouts), sides main 1950207, t953 14f32ac, head; release and dist (fat LTO, `CARGO_PROFILE_DIST_STRIP=none`)
  profiles, two runs each. Run-to-run noise is the allocator and V8 startup (mimalloc, HashSeed), about 0.3% with a float.
  `cg.sh`/`final2.sh` ran it (`/opt/node22/bin/node` directly: the `node` on PATH is a shim valgrind doesn't follow).
- `probe/`: t953's 105 cases (`../t953-probe/*.txt`, probe4.rs, debug builds checking every relayout) on 14f32ac (`.t953`) and head:
  identical apart from the `#ms` timing lines.
- `screen.log`: screen base 1950207 vs head, runs=3, dist bindings: no CHANGED row (base env-setup/jest-file-cycle skipped:
  that worktree had no built vitest/jest packages).
- `gate.log`: full gate plus native-core commands and release:packages:pack on 5201c81, all ok.
