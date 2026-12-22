# t871: getComputedStyle cost on antd, and the Stylo mirror's bytes

Measured on b90a068 (main, v0.0.14) plus the counters in `patches/instrumentation-and-candidates.diff`, release binding, Node 22.24.0, monitor-native-dom 4544c97, 4 vCPU / 15 GiB cloud container. Counts come from one antd run each (`scripts/count-preload.cjs` wraps `styloComputedValue`; `scripts/agg.mjs` sums per thread and takes each process's native counters once). The runs' wall times aren't comparable: some overlapped Cargo builds.

Both items are negative findings. Nothing is proposed for main.

## 1. Why `styloComputedStyleFor` is 17.7% of antd's test time

It didn't grow. t859's profile was the first by-function profile of antd (progress.md, r22 pass 3: "antd and Chatwoot never profiled by function"); the earlier profiles at most 5.6% were other suites.

What an antd run does (data/c6.txt, c7.txt):

- About 7,300 `styloComputedValue` calls. The 1,500 that take over 100 µs are 98% of the time (2.83 of 2.87 s in c4): they flush.
- About 106,000 elements restyled per run, 93% of them first styles of newly rendered elements. About 7,400 restyle an element that already had a style.
- About 27 µs per restyled element. t859's native profile puts the traversal's time in cascade (53%), custom properties and `var()` substitution (about 30%), matching (14%) and sharing revalidation (10%): antd's cssinjs styles.
- About 1,000 author sheet list changes per run (cssinjs inserting and removing `<style>`, rc-util's scrollbar measure adding and removing one per call). Stylo rebuilds the author cascade data for each, about 0.75 s per run in `Stylist::flush` and stylesheet invalidation.

Tried and dropped:

- **Moving the author sheets by diff.** A non-append change removed every author sheet from Stylo and added all of them again, so Stylo collected invalidations from every sheet. Removing and inserting only the changed sheets (`insert_stylesheet_before`) cut restyles of already-styled elements from 9,526 to 7,369 per run (c7 against c6), about 2% of all restyles, roughly 60 ms. Flush time stayed inside the runs' spread. Stylo still rebuilds the whole author cascade data on a removal (`DataValidity::FullyInvalid`) or a middle insertion, which is the 0.75 s.
- **Clearing Stylo's damage after each element's visit.** Stylo's Servo build visits every styled element whose `damage` is set, and nothing in native-core reads or clears it, so a traversal visits the styled siblings along its dirty paths. Clearing it changed visited elements by under 2% (117,000 to 119,000 either way): 91% of visits restyle.
- **Skipping the traversal when the read element can't change.** In 37% of the flush time inside `styloComputedValue` (1.37 of 3.70 s, c5), the read element was styled before and kept its style. But a flush can only be skipped safely when its pending work is inserted subtrees alone: Stylo invalidates attribute and state changes from snapshots during the traversal, and sheet changes in `process_style`. Those flushes are 86 ms per run (c6). Styling only the read element and its ancestors would need invalidation run apart from the traversal, a redesign of the flush.

Upstream (Stylo): removing or inserting a sheet anywhere but the end rebuilds the origin's cascade data.

## 2. The Stylo mirror's per-element bytes

The peak number of live `StyNode`s is small:

- antd: about 1,950 per process (c4), so about 0.6 MB of mirror at 322 B each.
- Mantine: at most 4,573 in one Jest worker, 17,052 summed over the 14 workers' own peaks (data/m1-mantine.txt). Peak tree PSS was 2,096 MB.

At the 100-150 B per element that t859 estimated as removable, that is under 1 MB per process and under 3 MB for Mantine's whole tree even if every worker peaked at once, well inside the peak PSS spread of these runs (antd 1,302 to 1,488 MB). The Rust that t859 found in antd's heavy file (45-49 MB) and Mantine's largest workers (54-68 MB) isn't the mirror.

Mantine also spends 3.4 s per run flushing inside `styloComputedValue` (60,000 calls, 170,000 restyled elements), a lead for a later task.
