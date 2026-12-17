# t846: Node 22 vs Node 26 on CPU-heavy browser-mode suites

Measured on native-dom main b9b0ec6, release binding (build:native, md5 908bf851, 19,343,632 bytes; one N-API binary loads on both Node versions), Intel Xeon @ 2.10GHz, 4 vCPU cloud container.
Node 22.23.5 (V8 12.4.254.21) and Node 26.15.0 (V8 14.6.202.34, official tarball via setup-repo's `pin`). Chromium 158.0.8127.88 headless shell for the reference profile.

## ckeditor (Trilium 30d9a544 packages/ckeditor5, t843's 8 heaviest files, one worker, nativeDomBrowser(), pool forks)

6 interleaved rounds, sides n22 / n26 / aa (Node 22 again); raw/A.summary. 441/441 pass in every run.

| metric | n22 median | n26 median | aa median | n26/n22 per round (median) | aa/n22 per round (median) |
| --- | --- | --- | --- | --- | --- |
| summed passing-test time | 28.59 s | 27.24 s | 28.03 s | 0.933-0.981 (0.958) | 0.956-1.028 (0.976) |
| worker CPU (process.cpuUsage, all threads) | 42.53 s | 39.17 s | 41.59 s | 0.909-0.950 (0.930) | 0.950-1.028 (0.976) |
| wall | 34.8 s | 33.5 s | 33.9 s | 0.929-0.991 (0.967) | 0.954-1.029 (0.972) |

Node 26 had the lowest worker CPU of the three sides in all 6 rounds.

Profiles (one per side, --cpu-prof 1 ms, main thread of the 8 workers; raw/buckets.txt):

| bucket | Node 22 | Node 26 |
| --- | --- | --- |
| test + library code | 15.57 s | 15.77 s |
| DOM runtime JS | 5.63 | 5.49 |
| module loading/compile | 3.42 | 3.68 |
| idle | 3.37 | 3.26 |
| GC | 2.09 | 1.68 |
| style/layout | 1.76 | 1.70 |
| crypto.getRandomValues | 1.35 | 1.47 |
| total sampled | 36.32 | 36.40 |

CKEditor library self time (raw/fns.txt), same container and hour, Chromium via cdp Profiler in the renderer:

| | Node 22 | Node 26 | Chromium 158 |
| --- | --- | --- | --- |
| listenTo | 0.56 s | 0.60 | 0.69 |
| fire | 0.65 | 0.65 | 0.48 |
| set | 0.53 | 0.49 | 0.39 |
| all ckeditor5 / @ckeditor frames | 13.88 | 14.04 | 10.91 |

Chromium unprofiled, same 8 files, one worker: 16.18 s summed test time (one run).

## bits-ui (monitor-native-dom 3822d58 harness, 951affd8)

Default workers, 5 rounds (raw/B.summary): A/A 0.889-1.210, too noisy; n26 above the mean of both Node 22 sides in 5/5 rounds (1.04-1.14).
One worker, 4 rounds (raw/C.summary): 1609 pass, 0 fail every run.

| metric | n22 | n26 | aa | n26/n22 (median) | aa/n22 (median) |
| --- | --- | --- | --- | --- | --- |
| summed test time | 87.2 s | 88.7 | 88.8 | 0.987-1.064 (1.017) | 1.009-1.035 (1.026) |
| worker CPU | 112.4 s | 121.1 | 114.3 | 1.046-1.142 (1.078) | 1.000-1.050 (1.039) |
| wall | 124.2 s | 129.3 | 126.0 | 1.022-1.090 (1.045) | 0.999-1.041 (1.030) |

Profiles (one per side, one worker, raw/bits-buckets.txt): non-idle main-thread time 116.0 s vs 122.0 s (module loading +2.0, node/native +2.0, DOM runtime JS +1.0, Vitest +0.7); library code 31.4 vs 31.5 s.
Startup (raw/startup.txt, 10 interleaved): `node -e 0` 28.5 vs 35.5 ms CPU; importing vitest + runtime 168 vs 185 ms.
