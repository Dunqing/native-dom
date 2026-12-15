# t666: n8n part 2 realm-only unhandled errors (WorkflowPreviewsAboveAssistant.test.ts)

Measured on native-dom `2fcde51` (main; release binding, 19 MB, no overflow-check strings, installed with `bench:real:install`), monitor-native-dom `6445e72` (main; its n8n config is the same as run #19's `48d598f`, and t663's workaround removal had not landed in it), n8n `0aa1436b`, Linux container with 4 CPUs and 15 GB RAM. `run.sh` passes the benchmark's own side arguments (`--known-failures-for=native-dom,happy-dom,jsdom`, `--skip-tests`, a per-side `--fsModuleCachePath`, `--no-cache`, the benchmark reporter), so part 2 runs the same 138 files and 2081 tests as run #19. "cold" means an empty module cache, as in the benchmark's warmup run.

## Errors

All 34 are the same error, from `Icon.vue`'s `import('./node-icons')`:

```
Error: Vite module runner has been closed.
 ❯ VitestModuleRunner.getModuleInformation vite/dist/node/module-runner.js:1197:26
 ❯ ../@n8n/design-system/src/components/N8nIcon/node-icons.ts:3:37
This error originated in "src/experiments/workflowPreviewsAboveAssistant/components/WorkflowPreviewsAboveAssistant.test.ts"
```

`@n8n/design-system`'s `Icon.vue` runs `await import('./node-icons')` in an immediate `watch` for every `node:` icon. The tests never await it. `node-icons.ts` imports hundreds of SVGs, so on a cold cache under part 2's CPU load the import can outlast the file. It then rejects once per waiting `Icon` instance (34) after Vitest closes the file's module runner. This is the same class as CredentialIcon.test.ts (t640, t649), which goes through the same `Icon.vue` code.

## Without intervention (part 2, `--shard=2/12`)

| side | runs | runs with errors | errors |
| --- | --- | --- | --- |
| native-dom realmPool, cold | 4 | 1 | 34 |
| native-dom realmPool, warm | 2 | 0 | - |
| native-dom vmThreads, cold | 2 | 0 | - |
| native-dom default pool, cold | 2 | 0 | - |
| happy-dom vmThreads, cold | 2 | 0 | - (1 unrelated InstanceAiInputMenu failure in run 2) |
| jsdom vmThreads, cold | 2 | OOM (exit 137) | - |
| native-dom realmPool, file alone, cold | 3 | 0 | - |

The race is rare and depends on load, so a few runs say nothing about which side reports it more often.

## With `node-icons.ts` delayed 3 s (`monitor-local-delay-plugin.diff`, local only)

A `load` hook in a local copy of monitor's n8n config waits 3 s before loading `node-icons.ts`, so the import always outlasts the test file, whatever the DOM.

| side | file alone | part 2 |
| --- | --- | --- |
| native-dom realmPool | 0/2 (worker exits first) | 1/1, 34 errors |
| native-dom vmThreads | 2/2, 34 each | - |
| native-dom vmForks | 0/2 (worker exits first) | - |
| native-dom default pool | 0/2 | - |
| happy-dom vmThreads | 2/2, 34 each | 1/1, 34 errors |
| jsdom vmThreads | 2/2, 34 each | OOM |
| happy-dom default pool | 0/2 | - |
| jsdom default pool | 0/2 | - |

Same stack on every DOM (`stacks/`). A vm-pool worker that keeps running reports the late rejection on any DOM. A worker that exits first (forks, vmForks, or a realm worker with no file left) loses it.

## Verdict

Not a native-dom bug. This is user-side late async work (an unawaited dynamic import in n8n's design system). It reaches every DOM on a vm pool whenever the import outlasts the file. realmPool reports it only because its worker keeps running other files. Handle it like CredentialIcon.test.ts: add the file to monitor's n8n `excludedFiles` on every side.
