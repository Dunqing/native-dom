// The subtests each native-dom WPT file ran at the last recorded run, split by
// whether they passed (tests/compat/wpt/pass-counts.json). A run is compared
// with them by name, not count, so a file whose passing subtests change while
// its count stays the same still shows the subtest that stopped passing.

export interface SubtestNames {
  /** Names of the subtests that passed, sorted; a repeated name repeats. */
  pass: string[];
  /** Names of the subtests that ran and did not pass, sorted. */
  fail: string[];
}

/**
 * A file that passed every subtest is recorded as its subtest count: the
 * generated dom/ranges and selection files run thousands each, and their names
 * would make up most of the record. A shortfall in the pass count is lost
 * passes, one per failure, and then missing subtests, named `unnamedSubtest`;
 * failures past it are added subtests.
 */
export type SubtestRecord = SubtestNames | number;

export type SubtestRecords = Record<string, SubtestRecord>;

export const unnamedSubtest = "(a recorded subtest)";

/** The pseudo-subtest a file with no subtests reports for its harness status. */
export const harnessSubtest = "(harness)";

export interface RecordDiff {
  /** Recorded passing subtests that ran and did not pass. */
  lost: string[];
  /** Recorded subtests, passing or not, that did not run (a timeout or crash). */
  missing: string[];
  /** Subtests that pass now and did not in the record. */
  gained: string[];
  /** Subtests that ran and are not in the record at all. */
  added: string[];
}

export function createNames(pass: string[], fail: string[]): SubtestNames {
  return { pass: [...pass].sort(), fail: [...fail].sort() };
}

/**
 * The subtests a run reached, leaving out recorded ones it did not. A harness
 * error or timeout before any subtest reported reads as the failing
 * `harnessSubtest`, whether or not other subtest names were known: otherwise
 * such a file would be recorded as a count of 0, which its next run loses.
 */
export function runNames(pass: string[], fail: string[], harness: string): SubtestNames {
  return pass.length === 0 && fail.length === 0 && harness !== "OK"
    ? createNames([], [harnessSubtest])
    : createNames(pass, fail);
}

export function createRecord(current: SubtestNames): SubtestRecord {
  return current.fail.length === 0 ? current.pass.length : current;
}

export function recordedPassCount(record: SubtestRecord): number {
  return typeof record === "number" ? record : record.pass.length;
}

/** How many subtests the record lists, whether or not they passed. */
export function recordedSubtestCount(record: SubtestRecord): number {
  return typeof record === "number" ? record : record.pass.length + record.fail.length;
}

/**
 * Compares a file's current subtests with its record. `current.fail` holds
 * only subtests that ran: a recorded subtest absent from both lists is missing.
 */
export function diffRecord(recorded: SubtestRecord, current: SubtestNames): RecordDiff {
  if (typeof recorded === "number") {
    // The record names no subtest, so only the pass count shows a drop: the
    // recorded passes it is short of failed (as many as there are failures)
    // or did not run. Failures beyond those are subtests the record did not
    // have, such as ones a timeout now names. A harness failure is always
    // lost: the file no longer completes.
    const short = Math.max(0, recorded - current.pass.length);
    const harness = current.fail.filter((name) => name === harnessSubtest);
    const failures = current.fail.filter((name) => name !== harnessSubtest);
    const lost = Math.min(short, failures.length);
    const diff: RecordDiff = {
      lost: [...harness, ...failures.slice(0, lost)],
      missing: [],
      gained: [],
      added: failures.slice(lost)
    };
    repeat(diff.missing, unnamedSubtest, Math.max(0, short - lost - harness.length));
    repeat(diff.added, unnamedSubtest, Math.max(0, current.pass.length - recorded));
    return diff;
  }
  const recordedPass = countNames(recorded.pass);
  const recordedFail = countNames(recorded.fail);
  const currentPass = countNames(current.pass);
  const currentFail = countNames(current.fail);
  const diff: RecordDiff = { lost: [], missing: [], gained: [], added: [] };
  const currentRuns = current.pass.length + current.fail.length > 0;
  const names = new Set([
    ...recordedPass.keys(),
    ...recordedFail.keys(),
    ...currentPass.keys(),
    ...currentFail.keys()
  ]);
  for (const name of [...names].sort()) {
    const wasPassing = recordedPass.get(name) ?? 0;
    const wasRun = wasPassing + (recordedFail.get(name) ?? 0);
    const passing = currentPass.get(name) ?? 0;
    const ran = passing + (currentFail.get(name) ?? 0);
    // A recorded harness failure is gone, not missing, once real subtests run.
    if (name === harnessSubtest && ran === 0 && currentRuns) continue;
    // A missing subtest that was passing counts once, as missing.
    const missing = Math.max(0, wasRun - ran);
    const lost = Math.max(0, wasPassing - passing - missing);
    repeat(diff.missing, name, missing);
    repeat(diff.lost, name, lost);
    repeat(diff.added, name, Math.max(0, ran - wasRun));
    repeat(diff.gained, name, Math.max(0, passing - wasPassing - Math.max(0, ran - wasRun)));
  }
  return diff;
}

/** Whether a diff has a subtest that stopped passing or stopped running. */
export function isDrop(diff: RecordDiff): boolean {
  return diff.lost.length > 0 || diff.missing.length > 0;
}

function countNames(names: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

function repeat(into: string[], name: string, times: number): void {
  for (let index = 0; index < times; index++) into.push(name);
}
