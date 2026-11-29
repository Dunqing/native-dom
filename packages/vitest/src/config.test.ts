import { describe, expect, test } from "vitest";
import { missingYoungGenerationFlags, nativeDom, youngGenerationFlags } from "./config.js";

type Test = { execArgv?: string[]; pool?: string; projects?: unknown[] };

function apply(test: Test, options?: Parameters<typeof nativeDom>[0]): Test {
  const config = { test };
  (nativeDom(options).config as (config: object) => void)(config);
  return config.test;
}

describe("nativeDom plugin", () => {
  test("adds the young-generation flags to process pools", () => {
    expect(apply({}).execArgv).toEqual(youngGenerationFlags);
    expect(apply({ pool: "vmForks" }).execArgv).toEqual(youngGenerationFlags);
  });

  test("keeps the user's own values", () => {
    expect(apply({ execArgv: ["--max-semi-space-size=16"] }).execArgv).toEqual([
      "--max-semi-space-size=16",
      "--min-semi-space-size=32"
    ]);
    expect(
      apply({ execArgv: ["--min_semi_space_size=8", "--max-semi-space-size=16"] }).execArgv
    ).toEqual(["--min_semi_space_size=8", "--max-semi-space-size=16"]);
  });

  test("leaves execArgv alone for thread pools, which refuse V8 flags there", () => {
    expect(apply({ pool: "threads" }).execArgv).toBeUndefined();
    expect(apply({ pool: "vmThreads" }).execArgv).toBeUndefined();
  });

  test("adds the flags to inline projects, counting what they inherit", () => {
    const projects = apply({
      execArgv: ["--max-semi-space-size=16"],
      projects: [
        { test: { name: "inherits" } },
        { extends: false, test: { name: "own" } },
        { extends: true, test: { pool: "threads" } },
        "packages/*"
      ]
    }).projects as { test: Test }[];
    expect(projects[0]!.test.execArgv).toEqual(["--min-semi-space-size=32"]);
    expect(projects[1]!.test.execArgv).toEqual(youngGenerationFlags);
    expect(projects[2]!.test.execArgv).toBeUndefined();
  });

  test("can be turned off", () => {
    expect(apply({}, { youngGeneration: false }).execArgv).toBeUndefined();
  });

  test("missingYoungGenerationFlags ignores unrelated flags", () => {
    expect(missingYoungGenerationFlags(["--expose-gc", "--max-old-space-size=4096"])).toEqual(
      youngGenerationFlags
    );
  });
});
