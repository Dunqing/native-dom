// Groups the tests that pass under a project's current environment and fail on
// native-dom by the cause they most likely have, from the measurement passes
// first and then from rules on the failure message and the test's source.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Kind } from "./wrap.js";
import type { Report, TestResult } from "./report.js";

/** The migration guide the causes link to. */
export const GUIDE_URL = "https://github.com/Dunqing/native-dom/blob/main/docs/migration.md";

export type CauseId =
  | "needs-layout"
  | "needs-box"
  | "hit-testing"
  | "load-error"
  | "needs-browser"
  | "custom-command"
  | "missing-api"
  | "old-environment"
  | "snapshot"
  | "computed-style"
  | "geometry"
  | "pointer"
  | "focus"
  | "animations"
  | "clipboard"
  | "viewport"
  | "console"
  | "fake-timers"
  | "timing"
  | "unclassified";

export interface Cause {
  id: CauseId;
  title: string;
  /** Anchor in docs/migration.md. */
  anchor: string;
  fix: string;
  /**
   * "config": a native-dom option fixes it; "test": the test needs a change;
   * "stay": keep the file on its current environment.
   */
  remedy: "config" | "test" | "stay";
}

export const CAUSES: Record<CauseId, Cause> = {
  "needs-layout": {
    id: "needs-layout",
    title: "Passes with layout on",
    anchor: "fix-layout-is-off-by-default",
    fix: "Set environmentOptions.nativeDom.layout to true (or rerun compare with --layout to check the whole suite with it).",
    remedy: "config"
  },
  "needs-box": {
    id: "needs-box",
    title: "Needs a non-empty box (visibility checks, measured elements)",
    anchor: "fix-layout-is-off-by-default",
    fix: "Turn on layout, or mock the size the test reads; any non-empty box makes these pass.",
    remedy: "config"
  },
  "hit-testing": {
    id: "hit-testing",
    title: "The click lands on another element than in Chromium",
    anchor: "from-vitest-browser-mode",
    fix: "Act on the inner control the test means (the input, not its wrapper), or check what covers it: actions go to the element hit at its center.",
    remedy: "test"
  },
  "load-error": {
    id: "load-error",
    title: "The test file fails to load",
    anchor: "fix-native-dom-gaps-to-report",
    fix: "Read the file's error: usually a missing API at import time. Keep the file on its current environment until it loads.",
    remedy: "stay"
  },
  "custom-command": {
    id: "custom-command",
    title: "Calls a custom browser command native-dom has no version of",
    anchor: "from-vitest-browser-mode",
    fix: "test.browser.commands run in the browser provider's Node process: register in-process versions with registerCommands() from @native-dom/vitest-browser/commands in a setup file, and pass it to compare with --setup.",
    remedy: "config"
  },
  "needs-browser": {
    id: "needs-browser",
    title: "Needs a real browser (media, canvas, CDP, real input devices)",
    anchor: "fix-needs-a-real-browser",
    fix: "Keep the file on its current environment.",
    remedy: "stay"
  },
  "missing-api": {
    id: "missing-api",
    title: "Uses an API native-dom does not implement",
    anchor: "fix-native-dom-gaps-to-report",
    fix: "Stub the API in a setup file if the test only needs it to exist, or keep the file on its current environment; please report the API.",
    remedy: "stay"
  },
  "old-environment": {
    id: "old-environment",
    title: "Depends on the old environment's own behavior",
    anchor: "fix-libraries-that-take-native-dom-for-a-browser",
    fix: "The test checks jsdom or happy-dom specifics (user agent, their warnings, their quirks): assert the browser behavior instead.",
    remedy: "test"
  },
  snapshot: {
    id: "snapshot",
    title: "Snapshot differs (Chromium serialization)",
    anchor: "fix-chromium-css-serialization-in-snapshots",
    fix: "native-dom serializes markup and CSS as Chromium does; review a few diffs, then update the snapshots (vitest -u).",
    remedy: "test"
  },
  "computed-style": {
    id: "computed-style",
    title: "Computed style follows the full cascade",
    anchor: "fix-resolved-computed-style",
    fix: "native-dom applies the user-agent stylesheet and computes values as Chromium does; update the expected values.",
    remedy: "test"
  },
  geometry: {
    id: "geometry",
    title: "Reads geometry (sizes, positions, scrolling, observers)",
    anchor: "fix-tests-calibrated-to-zero-geometry",
    fix: "With layout off geometry is zero, as in jsdom; with layout on it follows Chromium. Turn on layout or mock the values the test reads.",
    remedy: "test"
  },
  pointer: {
    id: "pointer",
    title: "Pointer input and coordinates (drag, hover, outside clicks)",
    anchor: "from-vitest-browser-mode",
    fix: "Pointer events follow Chromium's order and coordinates; check the events and positions the test relies on.",
    remedy: "test"
  },
  focus: {
    id: "focus",
    title: "Focus and keyboard navigation",
    anchor: "from-jsdom",
    fix: "Focus follows Chromium (focusability, tab order, focus-visible); check which element the test expects to be focused.",
    remedy: "test"
  },
  animations: {
    id: "animations",
    title: "CSS animations and transitions",
    anchor: "fix-elementanimate-exists",
    fix: "Web Animations and transition events are not run; stub element.animate/getAnimations or wait without them.",
    remedy: "test"
  },
  clipboard: {
    id: "clipboard",
    title: "Clipboard",
    anchor: "from-vitest-browser-mode",
    fix: "Use userEvent's clipboard actions, or stub navigator.clipboard.",
    remedy: "test"
  },
  viewport: {
    id: "viewport",
    title: "Viewport and media queries",
    anchor: "fix-the-viewport-has-a-width",
    fix: "matchMedia evaluates queries against the viewport; set the viewport size the test expects.",
    remedy: "test"
  },
  console: {
    id: "console",
    title: "Console output differs",
    anchor: "from-jsdom",
    fix: "The test asserts on console calls; native-dom does not print jsdom's 'Not implemented' errors. Update the expected calls.",
    remedy: "test"
  },
  "fake-timers": {
    id: "fake-timers",
    title: "Measures time under fake timers (event timestamps use the real clock)",
    anchor: "fix-event-timestamp-under-fake-timers",
    fix: "native-dom stamps events with the real clock, as Chromium does, so Vitest's fake timers don't move event.timeStamp; measure with the faked Date.now() or performance.now() instead.",
    remedy: "test"
  },
  timing: {
    id: "timing",
    title: "Times out (waitFor, timers, events that never come)",
    anchor: "from-jsdom",
    fix: "Something the test waits for never happens; usually an event or callback the old environment fired. Find what it waits on.",
    remedy: "test"
  },
  unclassified: {
    id: "unclassified",
    title: "Unclassified",
    anchor: "",
    fix: "Read the failure; please report it if it looks like a native-dom bug.",
    remedy: "test"
  }
};

