# t977: is element-web's peak PSS higher on 57f33da than on v0.0.14?

No. The +31% that t946 read on element-web is a start-up spike that lands on either version at random.

## Method

Run [51261166827](https://github.com/Dunqing/native-dom/actions/runs/51261166827) of `.github/workflows/t977-memory.yml` at a401782 (this branch). GitHub `ubuntu-latest` runners, 4 vCPUs, Node 26.15.0, monitor-native-dom 76cb650, element-web on the project pool (Vitest `threads`).

- The release builds come from t946's run 51249083941 (`packed-base`, `packed-head`). The md5s in each job's `machine.txt` match t946's: v0.0.14 b90a068 `642c249c…`, 57f33da `2ca669cb…`.
- Each job installs each version twice: base and base2 (v0.0.14), head and head2 (57f33da). That gives each version its own A/A control. One warmup round runs, then interleaved rounds rotate the order by round and job. Every install has its own module cache, with `bench:real:paired`'s arguments.
- element-web ran 8 jobs × 2 measured rounds, so 16 runs per install. trilium-client ran 2 jobs × 3 rounds, so 6 per install. One extra element-web job (job 8) ran with a per-thread V8 heap log preloaded (`heaplog.cjs`). Its timing is perturbed, so the comparisons leave it out.
- The monitor's PSS sampler is replaced by `ci/pss-sampler.mjs`. It reports the same peaks and also logs a timeline: per process, Pss, Pss_Anon, Rss and the thread count with thread names, every 500 ms.

The jobs ran on five CPU models (`results/machines.txt`), so the comparisons use same-job, same-round pairs.

## Results

element-web, `results/summarize.txt` (medians, bootstrap 95% intervals):

| Comparison                 | Peak PSS             | Wall time            |
| -------------------------- | -------------------- | -------------------- |
| head/base                  | 1.012 [0.990, 1.254] | 0.997 [0.984, 1.005] |
| head2/base2                | 0.969 [0.831, 1.037] | 1.000 [0.997, 1.004] |
| A/A base2/base (v0.0.14)   | 1.035 [0.955, 1.205] | 0.999                |
| A/A head2/head (57f33da)   | 0.962 [0.761, 1.045] | 0.999                |

The per-install medians are 1813, 1832, 2273 and 1815 MB. The ranges are 1607-3048 MB, and every install reaches about 3.0 GB at least once.

The timelines show two kinds of runs:

- **Start-up spike.** In the first ~12 s (about 2% of the run), Vitest's main process climbs to 1.9-3.0 GB with 3-4 worker threads (`WorkerThread`), then falls to ~1.2 GB once a major GC runs. Whether a GC lands before ~12 s decides whether this spike is the run's peak.
- **After the start.** The peak of the remaining 90% of samples is 1.6-1.9 GB on every install.

The spike set the peak in 8/16 (base), 6/16 (base2), 11/16 (head) and 6/16 (head2) runs. Per version that is 14/32 against 17/32. head and head2 are the same build, so the 11 against 6 is noise.

Peak after the start (`results/phases-element-web.txt`):

| Comparison              | Median | 95% interval   |
| ----------------------- | ------ | -------------- |
| head/base               | 1.001  | [0.989, 1.041] |
| head2/base2             | 0.979  | [0.952, 1.027] |
| A/A base2/base          | 1.017  | [0.963, 1.040] |
| A/A head2/head          | 0.981  | [0.961, 1.017] |
| (head+head2)/(base+base2) | 0.997 | [0.975, 1.035] |

In the heap-logged job, the spikes are V8 heap. At the spiked peaks, the worker isolates' summed `used_heap_size` is 2.0-2.6 GB, and `external_memory` is 30-43 MB. The run that didn't spike holds 1.2 GB. So the spike is JavaScript from the first files' module loading before a major GC, not native-dom's native (mimalloc) memory. Worker counts at the peak are the same on both versions (34-36 threads in the process tree, 3-4 Vitest worker threads).

t946's two rounds of 57f33da (2287 and 2341 MB) and its A/A reads (1875 and 2967 MB) fit this picture: spiked and unspiked runs.

trilium-client (secondary check, `results/phases-trilium-client.txt`): head/base 0.904 [0.826, 1.040], head2/base2 1.014 [0.943, 1.063], A/A 0.917 and 1.009. No difference, and no start-up spike.

## Consequences

- There is no regression to bisect. The suspects (42e2450, 980d1ac, 260a876, 5db65ca) are cleared for element-web.
- On element-web, the tree peak PSS from 2-3 rounds isn't a usable memory signal: whether a GC lands in the first ~12 s moves it by up to 1.4 GB. The peak after the first 10% of samples (`phases.py`) separates the versions within about ±4%.
