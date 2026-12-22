# Optimizer drops `export *` names (reproduction)

No native-dom in it. `lib-b` has no `exports`, a CommonJS `main` and an ESM `module`; `lib-a` does `export * from "lib-b"`, as `@solidjs/testing-library` does with `@testing-library/dom`. With `deps.optimizer.client` on (happy-dom), the pre-bundled `lib-a` has only `render`.

Run it outside any pnpm workspace (inside this repository, Vite takes native-dom's workspace root):

```sh
cp -r research/t922/repro /tmp/repro && cd /tmp/repro
pnpm install --ignore-workspace
pnpm vitest run                       # fails: [ 'render' ]
OPTIMIZER=off pnpm vitest run         # passes
```

For 5.2.0-beta.3, set `"vitest": "5.2.0-beta.3"` first. 5.2 makes `vite` a peer dependency, hence `vite` in `devDependencies`. npm 10.9 crashes resolving the beta's peers (`Cannot read properties of null (reading 'edgesOut')`), so use pnpm.

Results, 2026-12-22, Node 22.24.0, pnpm 10.28.0, vite 8.4.5, happy-dom 21.0.4:

| Vitest       | optimizer on                         | `OPTIMIZER=off` | `environments.client.resolve.mainFields: ["module", "main"]` |
| ------------ | ------------------------------------ | --------------- | ------------------------------------------------------------ |
| 5.1.2        | fails, `[ 'render' ]`                | passes          | passes                                                       |
| 5.2.0-beta.3 | fails, `[ 'render' ]`                | passes          | passes                                                       |

Upstream main at `0af8644` (2026-12-22) is 15 commits past `v5.2.0-beta.3` (`1400d80`). None of them touches `getDefaultResolveOptions()` or `resolveOptimizerConfig()` (`packages/vitest/src/node/plugins/utils.ts`) or the `vitest:config` and runner-transform plugins; the only change under `packages/vitest/src/node/{plugins,config}` is the `preParse` deprecation in `resolveConfig.ts`. Main wasn't built and run.
