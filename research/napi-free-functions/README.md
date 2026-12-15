# Document methods as free functions (t648)

Question: would exposing `NativeDocument`'s methods as free functions that take the document as an `External` (skipping Node's `napi_unwrap` of `this`) be a clear end-to-end win? Answer: no. Measured on main `946a5b0`, Linux x64 (4 cores), Node 22.23.5, release binding (`build:native`).

## Per call

`packages/native-core/src/napi/research.rs` adds `research*` free functions taking an `External` pointer to the document, next to the same methods. `micro.cjs` alternates them, 7 rounds of 2M calls, medians:

| Call          | Method   | Free function | Saved   |
| ------------- | -------- | ------------- | ------- |
| no-op         | 40.7 ns  | 22.7 ns       | 18.0 ns |
| `getAttribute`| 91.9 ns  | 79.9 ns       | 12.0 ns |
| `contains`    | 50.9 ns  | 37.7 ns       | 13.2 ns |

The audit's 35-48 ns unwrap cost was measured on a slower machine; here it is 12-18 ns.

## Calls per suite

`count-calls.cjs`, preloaded with `NODE_OPTIONS=--require`, counts `NativeDocument` method calls per process (monitor-native-dom harness, one run each, `calls-*.json`):

| Suite           | Native calls | Wall     | DOM own CPU (`domCpu`) | Saved at 15 ns | Saved at 48 ns |
| --------------- | ------------ | -------- | ---------------------- | -------------- | -------------- |
| ariakit         | 6,080,933    | 508 s    | n/a (3 load failures)  | 91 ms          | 292 ms         |
| react-hook-form | 366,369      | 8.9 s    | 2.72 s                 | 5.5 ms (0.2%)  | 18 ms (0.6%)   |
| radix-ui        | 133,574      | 13.7 s   | 4.35 s                 | 2.0 ms (0.05%) | 6.4 ms (0.15%) |

Ariakit's 91 ms is spread over workers whose test time sums to 1,405 s. Every saving is far inside run-to-run noise (several percent), so the conversion of about 240 methods and their callers was not done.
