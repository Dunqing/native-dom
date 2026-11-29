import { describe, expect, it } from "vite-plus/test";
import { classifyByRules, compareReports, groupByCause } from "./classify.js";
import { parseReport } from "./report.js";

const evidence = (first: string, line = "", body = "", source = "", name = "") => ({
  message: first,
  first,
  line,
  body: body || line,
  name,
  source
});

describe("rules", () => {
  it("classifies common failures", () => {
    const cases: [ReturnType<typeof evidence>, string][] = [
      [evidence("ReferenceError: AudioContext is not defined"), "needs-browser"],
      [
        evidence(
          '[native-dom] browser command "waitStable" needs a real browser (not available in native-dom)'
        ),
        "custom-command"
      ],
      [evidence("ReferenceError: requestIdleCallback is not defined"), "missing-api"],
      [
        evidence(
          'Error: promise rejected "ReferenceError: OfflineAudioContext is no…" instead of resolving'
        ),
        "needs-browser"
      ],
      [
        evidence(
          "Error: expected NaN to be greater than 0",
          "await expect.poll(() => audio().duration).toBeGreaterThan(0)"
        ),
        "needs-browser"
      ],
      [
        evidence(
          "AssertionError: expected [] to not have a length of +0",
          "expect(el.getAnimations()).not.toHaveLength(0)"
        ),
        "animations"
      ],
      [evidence("TypeError: el.animate is not a function"), "animations"],
      [evidence("Error: Snapshot `x 1` mismatched"), "snapshot"],
      [
        evidence("AssertionError: expected 0 to be 100", "expect(el.offsetWidth).toBe(100)"),
        "geometry"
      ],
      [
        evidence(
          "Error: expect(element).toHaveStyle()",
          "expect(el).toHaveStyle({ color: 'red' })"
        ),
        "computed-style"
      ],
      [evidence("Error: Test timed out in 5000ms."), "timing"],
      [
        evidence(
          'AssertionError: expected "error" to have been called 1 times',
          "expect(console.error).toHaveBeenCalledTimes(1)"
        ),
        "console"
      ],
      [
        evidence(
          "AssertionError: expected 'x' to contain 'jsdom'",
          "expect(navigator.userAgent).toContain('jsdom')"
        ),
        "old-environment"
      ],
      [
        evidence(
          "AssertionError: expected 0.185 to be greater than or equal to 248",
          "expect(onUp.mock.calls[0][0]).toBeGreaterThanOrEqual(248)",
          "",
          "vi.useFakeTimers()"
        ),
        "fake-timers"
      ],
      [
        evidence("AssertionError: expected true to be false", "expect(vm.isSupported).toBe(false)"),
        "old-environment"
      ],
      [
        evidence(
          "AssertionError: expected undefined to be 'red'",
          "expect(v).toBe('red')",
          "const name = '--color'"
        ),
        "computed-style"
      ],
      [evidence("AssertionError: expected 1 to be 2"), "unclassified"]
    ];
    for (const [e, cause] of cases)
      expect([e.first, classifyByRules(e, "jsdom")]).toEqual([e.first, cause]);
  });
});

const report = (tests: [string, string, string?][], extra: object[] = []) =>
  parseReport(
    {
      testResults: [
        {
          name: "/p/a.test.ts",
          assertionResults: tests.map(([title, status, message]) => ({
            ancestorTitles: ["a"],
            title,
            status,
            failureMessages: message ? [message] : []
          }))
        },
        ...(extra as never[])
      ]
    },
    "/p"
  );

describe("compareReports", () => {
  it("counts only tests that pass on the baseline", () => {
    const baseline = report([
      ["one", "passed"],
      ["two", "passed"],
      ["three", "failed", "x"],
      ["four", "failed", "x"],
      ["box", "passed"]
    ]);
    const native = report([
      ["one", "passed"],
      ["two", "failed", "Error: Test timed out in 5000ms."],
      ["three", "failed", "x"],
      ["four", "passed"],
      ["box", "failed", "AssertionError: expected 0 to be greater than 0"]
    ]);
    const box = report([["box", "passed"]]);
    const result = compareReports("/p", "jsdom", baseline, native, { box });
    expect(result.compared).toBe(5);
    expect(result.failingOnBoth).toBe(1);
    expect(result.fixedOnNative).toBe(1);
    expect(result.differences.map((d) => [d.name, d.cause, d.evidence])).toEqual([
      ["a > two", "timing", "rules"],
      ["a > box", "needs-box", "box pass"]
    ]);
    expect(groupByCause(result.differences).map(([c, l]) => [c.id, l.length])).toEqual([
      ["timing", 1],
      ["needs-box", 1]
    ]);
  });

  it("pairs tests whose titles change between runs", () => {
    const baseline = report([
      ["at 2026-11-29T16:08:28.942Z", "passed"],
      ["two", "passed"]
    ]);
    const native = report([
      ["at 2026-11-29T16:10:02.117Z", "passed"],
      ["two", "passed"]
    ]);
    const result = compareReports("/p", "jsdom", baseline, native);
    expect(result.differences).toEqual([]);
    expect(result.compared).toBe(2);
  });

  it("reports tests a failing file hook skipped", () => {
    const baseline = report([["one", "passed"]]);
    const native = parseReport(
      {
        testResults: [
          {
            name: "/p/a.test.ts",
            status: "failed",
            message:
              '[native-dom] browser command "setFocusEmulationEnabled" needs a real browser (not available in native-dom)',
            assertionResults: [{ ancestorTitles: ["a"], title: "one", status: "pending" }]
          }
        ]
      },
      "/p"
    );
    const result = compareReports("/p", "browser", baseline, native);
    expect(result.differences).toMatchObject([
      { name: "a > one", cause: "custom-command", evidence: "did not run" }
    ]);
  });

  it("reports tests of files that don't load", () => {
    const baseline = report([["one", "passed"]]);
    const native = parseReport(
      {
        testResults: [
          {
            name: "/p/a.test.ts",
            status: "failed",
            message: "ReferenceError: x is not defined",
            assertionResults: []
          }
        ]
      },
      "/p"
    );
    const result = compareReports("/p", "jsdom", baseline, native);
    expect(result.differences).toMatchObject([
      {
        file: "a.test.ts",
        cause: "missing-api",
        evidence: "did not run",
        message: "ReferenceError: x is not defined"
      }
    ]);
  });
});
