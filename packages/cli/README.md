# @native-dom/cli

Command-line tools for moving a test suite to native-dom.

This package is not published to npm: run it from a checkout of this
repository (`pnpm --filter @native-dom/cli build`, then
`node packages/cli/dist/bin.js` from your project's directory). The examples
below call that command `native-dom`.

## `native-dom compare`

Runs your Vitest suite twice, under its current environment (jsdom, happy-dom,
or browser mode with Chromium) and under native-dom, and lists the tests that
pass on the first and fail on the second, grouped by their likely cause, with
the fix from the [migration guide](../../docs/migration.md) for each.

```sh
npm install -D @native-dom/vitest
# browser-mode suites also need @vitest/browser-playwright and @testing-library/user-event
node <native-dom checkout>/packages/cli/dist/bin.js compare
```

Vitest options and filters go after `--`:

```sh
native-dom compare --split -- --project unit src/components
```

How it works:

1. It writes a temporary config next to yours that imports it, so your plugins,
   aliases and setup files apply to every run. On the native-dom run, projects
   on `jsdom` or `happy-dom` get the native-dom environment, and browser-mode
   projects get `nativeDomBrowser()`. Projects listed as paths or globs, and
   files that pin an environment in a `@vitest-environment` docblock, keep
   their environment; the command lists them.
2. It runs only the files with differing tests again, with measurement passes
   that tell causes apart:
   - layout (jsdom and happy-dom suites, when the binding has layout): native
     layout on. A test that passes with it needs `layout: true`.
   - box: elements that native-dom gives an empty box report a 10x10 one. A test
     that passes with it only needs a non-empty box, as visibility checks do.
   - hit (browser mode): a hit on a wrapper is retargeted to the form control
     inside it. A test that passes with it fails on where its click landed.
3. Tests that fail on both environments are left out. The rest get the first
   matching cause: a pass that makes them pass, or rules on the failure message
   and the test's source (missing APIs, snapshots, computed styles, geometry,
   focus, pointer input, timeouts, and so on).

Options:

| Option                 | Meaning                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- |
| `--root <dir>`         | project directory (default: the current directory)                                |
| `--config <file>`      | Vitest config (default: `vitest.config.*` or `vite.config.*` in the root)         |
| `--layout`             | run native-dom with layout on (`NATIVE_DOM_LAYOUT=1`), for jsdom and happy-dom    |
| `--no-passes`          | skip the measurement passes                                                       |
| `--split [file]`       | write a projects config that keeps the differing files on the current environment |
| `--json <file>`        | write the comparison as JSON                                                      |
| `--out-dir <dir>`      | reports and logs of each run (default: `node_modules/.native-dom-compare`)        |
| `--environment <path>` | native-dom environment module (default: `@native-dom/vitest` from the project)    |
| `--setup <file>`       | a setup file for the native-dom runs only (repeatable); see below                 |
| `--all`                | list every differing test, not the first 10 per cause                             |

Snapshot differences are listed by file with a count: one `vitest -u` updates
them all. `--all` lists the tests.

### Browser mode and custom commands

Browser mode lays out, so it needs a binding built with the `layout` feature;
the command refuses to compare browser mode without one.

A project's `test.browser.commands` run in the browser provider's Node process,
which native-dom doesn't have, so the command lists them and tests that call
them fail with "browser command ... needs a real browser". Write in-process
versions with `registerCommands()` from `@native-dom/vitest/browser/commands`
(see that package's README, "Browser mode") in a setup file and pass it with `--setup`; it is
added to the native-dom runs only:

```sh
native-dom compare --setup test/native-dom-commands.ts -- --project browser
```

The exit code is 0 when no test differs, 2 when some do, and 1 on errors.

### The split config

`--split` writes `vitest.native-dom.config.ts` (or the file you name): your
config with two projects, `native-dom` for every file except the differing
ones, and one on the current environment for those, each listed with the
causes its tests differ by. Run it with `vitest --config
vitest.native-dom.config.ts`; as you fix a file, remove it from the list. It
uses `environment: "native-dom"`, so install `vitest-environment-native-dom`.
With `--layout`, the native-dom project turns layout on. Configs that already
define projects get no split; the command says so.
