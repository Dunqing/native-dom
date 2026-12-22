// The CodSpeed suite. One file, so the runtime is imported once: under
// CodSpeed's valgrind each bench file is another worker that imports it again.
// The benchmarks live in src/codspeed/ by area.
import { describe } from "vitest";
import { eventBenchmarks } from "./codspeed/events.js";
import { frameworkBenchmarks } from "./codspeed/frameworks.js";
import { queryBenchmarks } from "./codspeed/query.js";
import { styleBenchmarks } from "./codspeed/style.js";
import { treeBenchmarks } from "./codspeed/tree.js";

describe("tree", treeBenchmarks);
describe("query", queryBenchmarks);
describe("style", styleBenchmarks);
describe("events", eventBenchmarks);
// Last: it installs a window's globals on Node's global object.
describe("frameworks", frameworkBenchmarks);
