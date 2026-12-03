/** Probe name to probe; each runs in its own process through child.mjs. */
export declare const probes: Record<string, (ctx: unknown) => Promise<Record<string, unknown>>>;
