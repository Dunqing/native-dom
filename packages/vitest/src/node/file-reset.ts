// The per-file reset's contract between the environment and its setup file
// (`@native-dom/vitest/reset`). Imports nothing, so the setup file, which Vite transforms for
// every test file, stays small.

/** The global property `@native-dom/vitest/reset` finds the environment's {@link FileReset} at. */
export const fileResetKey: unique symbol = Symbol.for("@native-dom/vitest:file-reset");

/**
 * Starts and ends a test file in a window that later files reuse (`isolate: false`).
 * See `docs/design/defaults.md`, "Reused workers".
 */
export interface FileReset {
  /**
   * Resets the window for the next file and reports what the file left behind. With
   * `modulesReset`, the worker evaluates the project's modules again for the next file
   * (`nativeDom({ reuseWorkers: true })`), so state those modules put in the window goes too.
   */
  end(
    file: string | undefined,
    leftovers?: { fakeTimers?: boolean },
    options?: { modulesReset?: boolean }
  ): void;
}

/** The parts of the `vitest` module {@link registerFileReset} uses. */
export interface FileResetHooks {
  afterAll(fn: () => void, timeout?: number): void;
  expect: { getState(): { testPath?: string } };
  vi: { isFakeTimers(): boolean; useRealTimers(): unknown };
}

/**
 * Registers the file-level hooks that reset the environment's window after each test file.
 * `@native-dom/vitest/reset` calls it; a setup file has to, because Vitest evaluates setup
 * files again for every file but not the modules they import.
 */
export function registerFileReset(vitest: FileResetHooks): void {
  const fileReset = (globalThis as { [fileResetKey]?: FileReset })[fileResetKey];
  if (!fileReset) {
    return;
  }
  // A worker started with `isolate: true` resets its modules before each file: the reuse pool
  // starts its workers so. With `isolate: false` they stay.
  const modulesReset =
    (globalThis as { __vitest_worker__?: { config?: { isolate?: boolean } } }).__vitest_worker__
      ?.config?.isolate === true;
  // Listed first in setupFiles, this is the first file-level afterAll, so under Vitest's
  // default `sequence.hooks: "stack"` it runs after the file's own. Timeout 0: no hook timer,
  // which Vitest would start on the window's setTimeout and the report would count.
  vitest.afterAll(() => {
    const fakeTimers = vitest.vi.isFakeTimers();
    if (fakeTimers) {
      vitest.vi.useRealTimers();
    }
    fileReset.end(vitest.expect.getState().testPath, { fakeTimers }, { modulesReset });
  }, 0);
}
