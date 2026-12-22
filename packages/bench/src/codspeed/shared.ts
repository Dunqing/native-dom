import { test, type BenchCompareOptions } from "vitest";
import { Window as NativeWindow } from "@native-dom/runtime";

export { NativeWindow };

// Local runs (no CodSpeed) go through Vitest's own tinybench provider. Under
// CodSpeed simulation the plugin ignores these options: it calls the function
// 7 times to warm it up and measures one call.
const localBenchOptions = {
  iterations: 5,
  time: 100,
  warmupIterations: 2,
  warmupTime: 20
} satisfies BenchCompareOptions;

let sink = 0;

/** Keeps a result alive so a local run's optimizing compiler can't drop the work. */
export function consume(value: number): void {
  sink += value;
}

interface BenchHooks<State> {
  setup: () => State;
  teardown?: (state: State) => void;
}

/**
 * A benchmark whose state is built before each measured call and torn down
 * after it. Both run in the `beforeEach` and `afterEach` hooks, which neither
 * CodSpeed nor tinybench measures, so each call starts from the same state.
 * Use it for benchmarks that change the document.
 */
export function benchEach<State>(
  name: string,
  hooks: BenchHooks<State>,
  run: (state: State) => void
): void {
  defineBench(name, hooks, run, "each");
}

/**
 * A benchmark whose state is built once and shared by every call, for
 * benchmarks that leave the document as they found it. A result the runtime
 * caches until the document changes is computed by the first warm-up call only,
 * so a benchmark of the computation changes the document between reads.
 */
export function benchShared<State>(
  name: string,
  hooks: BenchHooks<State>,
  run: (state: State) => void
): void {
  defineBench(name, hooks, run, "all");
}

function defineBench<State>(
  name: string,
  { setup, teardown }: BenchHooks<State>,
  run: (state: State) => void,
  scope: "each" | "all"
): void {
  test(name, async ({ bench }) => {
    let state: State | undefined;
    const before = () => {
      state = setup();
    };
    const after = () => {
      if (state !== undefined) {
        teardown?.(state);
      }
      state = undefined;
    };
    await bench(
      name,
      scope === "each"
        ? { beforeEach: before, afterEach: after }
        : { beforeAll: before, afterAll: after },
      // A plain (non-async) function, so CodSpeed measures it synchronously.
      () => run(state as State)
    ).run(localBenchOptions);
  });
}

/** Closes the state's window, which frees its native style and layout engines. */
export function closeWindow(state: { window?: NativeWindow }): void {
  state.window?.close();
}

/** `count` list rows with a class, a data attribute and a button. */
export function rowsHtml(count: number, prefix = "b"): string {
  let html = "";
  for (let index = 0; index < count; index++) {
    html += `<li class="item" data-index="${index}"><button type="button" id="${prefix}${index}">Row ${index}</button></li>`;
  }
  return html;
}

/** A page with a 250-row list, the fixture most benchmarks share. */
export const pageHtml = `<main id="app"><ul id="list">${rowsHtml(250)}</ul></main>`;

export function byId(window: NativeWindow, id: string): HTMLElement {
  const element = window.document.getElementById(id);
  if (!element) {
    throw new Error(`missing benchmark node #${id}`);
  }
  return element as unknown as HTMLElement;
}
