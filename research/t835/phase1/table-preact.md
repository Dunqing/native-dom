| step | preact-nd-threads ms/file | preact-nd-threads % | preact-nd-realm ms/file | preact-nd-realm % |
|---|---:|---:|---:|---:|
| worker start (Node bootstrap, Vitest worker runtime) | 115.3 | 38.5 | 2.2 | 1.6 |
| resolve: Node ESM | 6.7 | 2.2 | 0.3 | 0.2 |
| resolve: Node CJS | 0.2 | 0.1 | 0.1 | 0.1 |
| resolve: Vitest runner (RPC) | 2.6 | 0.9 | 2.3 | 1.6 |
| read: fs module cache, Node load | 6.9 | 2.3 | 4.3 | 3.1 |
| fetch: RPC and IPC | 7.3 | 2.4 | 3.9 | 2.8 |
| compile: vm (inlined, vm externals) | 25.8 | 8.6 | 10.6 | 7.6 |
| compile: Node ESM | 4.5 | 1.5 | 0.1 | 0.1 |
| compile: Node CJS | 0.0 | 0.0 | 0.0 | 0.0 |
| link: Node ESM, vm modules | 0.8 | 0.3 | 1.7 | 1.2 |
| runner glue (wrap, request, interop) | 23.9 | 8.0 | 6.2 | 4.4 |
| evaluate: dependencies | 0.0 | 0.0 | 0.2 | 0.2 |
| evaluate: Vitest runtime | 2.7 | 0.9 | 13.0 | 9.3 |
| evaluate: DOM library | 18.7 | 6.3 | 11.0 | 7.9 |
| evaluate: setup files | 0.0 | 0.0 | 0.0 | 0.0 |
| evaluate: project modules | 1.3 | 0.4 | 1.7 | 1.2 |
| environment setup (outside module bodies) | 9.4 | 3.2 | 8.8 | 6.3 |
| tests | 36.6 | 12.2 | 38.0 | 27.2 |
| teardown | 1.5 | 0.5 | 2.1 | 1.5 |
| garbage collector | 17.2 | 5.7 | 19.0 | 13.6 |
| other | 18.0 | 6.0 | 14.2 | 10.2 |
| **module loading (resolve..evaluate)** | 77.5 | 25.9 | 49.2 | 35.2 |
| busy worker CPU, s (files) | 31.4 (105) |  | 14.7 (105) |  |
