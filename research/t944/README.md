# t944: v0.0.15 real-world Node-environment suites

native-dom 57f33da (v0.0.15 candidate) against b90a068 (packages-v0.0.14), monitor-native-dom 76cb650,
Node 24.24.0, release bindings built with a target dir per side (`scripts/build-native-dom.sh`,
19.4 MB each, no overflow-check strings, commit recorded in each report's `nativeBinding`).
One run per entry, `--dom=native-dom --runs=1 --warmup=0`, layout off (harness default), the suites'
known failures applied. Vitest suites (tiers default and extended) ran with `--pool=vmThreads` and
`--pool=vmForks` (realm mode); the Jest suites (mantine, react-hook-form), trilium-client and
element-plus also ran on the default pool. Wall times in the reports are not results (t946 times).

Result: no failure on 57f33da that b90a068 doesn't have. Every pass count is identical, except
reka-ui-core vmThreads, where b90a068 also failed
`ConfigProvider/translations.test.ts > ... > Toast > announces the messages it is given`
(passes on b90a068 vmForks and on 57f33da in both pools; not rerun, likely timing).

The failures shared by both sides are the known vm-pool ones (as in t848): tanstack-query-core
(3, tests that delete window/document), vueuse vmThreads (4, useDateFormat timezone), reka-ui-core
(3, PopperContent.build bundle tests), element-plus vm pools (crowdin-generate docs test).

`compare.md` is the table (`python3 compare.py`); `head/` and `base/` hold each run's JSON report
and log.
