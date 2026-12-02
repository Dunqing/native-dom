/**
 * V8 young-generation sizes for test workers. Vitest starts a worker per test
 * file with a 1 MB young generation, and scavenge time grows with what
 * survives, which in a test worker is mostly module loading. Starting at 32 MB
 * cut GC by 18-31% on Ariakit and Nuxt UI (docs/design/performance.md,
 * "Garbage collection"), for up to about 100 MB more peak heap per worker.
 */
export const youngGenerationFlags: readonly string[] = [
  "--min-semi-space-size=32",
  "--max-semi-space-size=64"
];

const flagName = (arg: string) => arg.split("=", 1)[0]!.replace(/_/g, "-");

/** The young-generation flags `args` doesn't already set, so the user's own values win. */
export function missingYoungGenerationFlags(args: readonly string[]): string[] {
  const set = new Set(args.map(flagName));
  return youngGenerationFlags.filter((flag) => !set.has(flagName(flag)));
}
