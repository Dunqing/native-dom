# t639: the realm undo sweep (t634), measured locally

Sides: native-dom `005b021` (before) and `1211a96` (t634's undo sweep; main `54e7c82` differs only in docs), plus an A/A second install of `1211a96`. Release bindings built in separate target dirs (md5 `0861ec85…` before, `5c18970b…` after; only `packages/vitest` JavaScript differs, and only the `1211a96` tarball contains the undo code). Default `realmPool()` through monitor-native-dom `0fa2b61`'s harness (`--env=ND_COMPARE_POOL=realm`, `--known-failures-for=native-dom,happy-dom,jsdom`), one warmup run per suite discarded, 2 rounds in rotating order (before, after, A/A; then after, A/A, before). Machine: Claude Code cloud container, 4 CPUs, 16 GB, Node 22.23.5. CPU is the harness process tree's user+sys (`tools/cpu.py`); worker forks are counted with a `--require` preload (`tools/pidlog.cjs`). Leak warnings are capped at 3 per worker, so they are floors. Raw data: `runs/`, `summary-timing.md`.

## Timing and memory

| suite | side | wall s | CPU s | peak PSS MB | leak warnings | worker forks |
| --- | --- | --- | --- | --- | --- | --- |
| directus | before | 74.4, 63.7 | 230, 204 | 3876, 3127 | 15, 21 | 39, 38 |
| directus | after | 73.9, 62.0 | 227, 199 | 3757, 3088 | 31, 23 | 36, 36 |
| directus | A/A | 68.0, 62.7 | 218, 201 | 3090, 2887 | 20, 20 | 38, 36 |
| element-web | before | 243.3, 194.2 | 759, 607 | 2679, 2470 | 41, 29 | 88, 93 |
| element-web | after | 242.6, 235.9 | 758, 743 | 2786, 2350 | 77, 45 | 82, 88 |
| element-web | A/A | 242.3, 209.2 | 762, 658 | 2320, 2322 | 62, 47 | 85, 87 |
| n8n | before | 1155.3, 1036.6 | 3618, 3304 | 5452, 5433 | 4, 5 | 488, 496 |
| n8n | after | 1010.4, 970.6 | 3217, 3098 | 5495, 5486 | 5, 3 | 487, 496 |
| n8n | A/A | 1029.3, 1001.4 | 3284, 3199 | 5665, 5462 | 6, 1 | 495, 497 |

Pass counts are identical on every side: directus 118735/118898, element-web 7988/8475 (1 accepted), n8n 27387 or 27391/27843 with 1 failure in every run, warmups included: one realm worker dies of a V8 heap OOM (SIGABRT) per n8n run on both sides.

- directus, element-web: no change in wall, CPU or peak PSS beyond the A/A spread.
- n8n: after and A/A average 1003 s against 1096 s before (CPU 3200 s against 3461 s), but most of it is the first before run; in round 2 the gap (3-6%) is near the A/A spread (2-3%). A hint, not an established gain. Peak PSS unchanged.
- Leak warnings do not fall; on directus and element-web they are higher after the sweep.

## Recheck: are finished realms collected?

A local patch (`tools/recheck.patch`, not for commit) removed the warning cap and registered every finished realm in a host `FinalizationRegistry`, logging the files and major GCs until its collection. One run per side per round, not timed (`rc/`, `summary-recheck.md`).

| run | realms | saw 2+ major GCs in their worker | of those, never collected |
| --- | --- | --- | --- |
| directus before r1, r2 | 394 | 37, 45 | 17, 21 |
| directus after r1, r2 | 394 | 62, 41 | 28, 28 |
| element-web before r1, r2 | 697 | 58, 78 | 46, 45 |
| element-web after r1, r2 | 697 | 65, 61 | 52, 47 |

- Workers retire after about 8 files (element-web) to 10 (directus), and most see 0-1 major GCs, so 80-95% of realms are freed by the worker's exit, not by GC. Retirement bounds memory on both sides, which is why the sweep can't move peak PSS or time here.
- Of the realms that did see 2+ major GCs, about half (directus) to three quarters (element-web) stay alive until the worker exits, on both sides. Warned realms are rarely collected later (0-6 per run), so the warnings are real retention until retirement, not late collection. Their run-to-run variation comes from which realms happen to live through 2 major GCs before their worker retires.
- The sweep doesn't lower that retention; directus retains slightly more after it (28, 28 against 17, 21).

## Realm test flake

The five `packages/vitest/src/node/realm*.test.ts` files (four on `005b021`, which has no leak corpus), on each worktree:

| commit | idle | 4 concurrent runs |
| --- | --- | --- |
| `005b021` (before) | 0/20 failed | 0/40 failed |
| `1211a96` (after) | 1/20 failed | 9/40 failed |

Every failure is collect fixture's "warns once about a finished realm that stays in memory" seeing 2 `NATIVE_DOM_REALM_LEAK` warnings instead of 1. That test is unchanged between the two commits, so the flake is new with the undo sweep: a realm that holds nothing sometimes survives the test's forced GCs. Logs: `flake/` (after), `flake-base/` (before).
