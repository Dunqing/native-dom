// Checks that warmed compiled-selector calls through the N-API binding make no
// Rust allocator calls and create no JavaScript output arrays or views.
//
// usage: node --expose-gc scripts/check-zero-alloc.mjs <dir with an alloc-counter .node>
// `pnpm run test:zero-alloc` builds that binding with the `alloc-counter` feature.

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import v8 from "node:v8";

// Rust allocator calls are exact; JavaScript heap bytes have a fixed overhead of
// a few hundred KB per measurement, so they use more iterations and subtract an
// empty loop.
const RUST_ITERATIONS = 100_000;
const JS_ITERATIONS = 1_000_000;
const directory = resolve(process.argv[2] ?? "");
const file = readdirSync(directory).find((name) => name.endsWith(".node"));
assert(file, `no .node binding in ${directory}`);
const binding = createRequire(import.meta.url)(join(directory, file));
assert.equal(
  typeof binding.rustAllocatorCalls,
  "function",
  "build the binding with `--features alloc-counter`"
);
assert.equal(typeof globalThis.gc, "function", "run node with --expose-gc");

const rows = Array.from(
  { length: 30 },
  (_, index) =>
    `<li class="row${index % 3 === 0 ? " active" : ""}"><span>Item ${index}</span><button>buy</button></li>`
).join("");
const html = `<!doctype html><html><body><form><label for="q">Search</label><input id="q" type="text" /><ul class="results">${rows}</ul><button type="submit">Go</button></form></body></html>`;
const document = binding.parseHtmlDocumentNative(html);
const root = document.documentNode();

const settle = () => new Promise((resolveTick) => setImmediate(resolveTick));
// `total_allocated_bytes` counts every JavaScript heap allocation, regardless of GC timing.
const allocatedBytes = () => v8.getHeapStatistics().total_allocated_bytes;
assert.equal(typeof allocatedBytes(), "number", "this Node lacks total_allocated_bytes");

function repeat(run, iterations) {
  for (let index = 0; index < iterations; index++) {
    run();
  }
}

function noop() {}

/** JavaScript heap bytes allocated by `iterations` calls of `run`. */
async function heapBytes(run, iterations) {
  globalThis.gc();
  await settle();
  const before = allocatedBytes();
  repeat(run, iterations);
  return allocatedBytes() - before;
}

/** Rust allocator calls per warmed loop, and JavaScript heap bytes per call net of an empty loop. */
async function measure(run) {
  repeat(run, 2_000);
  const callsBefore = binding.rustAllocatorCalls();
  repeat(run, RUST_ITERATIONS);
  const rustCalls = binding.rustAllocatorCalls() - callsBefore;
  const empty = await heapBytes(noop, JS_ITERATIONS);
  const measured = await heapBytes(run, JS_ITERATIONS);
  return {
    rustCalls,
    rustIterations: RUST_ITERATIONS,
    jsBytesPerCall: Math.max(0, measured - empty) / JS_ITERATIONS,
    jsIterations: JS_ITERATIONS
  };
}

const results = {};
const out = new Float64Array(64);
for (const [kind, selector, expectedLength] of [
  ["indexed", "li.active", 10],
  ["traversal", "form ul > li button", 30]
]) {
  const handle = binding.compileSelector(selector);
  const expected = document.querySelectorAll(root, selector);
  assert.equal(expected.length, expectedLength);
  const queryAll = () => {
    if (document.querySelectorAllInto(root, handle, out, 0, out.length) !== expectedLength) {
      throw new Error(`${selector}: wrong count`);
    }
  };
  const queryFirst = () => {
    if (document.querySelectorCompiled(root, handle) !== expected[0]) {
      throw new Error(`${selector}: wrong first match`);
    }
  };
  const matchAndClosest = () => {
    if (
      !document.matchesSelectorCompiled(expected[0], handle) ||
      document.closestCompiled(expected[0], handle) !== expected[0]
    ) {
      throw new Error(`${selector}: wrong matches/closest`);
    }
  };
  const all = await measure(queryAll);
  // Ordered parity with the string API, and the result stays in the caller's array.
  assert.deepEqual(Array.from(out.subarray(0, expectedLength)), expected);
  const first = await measure(queryFirst);
  const predicates = await measure(matchAndClosest);
  results[kind] = {
    selector,
    querySelectorAllInto: all,
    querySelectorCompiled: first,
    matchesAndClosest: predicates
  };

  for (const [name, row] of Object.entries(results[kind])) {
    if (typeof row === "object") {
      assert.equal(row.rustCalls, 0, `${selector} ${name}: Rust allocator calls`);
    }
  }
  // Writing into the caller's Float64Array creates no array, view, or number.
  assert(all.jsBytesPerCall < 1, `${selector}: ${all.jsBytesPerCall} JS heap bytes per call`);
}

// String arguments and results: short names and values cross the boundary through stack
// buffers, and updating an existing attribute's value reuses its buffer. The returned
// strings are JavaScript allocations, so only the Rust side is checked.
const [element] = document.querySelectorAll(root, "li.active");
const metadata = new Float64Array(2);
let toggle = false;
const stringCalls = {
  getAttribute: () => document.getAttribute(element, "class"),
  getMissingAttribute: () => document.getAttribute(element, "aria-label"),
  setExistingAttribute: () => {
    toggle = !toggle;
    document.setAttribute(element, "data-state", toggle ? "open" : "shut");
  },
  toggleClassToken: () => {
    toggle = !toggle;
    document.setAttribute(element, "class", toggle ? "row" : "row active");
  },
  nodeName: () => document.nodeName(element),
  readNodeMetadata: () => document.readNodeMetadata(element, metadata)
};
document.setAttribute(element, "data-state", "open");
results.strings = {};
for (const [name, run] of Object.entries(stringCalls)) {
  const row = await measure(run);
  assert.equal(row.rustCalls, 0, `${name}: Rust allocator calls`);
  results.strings[name] = row;
}
assert.equal(document.getAttribute(element, "class"), "row active");
assert.equal(document.nodeName(element), "LI");

// Controls: the probes see the allocating string API, and a lone heap number.
const control = await measure(() => document.querySelectorAll(root, "li.active"));
assert(control.rustCalls > 0, "the Rust allocator counter saw no calls");
assert(control.jsBytesPerCall > 100, "the heap probe saw no arrays");
results.stringQuerySelectorAll = { selector: "li.active, returns number[]", ...control };
const heapNumber = await measure(() => document.documentNode());
assert(heapNumber.jsBytesPerCall >= 12, "the heap probe missed a 16-byte heap number");
results.documentNodeHeapNumber = heapNumber;
console.log(JSON.stringify(results, null, 2));
