# native-dom + @cloudflare/vitest-plugin (local experiment, nothing pushed)
Versions: native-dom main 04343e1b (packages 0.0.12 built locally, release .node copied into node_modules), npm @native-dom/vitest 0.0.12 + vitest-environment-native-dom 0.0.12, vitest 5.1.2, @cloudflare/vitest-plugin 1.12.1, Node 22.23.5.
Sample: sample/ (main build), sample-npm/ (published 0.0.12). Configs in sample/cfg/{A,B,B2,C,D}.ts; reporter sample/rt-reporter.mjs prints each project's pool/environment and per-test runtime (task.meta). Logs: run-*.log, npmrun-*.log.
Prereq found: environment "native-dom" resolves package vitest-environment-native-dom; without it installed: "Failed to load url .../native-dom". Published native-core needs the platform package (@native-dom/native-core-linux-x64-gnu) installed explicitly here (npm optional-deps).

## main (04343e1b)
| Layout | worker project | dom project | result |
|---|---|---|---|
| A nativeDom() only in dom project | cloudflare-pool, env node, UA Cloudflare-Workers | native-dom-vm-forks (realmPool), env native-dom, Chrome UA, document=object | both pass |
| B nativeDom() root, worker extends:false | same | same | both pass |
| B2 root, worker extends:true + environment:"node", dom explicit env | same | same | both pass (without explicit dom env, dom would get node: nativeDom leaves root env unset when any project names one -> "document is not defined") |
| C root, both extend, worker names no env | cloudflare-pool, env native-dom | realmPool, native-dom | worker FAILS: `TypeError: Unexpected custom environment "native-dom" in project .` ("remove the environment configuration"), thrown by parseProjectOptions at CloudflarePoolWorker.start |
| D one project, both plugins | cloudflare-pool, env native-dom | (same project) | both files fail, same error |

## published 0.0.12 (no environment default)
A, B, C: worker passes; dom fails `document is not defined` (env node, pool forks) unless dom names environment: "native-dom" (A2, B3, C2: both pass, dom on realmPool). C is NOT misrouted on 0.0.12: it sets pool only on native-dom-env projects.

## Why C breaks
nativeDom()'s `config` hook runs while Vitest resolves the config (before project resolution) and writes environment "native-dom" into the root and every extending inline project (and realmPool where no pool). Cloudflare's plugin has no `config` code touching pool/environment; its `configureVitest` (later phase) overwrites project.config.pool = "cloudflare-pool" and poolRunner, so the pool is correct (realmPool is replaced), but it never touches environment, and its pool rejects any environment other than node. So nativeDom's environment survives and the pool throws. Cloudflare doesn't use projects itself; docs use inline projects with the plugin in each project.

## Recommendation
Register nativeDom() only in the DOM project (A) or root with the Worker project `extends: false` (B); or name `environment: "node"` explicitly on the Worker project. Unverified: separate project config files/workspace globs (not run; README says globs make root env stay unset).
Proposal: in addDefaultEnvironment/addDefaultPool, skip an inline project whose own `plugins` list contains a plugin named "@cloudflare/vitest-plugin" (or, more generally, treat a project with any plugin that sets a pool as opt-out) -- or document that the Worker project needs `environment: "node"`.
Note: vitest warns "node:inspector not available" (cloudflare plugin, harmless; tests passed). process.versions.node inside workerd is 22.23.4 (workerd's polyfill), not the host's.
