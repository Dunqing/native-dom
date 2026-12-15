// Splits the WPT run's files into shards of about equal time, so CI can run
// them as parallel jobs. Every shard computes the same split from the same
// inputs (the sorted file list, the shard count and the timings), so shard i
// runs its files without any job telling it which those are.

/** The milliseconds each file took in an earlier run, by file. */
export type Timings = Record<string, number>;

export interface Shard {
  /** 1-based, as `--shard=i/n` takes it. */
  index: number;
  files: string[];
  /** The sum of the files' weights: their past milliseconds, or the median for new files. */
  estimatedMs: number;
}

/** Parses `i/n` (1-based i, 1 <= i <= n). */
export function parseShard(value: string): { index: number; count: number } {
  const match = /^(\d+)\/(\d+)$/.exec(value);
  const index = match ? Number(match[1]) : NaN;
  const count = match ? Number(match[2]) : NaN;
  if (!(count >= 1 && index >= 1 && index <= count)) {
    throw new Error(`--shard takes i/n with 1 <= i <= n, such as 2/8; got ${value}`);
  }
  return { index, count };
}

/**
 * Assigns files to `count` shards, heaviest first, each to the shard with the
 * least time so far (ties to the lower index). Without timings every file
 * weighs the same, which deals the sorted files out in turn, so a large folder
 * is spread across all shards. Files the timings lack weigh their median.
 */
export function assignShards(files: string[], count: number, timings: Timings = {}): Shard[] {
  const known = files
    .map((file) => timings[file])
    .filter((ms): ms is number => typeof ms === "number" && ms > 0)
    .sort((left, right) => left - right);
  const fallback = known.length > 0 ? known[Math.floor(known.length / 2)] : 1;
  const weighted = files
    .map((file) => {
      const ms = timings[file];
      return { file, weight: typeof ms === "number" && ms > 0 ? ms : fallback };
    })
    // Plain comparison, not localeCompare, so every machine sorts the same.
    .sort(
      (left, right) =>
        right.weight - left.weight || (left.file < right.file ? -1 : left.file > right.file ? 1 : 0)
    );
  const shards: Shard[] = Array.from({ length: count }, (_, index) => ({
    index: index + 1,
    files: [],
    estimatedMs: 0
  }));
  for (const { file, weight } of weighted) {
    let target = shards[0];
    for (const shard of shards) {
      if (shard.estimatedMs < target.estimatedMs) target = shard;
    }
    target.files.push(file);
    target.estimatedMs += weight;
  }
  for (const shard of shards) {
    shard.files.sort();
    shard.estimatedMs = Math.round(shard.estimatedMs);
  }
  return shards;
}

/**
 * The shard count a planned run uses: the count asked for, but at most one
 * shard per `minFiles` files, so a run of a folder or two doesn't start jobs
 * that spend longer setting up than testing.
 */
export function effectiveShardCount(fileCount: number, requested: number, minFiles = 50): number {
  return Math.max(1, Math.min(requested, Math.ceil(fileCount / minFiles)));
}
