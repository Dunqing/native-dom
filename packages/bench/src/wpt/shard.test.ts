import { describe, expect, it } from "vitest";
import { assignShards, effectiveShardCount, parseShard } from "./shard.js";

const files = Array.from({ length: 10 }, (_, index) => `dom/nodes/test-${index}.html`);

describe("assignShards", () => {
  it("puts every file in exactly one shard", () => {
    const shards = assignShards(files, 3);
    const all = shards.flatMap((shard) => shard.files).sort();
    expect(all).toEqual([...files].sort());
    expect(shards.map((shard) => shard.files.length)).toEqual([4, 3, 3]);
  });

  it("is the same whatever order the files come in", () => {
    const timings = Object.fromEntries(files.map((file, index) => [file, (index % 4) * 1000]));
    expect(assignShards([...files].reverse(), 4, timings)).toEqual(assignShards(files, 4, timings));
  });

  it("balances by past time", () => {
    const timings = { "a.html": 10_000, "b.html": 4000, "c.html": 3000, "d.html": 3000 };
    const shards = assignShards(Object.keys(timings), 2, timings);
    expect(shards.map((shard) => shard.files)).toEqual([
      ["a.html"],
      ["b.html", "c.html", "d.html"]
    ]);
    expect(shards.map((shard) => shard.estimatedMs)).toEqual([10_000, 10_000]);
  });

  it("weighs files without a timing as the median", () => {
    const timings = { "a.html": 1000, "b.html": 2000, "c.html": 3000 };
    const shards = assignShards([...Object.keys(timings), "new.html"], 2, timings);
    expect(shards.map((shard) => shard.estimatedMs)).toEqual([4000, 4000]);
  });

  it("leaves shards empty when there are fewer files than shards", () => {
    const shards = assignShards(["a.html"], 3);
    expect(shards.map((shard) => shard.files.length)).toEqual([1, 0, 0]);
  });
});

describe("parseShard", () => {
  it("takes i/n", () => {
    expect(parseShard("2/8")).toEqual({ index: 2, count: 8 });
  });

  it.each(["0/4", "5/4", "1", "a/b", "1/0"])("rejects %s", (value) => {
    expect(() => parseShard(value)).toThrow(/--shard/);
  });
});

describe("effectiveShardCount", () => {
  it("caps shards at one per 50 files", () => {
    expect(effectiveShardCount(3011, 8)).toBe(8);
    expect(effectiveShardCount(120, 8)).toBe(3);
    expect(effectiveShardCount(0, 8)).toBe(1);
  });
});
