| step | vueuse-nd-forks ms/file | vueuse-nd-forks % | vueuse-hd-forks ms/file | vueuse-hd-forks % | vueuse-nd-realm ms/file | vueuse-nd-realm % |
|---|---:|---:|---:|---:|---:|---:|
| worker start (Node bootstrap, Vitest worker runtime) | 106.6 | 19.5 | 127.1 | 16.1 | 1.5 | 0.7 |
| resolve: Node ESM | 48.0 | 8.8 | 130.1 | 16.5 | 2.5 | 1.2 |
| resolve: Node CJS | 7.6 | 1.4 | 7.6 | 1.0 | 1.5 | 0.7 |
| resolve: Vitest runner (RPC) | 4.7 | 0.9 | 4.1 | 0.5 | 4.6 | 2.2 |
| read: fs module cache, Node load | 28.3 | 5.2 | 100.5 | 12.7 | 4.2 | 2.0 |
| fetch: RPC and IPC | 23.2 | 4.2 | 24.7 | 3.1 | 7.0 | 3.4 |
| compile: vm (inlined, vm externals) | 33.2 | 6.1 | 17.1 | 2.2 | 21.8 | 10.5 |
| compile: Node ESM | 39.0 | 7.1 | 120.5 | 15.3 | 0.1 | 0.1 |
| compile: Node CJS | 30.8 | 5.7 | 30.6 | 3.9 | 0.0 | 0.0 |
| link: Node ESM, vm modules | 4.4 | 0.8 | 15.9 | 2.0 | 3.1 | 1.5 |
| runner glue (wrap, request, interop) | 38.1 | 7.0 | 38.9 | 4.9 | 14.6 | 7.1 |
| evaluate: dependencies | 56.3 | 10.3 | 35.2 | 4.5 | 25.0 | 12.1 |
| evaluate: Vitest runtime | 0.0 | 0.0 | 0.0 | 0.0 | 11.6 | 5.6 |
| evaluate: DOM library | 18.8 | 3.4 | 4.4 | 0.6 | 9.2 | 4.4 |
| evaluate: setup files | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| evaluate: project modules | 10.4 | 1.9 | 11.0 | 1.4 | 4.8 | 2.3 |
| environment setup (outside module bodies) | 10.3 | 1.9 | 0.3 | 0.0 | 8.4 | 4.1 |
| tests | 29.3 | 5.4 | 36.5 | 4.6 | 26.6 | 12.9 |
| teardown | 0.3 | 0.1 | 0.4 | 0.1 | 1.5 | 0.7 |
| garbage collector | 32.6 | 6.0 | 49.8 | 6.3 | 39.3 | 19.0 |
| other | 23.6 | 4.3 | 34.6 | 4.4 | 19.3 | 9.3 |
| **module loading (resolve..evaluate)** | 304.8 | 55.9 | 501.7 | 63.6 | 95.4 | 46.2 |
| busy worker CPU, s (files) | 70.9 (130) |  | 101.8 (129) |  | 27.1 (131) |  |
