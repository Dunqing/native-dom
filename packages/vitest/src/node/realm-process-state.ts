// Puts back the process state a finished realm-mode file changed: environment variables, the
// working directory, the umask, process.title and process.argv. A realm-mode worker runs many
// files in one process, where Vitest's forks give each file a process started from the main
// process's state, so without this a file's `process.env.TZ` or `chdir()` reaches every later
// file of its worker. These are plain values with an exact earlier state, and putting them
// back runs none of the file's code; shared objects and process listeners are restored or
// removed in realm-shared-objects.ts and realm-host-handles.ts.
// docs/design/realm-mode.md, "Process state".
//
// Kept for isolation parity with forks, not for memory: unlike the member restores it frees
// no realm, but a file that sets TZ or deletes an env var, changes cwd/title/argv or the
// umask would otherwise change later files' behavior in the same worker. These are plain
// values with an exact earlier state, and capture + restore costs about 50 us per file with
// 58 environment variables, far less than tracking which suites depend on pristine state.

/** The parts of `process` this needs, so a test can pass a stand-in. */
export interface ProcessStateHost {
  env: Record<string, string | undefined>;
  argv: string[];
  title: string;
  cwd(): string;
  chdir(directory: string): void;
  umask(mask?: number): number;
}

// Worker threads have their own env copy, and chdir() and umask(mask) throw there.
const mainThread = (
  process.getBuiltinModule("node:worker_threads") as typeof import("node:worker_threads")
).isMainThread;
// Taken before any realm runs: a file may replace these members (realm-leftovers.ts reports it).
const { cwd, chdir } = process;
const umask = process.umask as (mask?: number) => number;
const worker: ProcessStateHost = {
  get env() {
    return process.env;
  },
  get argv() {
    return process.argv;
  },
  set argv(value) {
    process.argv = value;
  },
  get title() {
    return process.title;
  },
  set title(value) {
    process.title = value;
  },
  cwd: () => cwd.call(process),
  chdir: (directory) => chdir.call(process, directory),
  umask: (mask) => (mask === undefined ? umask.call(process) : umask.call(process, mask))
};
// Read once per worker: reading the umask sets it twice, and every teardown puts this one back.
let workerUmask: number | undefined;

/**
 * Records the state at a file's start and returns the function that puts it back, for its
 * teardown. Vitest writes its own variables for each file (the worker id before the
 * environment's setup, `VITEST_VM_POOL`, `test.env` and `SSR` after it), so a per-file record
 * keeps the first and drops the others until the next file sets them again.
 */
export function captureProcessState(host = worker, canMove = mainThread): () => void {
  const env: Record<string, string | undefined> = Object.assign(Object.create(null), host.env);
  const argv = host.argv;
  const args = argv.slice();
  const title = host.title;
  let directory: string | undefined;
  let mask: number | undefined;
  if (canMove) {
    try {
      directory = host.cwd();
    } catch {
      // A deleted working directory: nothing to go back to.
    }
    mask = host === worker ? (workerUmask ??= host.umask()) : host.umask();
  }
  return () => {
    // Each step catches its own failure (a file can freeze process.env or argv), so one
    // throwing still lets the others run.
    try {
      const current = host.env;
      for (const key of Object.keys(current)) {
        if (!(key in env)) {
          try {
            delete current[key];
          } catch {}
        }
      }
      for (const key in env) {
        // Assigning an unchanged variable would still call setenv and reset V8's time zone.
        try {
          if (current[key] !== env[key]) current[key] = env[key];
        } catch {}
      }
    } catch {}
    try {
      if (host.argv !== argv) host.argv = argv;
    } catch {}
    try {
      if (argv.length !== args.length || argv.some((value, index) => value !== args[index])) {
        argv.length = 0;
        for (const value of args) argv.push(value);
      }
    } catch {}
    try {
      if (host.title !== title) host.title = title;
    } catch {}
    if (!canMove) return;
    if (directory !== undefined) {
      let now: string | undefined;
      try {
        now = host.cwd();
      } catch {
        // The file removed the directory it moved to.
      }
      if (now !== directory) {
        try {
          host.chdir(directory);
        } catch {
          // The worker's directory is gone too: the next file fails as it would have.
        }
      }
    }
    try {
      if (mask !== undefined) host.umask(mask);
    } catch {}
  };
}
