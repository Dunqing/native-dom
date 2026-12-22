# (A) Proposal: run the browser-mode tester client without a browser

Draft for Vitest's "🚀 New feature proposal" template (`.github/ISSUE_TEMPLATE/feature_request.yml`). Not posted. Vitest's [AI_POLICY.md](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/AI_POLICY.md) asks that issues be written in your own voice, and its AGENTS.md says an agent may post nothing without your approval. Rewrite freely; the notes after the draft aren't part of it.

Checked first, with nothing found that covers this:

- Public API on main: `@vitest/browser` exports `.`, `./context`, `./client`, `./matchers`, `./locators`, `./utils` and `./internal/vendor-types`. `@vitest/browser-playwright` exports `.` and a types-only `./context`. None gives a tester outside the tester page.
- Issues and PRs: searches for jsdom/happy-dom providers, "browser mode without a browser", "custom browser provider", `__vitest_browser_runner__` and "vitest/browser in node environment" found nothing. [#5770](https://github.com/vitest-dev/vitest/issues/5770) (closed) is about `userEvent` through providers.
- Discussions: GraphQL is blocked here, so only a web search. It found [#5828](https://github.com/vitest-dev/vitest/discussions/5828) (Browser Mode in general) and nothing on this.

All references are to upstream main at `0af8644` (2026-12-22, `5.2.0-beta.3`).

---

### Clear and concise description of the problem

I maintain [native-dom](https://github.com/Dunqing/native-dom), a DOM with CSS and layout for Node. One of its modes runs browser-mode test files (`vitest/browser`'s `page`, `userEvent`, locators, `expect.element`, commands) in Vitest's Node pool, without a browser. It does that by running `@vitest/browser`'s own tester client in the worker, so locators and `expect.element` behave as they do in Chromium mode. The provider's commands run in process.

There is no supported way to do that today, so the integration depends on parts of Vitest that aren't public:

1. **Tester modules outside the exports.** It imports `@vitest/browser/dist/context.js` (`page`, `createUserEvent`, `cdp`, `locators`, `utils`), `dist/expect-element.js`, `dist/locators.js` and `@vitest/browser-playwright/dist/locators.js`. `vitest/browser` is a virtual module that only the browser plugin generates ([`pluginContext.ts`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/browser/src/node/plugins/pluginContext.ts#L60), which imports `dist/context.js` through `/@fs/`). Outside browser mode the package's `context.js` throws.
2. **`window.__vitest_browser_runner__`.** The tester page's injector sets it ([`esm-client-injector.js:29`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/browser/src/client/public/esm-client-injector.js#L29); type `BrowserRunnerState` in [`client/utils.ts:93`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/browser/src/client/utils.ts#L93)). The modules above read `config`, `provider`, `sessionId`, `iframeId`, `runner`, `cdp`, `commands.triggerCommand`, `activeTraceTaskIds` and `browserTraceAttempts` from it, and `window.__vitest_worker__` through `getWorkerState()`. native-dom fakes all of it.
3. **The runner's `_deadline`.** `withTimeout` sets it ([`runtime/runner/context.ts:54`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/vitest/src/runtime/runner/context.ts#L54)), and actions and `expect.element` read it through `getBrowserState().runner` to use the test's remaining time ([`action.ts:21`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/browser/src/client/tester/action.ts#L21), [`expect-element.ts:62`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/browser/src/client/tester/expect-element.ts#L62)). native-dom puts an accessor on `TestRunner.prototype` to find it.
4. **`getIframeScale()`**, which throws without `window.frameElement` ([`tester-utils.ts:230`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/browser/src/client/tester/tester-utils.ts#L230)). native-dom swaps the locators module for a copy that returns 1.
5. **The current test file**, read from the worker state, for the `testPath` a command's context has in Chromium mode ([`BrowserCommandContext`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/vitest/src/node/types/browser.ts#L399)).

Storybook's vitest-plugin-rsc has an experiment that runs a page in a Node worker with happy-dom or jsdom ([PR #316](https://github.com/storybookjs/vitest-plugin-rsc/pull/316), merged into a feature branch). It reimplements `page`, `Locator` and `expect.element` instead of using Vitest's.

### Suggested solution

The smallest step is one public, experimental tester entry that Vitest keeps working with its own client:

```ts
// e.g. @vitest/browser/tester
import { createTester } from '@vitest/browser/tester'

const { page, userEvent, cdp, locators, utils, commands, server } = createTester({
  // the provider whose locators and commands it uses
  provider: '@vitest/browser-playwright',
  // what a page would send to the provider; context has testPath, like BrowserCommandContext
  triggerCommand: (name, args, context) => runCommand(name, args, context),
  cdp: () => session, // optional
})
```

It would build the runner state from the worker's own config and runner and install `expect.element`. Without a tester iframe, it would treat the scale as 1. That covers points 1-5: no `dist/` paths, no fake globals, no runner patch and no locators stand-in.

What stays private: the shape of `BrowserRunnerState`, `vitest/internal/browser` and how the orchestrator talks to testers. A page-based provider is unchanged.

Not part of this request, possibly later: a provider that runs the tester in the Node pool while `browser.enabled` stays on. Today the integration turns browser mode off for the project, then puts back what browser mode would have set: its test and hook timeouts, the `browser` resolve condition, how mock factories behave, and ignoring a file's `@vitest-environment` docblock.

### Alternative

The custom provider API ([`BrowserProvider`](https://github.com/vitest-dev/vitest/blob/0af8644b526a45efff3890f2f57dd6928bc1454b/packages/vitest/src/node/types/browser.ts#L48), documented as highly experimental) gets `openPage(sessionId, url)`. Implementing it means loading the orchestrator and tester pages over HTTP, with their module graphs and WebSocket RPC, which is a browser's job, and the tests would leave Vitest's Node pool. Keeping the current approach means every Vitest patch can break it.

### Additional context

I can send a PR if you'd take this.

---

## Notes for you (not part of the post)

What each piece removes in `packages/vitest/src/browser`:

| Piece of the API                                   | Removes                                                                                                                                  |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Public tester entry (`page`, `userEvent`, ...)      | `resolveVitestDist()`, `resolveVitestDistModule()` and the plugin's `dist/` `resolveId` cases; `context.ts` imports the entry instead      |
| `expect.element` installed by it                    | the `@vitest/browser/dist/expect-element.js` import in `setup.ts`                                                                         |
| Provider locators loaded by it                      | the `@vitest/browser-playwright/dist/locators.js` import in `setup.ts`                                                                    |
| Runner state built by Vitest                        | `installRunnerState()` and most of `runner-state.ts`                                                                                     |
| Worker's runner used for the deadline               | `followRunnerDeadline()`                                                                                                                 |
| No iframe means scale 1                             | `locators.ts` (the `getIframeScale` stand-in) and its `resolveId` case                                                                   |
| `testPath` in the command context                   | `currentTestPath()`                                                                                                                      |

What stays either way:

- `internal-browser.ts`, a faster `stringify` for DOM nodes. It's a performance wrapper, and a candidate for its own upstream fix to the halving loop in `@vitest/utils`' display.
- `page.viewport` and `page.screenshot` overrides in `context.ts`.
- The unrelated private parts in `vitest-internals.ts`: the `rpc` wrapper (warm modules, the fs module cache file format), `providedOptions`, the mocker wrapper and `_docblock`. The first two are listed under "What belongs upstream" in `docs/design/vitest-integration.md`. The last two would go only with the later "provider in the Node pool" step.
- `checkVitestVersions()` until the entry is stable.

Unverified: whether `createTester` could replace `page.viewport` through a command instead of the override, and whether Vitest would want the provider named by package or by name.
