| step | bus-nd-threads ms/file | bus-nd-threads % | bus-nd-realm ms/file | bus-nd-realm % |
|---|---:|---:|---:|---:|
| worker start (Node bootstrap, Vitest worker runtime) | 144.1 | 10.8 | 77.6 | 10.0 |
| resolve: Node ESM | 44.2 | 3.3 | 6.5 | 0.8 |
| resolve: Node CJS | 26.6 | 2.0 | 1.3 | 0.2 |
| resolve: Vitest runner (RPC) | 6.5 | 0.5 | 5.4 | 0.7 |
| read: fs module cache, Node load | 29.0 | 2.2 | 11.5 | 1.5 |
| fetch: RPC and IPC | 17.0 | 1.3 | 12.4 | 1.6 |
| compile: vm (inlined, vm externals) | 54.5 | 4.1 | 27.0 | 3.5 |
| compile: Node ESM | 57.1 | 4.3 | 0.1 | 0.0 |
| compile: Node CJS | 29.2 | 2.2 | 0.0 | 0.0 |
| link: Node ESM, vm modules | 2.9 | 0.2 | 2.9 | 0.4 |
| runner glue (wrap, request, interop) | 83.9 | 6.3 | 23.8 | 3.1 |
| evaluate: dependencies | 40.4 | 3.0 | 26.3 | 3.4 |
| evaluate: Vitest runtime | 3.8 | 0.3 | 13.1 | 1.7 |
| evaluate: DOM library | 19.3 | 1.4 | 12.6 | 1.6 |
| evaluate: setup files | 0.0 | 0.0 | 0.0 | 0.0 |
| evaluate: project modules | 8.0 | 0.6 | 6.6 | 0.8 |
| environment setup (outside module bodies) | 9.9 | 0.7 | 9.0 | 1.2 |
| tests | 600.0 | 45.1 | 410.8 | 53.1 |
| teardown | 0.4 | 0.0 | 1.5 | 0.2 |
| garbage collector | 76.7 | 5.8 | 91.3 | 11.8 |
| other | 77.5 | 5.8 | 33.8 | 4.4 |
| **module loading (resolve..evaluate)** | 338.7 | 25.4 | 125.8 | 16.3 |
| busy worker CPU, s (files) | 567.1 (426) |  | 329.5 (426) |  |
