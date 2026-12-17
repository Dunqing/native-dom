| step | ew-nd-forks ms/file | ew-nd-forks % | ew-hd-forks ms/file | ew-hd-forks % | ew-nd-realm ms/file | ew-nd-realm % |
|---|---:|---:|---:|---:|---:|---:|
| worker start (Node bootstrap, Vitest worker runtime) | 263.9 | 11.7 | 692.4 | 28.9 | 46.0 | 5.0 |
| resolve: Node ESM | 244.3 | 10.9 | 238.8 | 10.0 | 20.4 | 2.2 |
| resolve: Node CJS | 43.4 | 1.9 | 34.4 | 1.4 | 4.7 | 0.5 |
| resolve: Vitest runner (RPC) | 12.3 | 0.5 | 9.6 | 0.4 | 17.0 | 1.9 |
| read: fs module cache, Node load | 157.0 | 7.0 | 171.8 | 7.2 | 42.4 | 4.6 |
| fetch: RPC and IPC | 82.5 | 3.7 | 65.6 | 2.7 | 25.2 | 2.8 |
| compile: vm (inlined, vm externals) | 152.5 | 6.8 | 109.0 | 4.5 | 74.9 | 8.2 |
| compile: Node ESM | 166.5 | 7.4 | 181.1 | 7.6 | 0.1 | 0.0 |
| compile: Node CJS | 78.7 | 3.5 | 63.3 | 2.6 | 0.0 | 0.0 |
| link: Node ESM, vm modules | 22.5 | 1.0 | 25.3 | 1.1 | 11.0 | 1.2 |
| runner glue (wrap, request, interop) | 263.0 | 11.7 | 211.9 | 8.8 | 62.5 | 6.8 |
| evaluate: dependencies | 135.5 | 6.0 | 91.8 | 3.8 | 81.9 | 8.9 |
| evaluate: Vitest runtime | 1.3 | 0.1 | 1.2 | 0.0 | 25.1 | 2.7 |
| evaluate: DOM library | 12.4 | 0.6 | 4.5 | 0.2 | 9.8 | 1.1 |
| evaluate: setup files | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| evaluate: project modules | 62.2 | 2.8 | 47.6 | 2.0 | 36.3 | 4.0 |
| environment setup (outside module bodies) | 9.2 | 0.4 | 0.2 | 0.0 | 9.0 | 1.0 |
| tests | 237.2 | 10.5 | 187.7 | 7.8 | 201.7 | 22.0 |
| teardown | 0.2 | 0.0 | 0.3 | 0.0 | 2.3 | 0.2 |
| garbage collector | 179.0 | 8.0 | 156.3 | 6.5 | 172.6 | 18.9 |
| other | 126.4 | 5.6 | 103.7 | 4.3 | 72.5 | 7.9 |
| **module loading (resolve..evaluate)** | 1171.1 | 52.1 | 1044.0 | 43.6 | 348.8 | 38.1 |
| busy worker CPU, s (files) | 1829.1 (813) |  | 1948.4 (813) |  | 742.3 (811) |  |
