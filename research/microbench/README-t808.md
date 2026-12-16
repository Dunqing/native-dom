# t808: contains and compareDocumentPosition from the link mirror (blocked)

Commit 19c48cf on `wip/perf-2-t808` makes t731's proposals #1 and #2. It also makes two common cases about 1.5× slower, so it is not on `main`.

## Measurements

- Setup: release binding, 19 158 912 bytes, md5 `a7d9673450fb6e16f1ad48f7b6ffd61b`. Linux x64, 4-vCPU Xeon @ 2.30 GHz, Node v22.23.5.
- Comparison: the runtime dist of `main` (3102aa2) against 19c48cf. Each side runs in its own process, 6 interleaved repetitions of 15 samples, no forced GC. A/A stayed between 0.97× and 1.01×.
- Data: `data-t808/ab-shallow.json`, `data-t808/ab-deep.json`.

| Workload                                                                       | main   | 19c48cf | ratio     |
| ------------------------------------------------------------------------------ | ------ | ------- | --------- |
| `contains`, ancestor of a button, 250 targets                                  | 68 ns  | 26 ns   | 0.39×     |
| `compareDocumentPosition`, button and ancestor                                 | 82 ns  | 26 ns   | 0.31×     |
| `compareDocumentPosition`, adjacent `<li>` siblings                            | 100 ns | 147 ns  | **1.48×** |
| `compareDocumentPosition`, buttons in adjacent `<li>`s                         | 104 ns | 163 ns  | **1.57×** |
| `contains`, ancestor 12 levels above a target 16-25 deep                       | 70 ns  | 31 ns   | 0.44×     |
| `contains`, unrelated container, target 16-25 deep (click outside)             | 133 ns | 201 ns  | **1.51×** |
| `compareDocumentPosition`, target 16-25 deep against an ancestor near the root | 163 ns | 250 ns  | **1.54×** |

## Cause

`TreeLinks#isInclusiveAncestor` costs 4.6-5 ns per ancestor: 8.6 ns for 2 steps, 26.9 for 6, 54.6 for 11 (`data-t808/walk-cost.txt`, `walk-cost.ts`). A native `contains` costs about 65 ns plus 3 ns per level, 156-164 ns at depth 31. So the walk is cheaper only for short chains. Every case native still answers now pays both.

- Pairs where neither node contains the other, as when sorting nodes, walk twice (once from each node) and then call native.
- A `contains` that returns false for a target more than 12 levels deep walks 12 ancestors, then calls native.

t731 measured only ancestor pairs near the root, so its README and result overstate #1 and #2.

## Options

1. Land nothing from #1 and #2. Recommended until one of the designs below is measured on all the shapes above.
2. #1 with a shorter walk, at most 3-4 ancestors. That answers near ancestors (event delegation, `menu.contains(target)` a few levels down) and adds about 15-20 ns before native everywhere else. Needs the same A/B.
3. A faster walk in `tree-links.ts` (outside t808's files): one chunk lookup per chunk change, no per-step id range check. If a step dropped to about 2 ns, an unbounded JS walk would beat native at any depth, and #1 would have no losing case. #2 would still need a JS tree-order compare (depths, common ancestor, a bounded sibling scan) to avoid the two-walk cost on unrelated pairs. Both are new designs, with more code than t731 proposed.

WPT `dom/nodes` on 19c48cf passed: https://github.com/Dunqing/native-dom/actions/runs/49818070058. The screen and the gate were not run, since nothing is landing.