export function guideLink(cause: Cause): string {
  return cause.anchor ? `${GUIDE_URL}#${cause.anchor}` : GUIDE_URL;
}

interface Evidence {
  message: string;
  /** The first line of the message. */
  first: string;
  /** The failing source line, when the stack points into the test file. */
  line: string;
  /** The test's source up to the failing line, or the title. */
  body: string;
  /** The test's name. */
  name: string;
  /** The whole test file, or "". */
  source: string;
}

type Rule = [CauseId, (e: Evidence, kind: Kind) => boolean];

const BROWSER_ONLY_API =
  /\b(AudioContext|OfflineAudioContext|MediaRecorder|MediaStream|Path2D|WebGL\w*|OffscreenCanvas|getContext|HTMLMediaElement\.prototype\.(play|pause|load)|webkitSpeech\w*)\b/;

// Ordered: the first match wins. The patterns are general (Testing Library,
// Vitest, browser mode, Vue/React/Svelte suites), not tied to one project.
export const RULES: Rule[] = [
  ["custom-command", (e) => /browser command "[^"]+" needs a real browser/.test(e.message)],
  [
    "needs-browser",
    (e) =>
      /NeedsBrowserError|needs a (real )?browser|is not supported by the|CDP session|cdp\(\)/.test(
        e.message
      ) ||
      (/ReferenceError|is not (defined|a function|a constructor)|Not implemented/.test(e.first) &&
        BROWSER_ONLY_API.test(e.first)) ||
      // Media that never loads: no decoder, so no duration, no loaded events.
      (/\b(audio|video)\b/i.test(e.line) &&
        /expect\.poll|waitFor|\.duration|\bNaN\b/.test(e.line + e.first))
  ],
  [
    "old-environment",
    (e) =>
      /\b(jsdom|happy-?dom|JSDOM|HappyDOM|GlobalRegistrator)\b/.test(e.body) ||
      /\btest environment\b/i.test(e.name) ||
      /navigator\.userAgent/.test(e.line) ||
      // Feature detection that expects the old environment to lack a feature.
      /\b(is)?[sS]upported\b.*\.toBe\(false\)/.test(e.line)
  ],
  [
    "snapshot",
    (e) =>
      /[Ss]napshot .*mismatched|toMatch(Inline)?Snapshot|toMatchFileSnapshot/.test(e.first + e.line)
  ],
  [
    "clipboard",
    (e) =>
      /navigator\.clipboard|userEvent\.(paste|copy|cut)\(|\bpaste\(|ClipboardEvent/.test(e.body)
  ],
  [
    "animations",
    (e) =>
      /\b(animate|getAnimations) is not a function|AnimationEvent|TransitionEvent/.test(e.first) ||
      /\.getAnimations\(\)/.test(e.line)
  ],
  [
    "missing-api",
    (e) =>
      /(ReferenceError: \w+ is not defined|TypeError: .*\b(is not a function|is not a constructor)|Not implemented)/.test(
        e.first
      ) && !/expected|toHaveBeenCalled/.test(e.first)
  ],
  [
    "console",
    (e) =>
      /console\.(error|warn|log)|consoleSpy|spyOn\(console/.test(e.body) &&
      /toHaveBeenCalled|toBeCalled|toHaveBeenNthCalledWith|mock\.calls/.test(e.first + e.line)
  ],
  [
    "fake-timers",
    (e) =>
      /useFakeTimers/.test(e.source) &&
      (/timeStamp/.test(e.line) || /expected -?[\d.e+-]+ to be (greater|less) than/.test(e.first))
  ],
  [
    "pointer",
    (e, kind) =>
      /commands\.drag|dragAndDrop|dropTo\(|\btouch\(|\bclientX\b|\bpageX\b|position: \{|pointer(Move|Down|Up)\(|fireEvent\.(mouse|pointer)(Move|Enter|Leave|Over|Out)/.test(
        e.body
      ) ||
      (kind === "browser" &&
        /didn't resolve in time|Timed out in waitFor|to throw an error/.test(e.first) &&
        /outside|clicking another|pointerleave|unhover|hover\(/.test(e.body))
  ],
  [
    "geometry",
    (e) =>
      /getBoundingClientRect|getClientRects|offset(Width|Height|Top|Left)|client(Width|Height|Top|Left)|scroll(Top|Left|Height|Width)|IntersectionObserver|ResizeObserver|elementFromPoint/.test(
        e.line
      ) ||
      (/toBeVisible\(\)|toBeInViewport/.test(e.first) && !/\.not\./.test(e.first)) ||
      /getTotalLength|getPointAtLength|getBBox|\bzoom\b/.test(e.line + "\n" + e.name) ||
      /\bscroll(To|By|IntoView)?\(|\bwheel\(/.test(e.body)
  ],
  [
    "viewport",
    (e) =>
      /page\.viewport\(|matchMedia|innerWidth|innerHeight|visualViewport|resizeTo\(/.test(e.body)
  ],
  [
    "focus",
    (e) =>
      /toHaveFocus|activeElement|focus-visible|:focus|\.focus\(\)|\.blur\(\)/.test(
        e.first + e.line
      ) ||
      (/userEvent\.tab\(|user\.tab\(|\{Tab\}|\{Shift>\}\{Tab\}/.test(e.body) &&
        /focus/i.test(e.first))
  ],
  [
    "computed-style",
    (e) =>
      /toHaveStyle|getComputedStyle|computedStyle/.test(e.first + e.line) ||
      /getPropertyValue|['"`]--[\w-]+['"`]/.test(e.body)
  ],
  [
    "timing",
    (e) =>
      /Test timed out|Timed out in waitFor|Timed out retrying|didn't resolve in time/.test(e.first)
  ]
];

const sourceCache = new Map<string, string[] | null>();

function sourceLines(path: string): string[] | null {
  if (!sourceCache.has(path)) {
    sourceCache.set(path, existsSync(path) ? readFileSync(path, "utf8").split("\n") : null);
  }
  return sourceCache.get(path)!;
}

const TEST_START = /^\s*(it|test)(\.\w+)*(\.each\(.*\))?\(|^\s*(it|test)\.each/;

export function evidenceFor(root: string, test: TestResult): Evidence {
  const message = test.message;
  const first = message.split("\n")[0] ?? "";
  const path = join(root, test.file);
  const lines = sourceLines(path);
  const title = test.name.split(" > ").pop() ?? test.name;
  const name = test.name;
  if (!lines) return { message, first, line: "", body: name, name, source: "" };
  const source = lines.join("\n");
  const escaped = test.file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = message.match(new RegExp(escaped + ":(\\d+)"));
  if (match) {
    const n = Number(match[1]) - 1;
    let start = n;
    while (start > 0 && !TEST_START.test(lines[start]!)) start--;
    return {
      message,
      first,
      line: lines[n] ?? "",
      body: name + "\n" + lines.slice(start, n + 1).join("\n"),
      name,
      source
    };
  }
  // The failure points into a helper: find the test by its title instead.
  const needle = title.replace(/\$\w+|%\w/g, "").slice(0, 40);
  const start = needle.length > 8 ? lines.findIndex((l) => l.includes(needle)) : -1;
  if (start < 0) return { message, first, line: "", body: name, name, source };
  let end = start + 1;
  while (end < lines.length && end < start + 60 && !TEST_START.test(lines[end]!)) end++;
  return {
    message,
    first,
    line: "",
    body: name + "\n" + lines.slice(start, end).join("\n"),
    name,
    source
  };
}

export function classifyByRules(e: Evidence, kind: Kind): CauseId {
  return RULES.find(([, matches]) => matches(e, kind))?.[0] ?? "unclassified";
}

export interface Difference {
  file: string;
  name: string;
  cause: CauseId;
  /** How the cause was found: a pass name, or "rules". */
  evidence: string;
  message: string;
  line: string;
}

export interface Passes {
  layout?: Report;
  box?: Report;
  hit?: Report;
}

export interface Comparison {
  /** Tests that pass on the baseline and fail or don't run on native-dom. */
  differences: Difference[];
  /** Tests that ran on both. */
  compared: number;
  /** Native-dom failures that also fail on the baseline (not differences). */
  failingOnBoth: number;
  /** Tests that fail on the baseline and pass on native-dom. */
  fixedOnNative: number;
}

export function compareReports(
  root: string,
  kind: Kind,
  baseline: Report,
  native: Report,
  passes: Passes = {}
): Comparison {
  const differences: Difference[] = [];
  let compared = 0;
  let failingOnBoth = 0;
  let fixedOnNative = 0;
  const passed = (r: Report | undefined, key: string) => r?.tests.get(key)?.status === "passed";
  const renamed = pairRenamed(baseline, native);
  for (const [key, base] of baseline.tests) {
    const nd = native.tests.get(key) ?? native.tests.get(renamed.get(key) ?? "");
    const fileError = native.files.get(base.file)?.error;
    // A file whose hooks or imports throw reports its tests as skipped.
    if (
      !nd ||
      (base.status === "passed" && nd.status !== "passed" && nd.status !== "failed" && fileError)
    ) {
      if (base.status !== "passed") continue;
      const message = (fileError ?? "did not run on native-dom").split("\n")[0]!;
      const e = { message, first: message, line: "", body: base.name, name: base.name, source: "" };
      const cause = fileError ? classifyByRules(e, kind) : "unclassified";
      differences.push({
        file: base.file,
        name: base.name,
        cause: cause === "unclassified" || cause === "timing" ? "load-error" : cause,
        evidence: "did not run",
        message: message.slice(0, 300),
        line: ""
      });
      continue;
    }
    compared++;
    if (nd.status !== "failed") {
      if (base.status === "failed" && nd.status === "passed") fixedOnNative++;
      continue;
    }
    if (base.status !== "passed") {
      if (base.status === "failed") failingOnBoth++;
      continue;
    }
    const e = evidenceFor(root, nd);
    let cause: CauseId;
    let evidence: string;
    if (passed(passes.layout, key)) [cause, evidence] = ["needs-layout", "layout pass"];
    else if (passed(passes.box, key)) [cause, evidence] = ["needs-box", "box pass"];
    else if (passed(passes.hit, key)) [cause, evidence] = ["hit-testing", "hit pass"];
    else [cause, evidence] = [classifyByRules(e, kind), "rules"];
    differences.push({
      file: nd.file,
      name: nd.name,
      cause,
      evidence,
      message: e.first.slice(0, 300),
      line: e.line.trim().slice(0, 200)
    });
  }
  return { differences, compared, failingOnBoth, fixedOnNative };
}

/**
 * Pairs tests whose names differ between the runs, file by file and in order:
 * titles built from run-time values (`it.each` over `new Date()`, random ids)
 * change on every run, yet name the same test.
 */
function pairRenamed(baseline: Report, native: Report): Map<string, string> {
  const unmatched = (from: Report, other: Report) => {
    const byFile = new Map<string, string[]>();
    for (const [key, t] of from.tests) {
      if (other.tests.has(key)) continue;
      if (!byFile.has(t.file)) byFile.set(t.file, []);
      byFile.get(t.file)!.push(key);
    }
    return byFile;
  };
  const nativeOnly = unmatched(native, baseline);
  const pairs = new Map<string, string>();
  for (const [file, keys] of unmatched(baseline, native)) {
    const candidates = nativeOnly.get(file) ?? [];
    keys.forEach((key, i) => {
      if (candidates[i]) pairs.set(key, candidates[i]!);
    });
  }
  return pairs;
}

/** Differences grouped by cause, the largest group first. */
export function groupByCause(differences: Difference[]): [Cause, Difference[]][] {
  const groups = new Map<CauseId, Difference[]>();
  for (const d of differences) {
    if (!groups.has(d.cause)) groups.set(d.cause, []);
    groups.get(d.cause)!.push(d);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([id, list]) => [CAUSES[id], list]);
}
