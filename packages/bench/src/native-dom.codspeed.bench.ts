// The CodSpeed suite. One file, so the runtime is imported once: under
// CodSpeed's valgrind each bench file is another worker that imports it again.
// The benchmarks live in src/codspeed/ by area.
import { describe } from "vitest";
import { elementBenchmarks } from "./codspeed/elements.js";
import { eventBenchmarks } from "./codspeed/events.js";
import { frameworkBenchmarks } from "./codspeed/frameworks.js";
import { queryBenchmarks } from "./codspeed/query.js";
import { cssInJsBenchmarks, styleBenchmarks } from "./codspeed/style.js";
import { treeBenchmarks, xmlBenchmarks } from "./codspeed/tree.js";

describe("tree", treeBenchmarks);
describe("query", queryBenchmarks);
describe("style", styleBenchmarks);
describe("events", eventBenchmarks);
// It installs a window's globals on Node's global object while it runs.
describe("frameworks", frameworkBenchmarks);
// A count depends on what ran before it in this worker (the JIT's state, the heap), so new
// benchmarks go last: added earlier, they moved later benchmarks' counts by up to 18% (t885).
describe("xml", xmlBenchmarks);
describe("css-in-js", cssInJsBenchmarks);
describe("elements", elementBenchmarks);
