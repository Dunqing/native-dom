// Diagnostic preload (NODE_OPTIONS=--require) for the Vitest CLI and its forks.
// Never used in timed runs. Writes one JSON line per event to <RW_OUT>.probe/<pid>.jsonl:
// a record when a fork receives a file and when it reports the file finished, with V8
// heap, code and GC totals, process CPU and memory. Optional: a heap snapshot and a
// vmmap summary in the first fork to finish RW_SNAPSHOT_AT files.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const v8 = require("node:v8");
const { PerformanceObserver, performance, constants } = require("node:perf_hooks");
const { execFileSync } = require("node:child_process");

const out = process.env.RW_OUT;
if (out) {
  const dir = out + ".probe";
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, process.pid + ".jsonl");
  const role = typeof process.send === "function" ? "fork" : "main";
  const snapshotAt = Number(process.env.RW_SNAPSHOT_AT || 0);
  const snapshotStart = process.env.RW_SNAPSHOT_START === "1";
  const snap = (base) => {
    try {
      fs.writeFileSync(base + ".vmmap", execFileSync("vmmap", ["--summary", String(process.pid)]));
    } catch (e) {
      fs.writeFileSync(base + ".vmmap", String(e));
    }
    state("pre-snapshot", { snap: base });
    v8.writeHeapSnapshot(base + ".heapsnapshot");
    state("post-snapshot", { snap: base });
  };
  const kinds = {
    [constants.NODE_PERFORMANCE_GC_MINOR]: "minor",
    [constants.NODE_PERFORMANCE_GC_MAJOR]: "major",
    [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: "incremental",
    [constants.NODE_PERFORMANCE_GC_WEAKCB]: "weakcb"
  };
  const gc = { minor: [0, 0], major: [0, 0], incremental: [0, 0], weakcb: [0, 0] };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const slot = gc[kinds[entry.detail?.kind ?? entry.kind]];
      if (slot) {
        slot[0]++;
        slot[1] += entry.duration;
      }
    }
  }).observe({ entryTypes: ["gc"] });

  let files = 0;
  let current;
  const write = (record) => fs.appendFileSync(file, JSON.stringify(record) + "\n");
  const state = (event, extra) => {
    const heap = v8.getHeapStatistics();
    const spaces = {};
    for (const s of v8.getHeapSpaceStatistics()) {
      spaces[s.space_name] = [s.space_used_size, s.space_size, s.physical_space_size];
    }
    const code = v8.getHeapCodeStatistics();
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    write({
      event,
      role,
      pid: process.pid,
      t: Math.round(performance.now()),
      files,
      file: current,
      cpu: [cpu.user, cpu.system],
      mem: [mem.rss, mem.heapTotal, mem.heapUsed, mem.external, mem.arrayBuffers],
      heap: [
        heap.total_heap_size,
        heap.used_heap_size,
        heap.total_physical_size,
        heap.malloced_memory,
        heap.peak_malloced_memory,
        heap.number_of_native_contexts,
        heap.number_of_detached_contexts,
        heap.external_memory,
        heap.heap_size_limit
      ],
      code: [
        code.code_and_metadata_size,
        code.bytecode_and_metadata_size,
        code.external_script_source_size,
        code.cpu_profiler_metadata_size
      ],
      spaces,
      gc: JSON.parse(JSON.stringify(gc)),
      ...extra
    });
  };

  if (role === "fork") {
    const emit = process.emit;
    process.emit = function (event, message, ...rest) {
      if (event === "message" && message && message.__vitest_worker_request__) {
        if (message.type === "run" || message.type === "collect") {
          current = message.context?.files?.[0]?.filepath;
          state("file-start", { type: message.type });
          if (snapshotStart && files === 0) {
            try {
              fs.writeFileSync(out + ".start-pid", String(process.pid), { flag: "wx" });
              snap(`${out}.start-${process.pid}`);
            } catch {}
          }
        } else if (message.type === "start") {
          state("worker-start");
        }
      }
      return emit.call(this, event, message, ...rest);
    };
    const send = process.send;
    process.send = function (message, ...rest) {
      if (message?.__vitest_worker_response__ && message.type === "testfileFinished") {
        files++;
        state("file-end");
        if (snapshotAt && files === snapshotAt) snapshot();
      }
      return send.call(this, message, ...rest);
    };
  }

  function snapshot() {
    try {
      // One fork per run: the first to get here.
      fs.writeFileSync(out + ".snapshot-pid", String(process.pid), { flag: "wx" });
    } catch {
      return;
    }
    const base = `${out}.snap-${process.pid}-${files}`;
    try {
      fs.writeFileSync(base + ".vmmap", execFileSync("vmmap", ["--summary", String(process.pid)]));
    } catch (error) {
      fs.writeFileSync(base + ".vmmap", String(error));
    }
    state("pre-snapshot");
    v8.writeHeapSnapshot(base + ".heapsnapshot");
    state("post-snapshot");
  }

  process.on("exit", () => state("exit"));
}
