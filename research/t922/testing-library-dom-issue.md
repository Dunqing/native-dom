# (B) @testing-library/dom bug: already filed, no new issue

**No new issue is drafted: the bug is already filed, by you.** [vitest-dev/vitest#12182](https://github.com/vitest-dev/vitest/issues/12182), "Optimizer drops export \* names from deps with a CJS main and an ESM module field", was opened 2026-12-02. On 2026-12-22 it is still open, labeled `pending triage`, with no comments. It has the same cause, workaround and reproduction shape as the native-dom workaround: `lib-a` does `export * from 'lib-b'`, and `lib-b` has a CJS `main` and an ESM `module`.

- [#12203](https://github.com/vitest-dev/vitest/pull/12203), "fix(optimizer): prefer ESM module field for bare ESM imports during dep optimization", came from another account (`blank-0007`) and says `Fixes #12182`. It was labeled `bot` and closed 17 seconds after it opened (2026-12-03), unmerged. That fits CONTRIBUTING's rule that unapproved PRs are closed automatically. Nothing else fixes it.
- Searches also found nothing else covering this: issues and PRs for `mainFields`, `"module" field optimizer`, `testing-library/dom optimizer`, `export * cjs optimizer` and `deps.optimizer.client jsdom`.

## Still reproduces without native-dom

`repro/` (next to this file) is the issue's reproduction as local files. It has no native-dom and no StackBlitz. Its README has the commands and the results:

- On Vitest 5.1.2 and 5.2.0-beta.3, `Object.keys(libA)` is `['render']`, without `screen` and `waitFor`.
- Both pass with the optimizer off, and with the issue's workaround (`environments.client.resolve.mainFields: ['module', 'main']`).

Upstream main (`0af8644`, 2026-12-22) is 15 commits past `v5.2.0-beta.3`, and none of them changes the code involved:

- `getDefaultResolveOptions()` still returns `mainFields: []` and the server conditions without `module` ([`plugins/utils.ts:163`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/vitest/src/node/plugins/utils.ts#L163)).
- `vitest:config` applies those options to the top-level `resolve` when browser mode is off ([`plugins/config.ts:42`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/vitest/src/node/plugins/config.ts#L42)). The client environment inherits them.
- `resolveOptimizerConfig()` doesn't change resolution ([`plugins/utils.ts:26`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/vitest/src/node/plugins/utils.ts#L26)).

Main itself wasn't built and run.

## Optional comment on #12182 (not recommended unless you want to nudge triage)

Vitest's [AI_POLICY.md](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/AI_POLICY.md) asks for comments in your own voice, so treat this as notes to rewrite:

> Still happens on 5.2.0-beta.3 with the same repro (`['render']` only), and the `mainFields` workaround still fixes it.

## Follow-up in native-dom (not done here; it changes main)

These still say no issue was filed:

- The `TODO(vitest): link the upstream issue once it is filed.` above `TESTING_LIBRARY_DOM` in `packages/vitest/src/browser/index.ts`.
- `docs/design/vitest-integration.md` ("What belongs upstream": "No upstream issue has been filed for them yet").

Linking #12182 inside those files is fine. Putting it in the commit message is not, because it adds a backlink upstream.
