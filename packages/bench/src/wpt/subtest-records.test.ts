import { describe, expect, test } from "vitest";
import {
  createNames,
  createRecord,
  diffRecord,
  harnessSubtest,
  isDrop,
  runNames,
  unnamedSubtest
} from "./subtest-records.js";

describe("diffRecord", () => {
  test("a different failing subtest at the same pass count is a drop", () => {
    // radio.html stayed at 9 of 12 while a passing subtest started failing.
    const recorded = createNames(["a", "b", "c"], ["x", "y"]);
    const diff = diffRecord(recorded, createNames(["a", "b", "x"], ["c", "y"]));
    expect(diff).toEqual({ lost: ["c"], missing: [], gained: ["x"], added: [] });
    expect(isDrop(diff)).toBe(true);
  });

  test("a recorded subtest that no longer runs is missing, passing or not", () => {
    // user-invalid.html went from 1 of 8 to 1 of 3 when it timed out.
    const recorded = createNames(["a"], ["x", "y", "z"]);
    const diff = diffRecord(recorded, createNames(["a"], ["x"]));
    expect(diff.missing).toEqual(["y", "z"]);
    expect(diff.lost).toEqual([]);
    expect(isDrop(diff)).toBe(true);
    // A file that passes nothing still drops when its subtests stop running.
    expect(isDrop(diffRecord(createNames([], ["x", "y"]), createNames([], ["(harness)"])))).toBe(
      true
    );
  });

  test("a missing passing subtest counts once", () => {
    const diff = diffRecord(createNames(["a", "b"], []), createNames(["a"], []));
    expect(diff).toEqual({ lost: [], missing: ["b"], gained: [], added: [] });
  });

  test("repeated names are compared by count", () => {
    const diff = diffRecord(createNames(["a", "a"], []), createNames(["a"], ["a"]));
    expect(diff.lost).toEqual(["a"]);
  });

  test("gains and new subtests are not drops", () => {
    const diff = diffRecord(createNames(["a"], ["x"]), createNames(["a", "x", "new"], []));
    expect(diff).toEqual({ lost: [], missing: [], gained: ["x"], added: ["new"] });
    expect(isDrop(diff)).toBe(false);
    expect(isDrop(diffRecord(createNames(["a"], ["x"]), createNames(["a"], ["x"])))).toBe(false);
  });

  test("a file that passed every subtest is recorded as its count", () => {
    expect(createRecord(createNames(["b", "a"], []))).toBe(2);
    expect(createRecord(createNames(["a"], ["x"]))).toEqual({ pass: ["a"], fail: ["x"] });
    expect(isDrop(diffRecord(3, createNames(["a", "b", "c"], [])))).toBe(false);
    const diff = diffRecord(3, createNames(["a"], ["b"]));
    expect(diff.lost).toEqual(["b"]);
    expect(diff.missing).toEqual([unnamedSubtest]);
    expect(isDrop(diff)).toBe(true);
    expect(diffRecord(1, createNames(["a", "b"], [])).added).toEqual([unnamedSubtest]);
  });

  test("a subtest a timeout now names is added to a count record, not lost", () => {
    // focus-visible-018.html passed its one reported subtest; once the harness
    // timed out first, the unfinished one reports as TIMEOUT too.
    const diff = diffRecord(1, createNames(["a"], ["timed out"]));
    expect(diff).toEqual({ lost: [], missing: [], gained: [], added: ["timed out"] });
    expect(isDrop(diff)).toBe(false);
    expect(diffRecord(1, createNames([], ["b", "c"]))).toEqual({
      lost: ["b"],
      missing: [],
      gained: [],
      added: ["c"]
    });
  });

  test("a harness failure before any subtest reported is recorded as one", () => {
    // EventListener-incumbent-global-1.sub.html timed out before its one subtest
    // reported; a count of 0 would read as a lost "(harness)" on the next run.
    const current = runNames([], [], "TIMEOUT");
    expect(current).toEqual({ pass: [], fail: [harnessSubtest] });
    const record = createRecord(current);
    expect(isDrop(diffRecord(record, runNames([], [], "TIMEOUT")))).toBe(false);
    expect(isDrop(diffRecord(createRecord(runNames([], [], "OK")), current))).toBe(true);
    expect(runNames(["a"], [], "TIMEOUT")).toEqual({ pass: ["a"], fail: [] });
  });

  test("a recorded harness failure whose subtests run now is not a drop", () => {
    const record = createNames([], [harnessSubtest]);
    const diff = diffRecord(record, createNames([], ["x"]));
    expect(diff).toEqual({ lost: [], missing: [], gained: [], added: ["x"] });
    expect(isDrop(diff)).toBe(false);
  });
});
