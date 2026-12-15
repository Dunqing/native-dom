// Diagnostic preload (NODE_OPTIONS=--require) for Vitest forks. Never used in timed
// runs. Counts the text each fork reads with fs.readFileSync per test file, split
// into Vitest's module files (fs module cache entries or tmp copies) and everything else, and how much of it the same
// fork had already read for an earlier file. One JSON line per finished file and
// one at exit in <RW_OUT>.reads/<pid>.jsonl.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { syncBuiltinESMExports } = require("node:module");

const out = process.env.RW_OUT;
if (out && typeof process.send === "function") {
  const dir = out + ".reads";
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, process.pid + ".jsonl");
  const blank = () => ({ reads: 0, bytes: 0, ms: 0, repeatReads: 0, repeatBytes: 0, repeatMs: 0 });
  const seen = new Map();
  let files = 0;
  let current;
  let now = { cache: blank(), other: blank() };
  const total = { cache: blank(), other: blank() };
  const unique = { cache: [0, 0], other: [0, 0] };
  const wide = /[^\u0000-ÿ]/;

  const read = fs.readFileSync;
  fs.readFileSync = function (target, options) {
    const start = process.hrtime.bigint();
    const result = read.apply(this, arguments);
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    if (typeof result !== "string" || typeof target !== "string") return result;
    // V8 keeps Latin-1 text at one byte per character and anything else at two.
    const bytes = result.length * (wide.test(result) ? 2 : 1);
    // Vitest names both its fs module cache entries and the tmp copies it makes for
    // fork pools when that cache is off after a SHA-1.
    const kind = /(^|\/)[0-9a-f]{40}$/.test(target) ? "cache" : "other";
    const repeat = seen.has(target);
    if (!repeat) {
      seen.set(target, bytes);
      unique[kind][0]++;
      unique[kind][1] += bytes;
    }
    for (const slot of [now[kind], total[kind]]) {
      slot.reads++;
      slot.bytes += bytes;
      slot.ms += ms;
      if (repeat) {
        slot.repeatReads++;
        slot.repeatBytes += bytes;
        slot.repeatMs += ms;
      }
    }
    return result;
  };
  syncBuiltinESMExports();

  const write = (record) => fs.appendFileSync(file, JSON.stringify(record) + "\n");
  const emit = process.emit;
  process.emit = function (event, message, ...rest) {
    if (
      event === "message" &&
      message?.__vitest_worker_request__ &&
      (message.type === "run" || message.type === "collect")
    ) {
      current = message.context?.files?.[0]?.filepath;
    }
    return emit.call(this, event, message, ...rest);
  };
  const send = process.send;
  process.send = function (message, ...rest) {
    if (message?.__vitest_worker_response__ && message.type === "testfileFinished") {
      files++;
      write({ event: "file", pid: process.pid, files, file: current, ...now });
      now = { cache: blank(), other: blank() };
    }
    return send.call(this, message, ...rest);
  };
  process.on("exit", () => write({ event: "exit", pid: process.pid, files, total, unique }));
}
