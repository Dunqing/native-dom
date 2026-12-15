import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createVitest, type TestProject } from "vitest/node";
import { nativeDom, realmPool } from "../config.js";
import {
  configureRealmPool,
  cpuList,
  fasterCpus,
  implicitWorkerLimit,
  realmPoolName
} from "./realm-pool.js";

// realm-pool.ts sees three CPUs, so its limit is two; Vitest, loaded outside the
// module runner, still counts the machine's CPUs.
vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  availableParallelism: () => 3
}));

const { availableParallelism } = await vi.importActual<typeof import("node:os")>("node:os");
const vitestDefault = Math.max(availableParallelism() - 1, 1);
const root = fileURLToPath(new URL("../../test/", import.meta.url));

type Pick = (project: TestProject) => object;
const workers: Pick = ({ name, config }) => ({ name, maxWorkers: config.maxWorkers });

async function resolve(cli: object, test: Record<string, unknown>, pick: Pick = workers) {
  const run = await createVitest(
    "test",
    { root, config: false, watch: false, reporters: [], ...cli },
    { plugins: [nativeDom()], test: test as object }
  );
  try {
    // Inline projects share the root's Vite server, which marks every option
    // as provided (see implicitWorkers).
    for (const project of run.projects) expect(project.sharedViteServer).toBe(!!test.projects);
    return run.projects.map(pick);
  } finally {
    await run.close();
  }
}

// A count in the environment running these tests would make every count explicit.
beforeEach(() => {
  vi.stubEnv("VITEST_MAX_WORKERS", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("realmPool() worker count", () => {
  test("limits to one less than the CPUs, the performance cores and memory", () => {
    expect(implicitWorkerLimit()).toBeGreaterThanOrEqual(1);
    expect(implicitWorkerLimit()).toBeLessThanOrEqual(2);
  });

  test("counts the top cpu_capacity tier as performance cores", () => {
    expect(fasterCpus([1024, 1024, 1024, 1024])).toBeUndefined();
    expect(fasterCpus([])).toBeUndefined();
    // Intel hybrid with two favored performance cores.
    expect(fasterCpus([1024, 1024, 980, 980, 980, 980, 600, 600, 600, 600])).toBe(6);
    // Intel performance, efficiency and low-power efficiency cores.
    expect(fasterCpus([...Array(12).fill(1024), ...Array(8).fill(700), 300, 300])).toBe(12);
    // One prime, three big and four little ARM cores: at least half.
    expect(fasterCpus([1024, 750, 750, 750, 400, 400, 400, 400])).toBe(4);
    expect(fasterCpus([1024, 400, Number.NaN])).toBeUndefined();
    expect(cpuList("0-3,6\n")).toEqual([0, 1, 2, 3, 6]);
    expect(cpuList("0")).toEqual([0]);
    expect(cpuList("\n")).toEqual([]);
    expect(cpuList("0-1,")).toEqual([0, 1]);
  });

  test("limits a count Vitest chose", async () => {
    expect(await resolve({}, { pool: realmPool() })).toEqual([
      { name: "", maxWorkers: Math.min(vitestDefault, implicitWorkerLimit()) }
    ]);
  });

  test("keeps a count from the command line, the config or VITEST_MAX_WORKERS", async () => {
    const count = implicitWorkerLimit() + 5;
    expect(await resolve({ maxWorkers: count }, { pool: realmPool() })).toEqual([
      { name: "", maxWorkers: count }
    ]);
    expect(await resolve({}, { pool: realmPool(), maxWorkers: count })).toEqual([
      { name: "", maxWorkers: count }
    ]);
    vi.stubEnv("VITEST_MAX_WORKERS", String(count));
    expect(await resolve({}, { pool: realmPool() })).toEqual([{ name: "", maxWorkers: count }]);
  });

  test("leaves other pools alone", async () => {
    for (const pool of ["threads", "vmForks"]) {
      expect(await resolve({}, { environment: "native-dom", pool })).toEqual([
        { name: "", maxWorkers: vitestDefault }
      ]);
    }
  });

  test("limits projects in a sequence group together, when all are implicit realmPool() projects", async () => {
    const limited = Math.min(vitestDefault, implicitWorkerLimit());
    const dom = { test: { name: "dom", environment: "native-dom" } };
    const other = { test: { name: "other", environment: "native-dom" } };
    expect(await resolve({}, { projects: [dom, other] })).toEqual([
      { name: "dom", maxWorkers: limited },
      { name: "other", maxWorkers: limited }
    ]);
    // A threads project in the same group keeps every count.
    const threads = { test: { name: "threads", environment: "node", pool: "threads" } };
    expect(await resolve({}, { projects: [dom, threads] })).toEqual([
      { name: "dom", maxWorkers: vitestDefault },
      { name: "threads", maxWorkers: vitestDefault }
    ]);
    // In its own group, it doesn't hold back the realm project.
    const later = { test: { ...threads.test, sequence: { groupOrder: 1 } } };
    expect(await resolve({}, { projects: [dom, later] })).toEqual([
      { name: "dom", maxWorkers: limited },
      { name: "threads", maxWorkers: vitestDefault }
    ]);
    // Explicit counts, for the run or one inline project, stay.
    const count = implicitWorkerLimit() + 5;
    expect(await resolve({ maxWorkers: count }, { projects: [dom, other] })).toEqual([
      { name: "dom", maxWorkers: count },
      { name: "other", maxWorkers: count }
    ]);
    const own = { test: { ...other.test, maxWorkers: count, sequence: { groupOrder: 1 } } };
    expect(await resolve({}, { projects: [dom, own] })).toEqual([
      { name: "dom", maxWorkers: vitestDefault },
      { name: "other", maxWorkers: count }
    ]);
  });

  // Vitest 5.0.0-5.0.3 record no maxWorkers in providedOptions, and leave the
  // count unset unless something sets it.
  test("computes the count Vitest 5.0.0-5.0.3 leave unset", () => {
    const fake = (maxWorkers?: number, groupOrder = 0, browser = false) =>
      ({
        name: "fake",
        sharedViteServer: false,
        config: {
          pool: realmPoolName,
          browser: { enabled: browser },
          isolate: true,
          maxWorkers,
          sequence: { groupOrder },
          providedOptions: { pool: true, isolate: false }
        }
      }) as unknown as TestProject;
    const run = (projects: TestProject[], rootWorkers?: number) => {
      const vitest = { config: { watch: false, maxWorkers: rootWorkers }, projects };
      for (const project of projects) Object.assign(project, { vitest });
      for (const project of projects) configureRealmPool(project);
      return projects.map(({ config }) => config.maxWorkers);
    };
    const limit = implicitWorkerLimit();
    expect(run([fake(), fake()])).toEqual([limit, limit]);
    expect(run([fake(), fake(7)])).toEqual([undefined, 7]);
    expect(run([fake(), fake(7, 1)])).toEqual([limit, 7]);
    expect(run([fake()], 7)).toEqual([undefined]);
    // A Vitest browser-mode project on realmPool() keeps its count, and its group's.
    expect(run([fake(), fake(undefined, 0, true)])).toEqual([undefined, undefined]);
  });
});

describe("realmPool() isolate", () => {
  const isolate: Pick = ({ name, config }) => ({ name, isolate: config.isolate });
  const dom = { test: { name: "dom", environment: "native-dom" } };
  const other = { test: { name: "other", environment: "native-dom" } };

  test("reuses workers unless the project sets isolate", async () => {
    expect(await resolve({}, { pool: realmPool() }, isolate)).toEqual([
      { name: "", isolate: false }
    ]);
    expect(await resolve({}, { pool: realmPool(), isolate: true }, isolate)).toEqual([
      { name: "", isolate: true }
    ]);
  });

  // Vitest marks isolate as provided for every shared-server inline project.
  test("reuses workers in inline projects sharing the root's Vite server", async () => {
    expect(await resolve({}, { projects: [dom, other] }, isolate)).toEqual([
      { name: "dom", isolate: false },
      { name: "other", isolate: false }
    ]);
  });

  test("keeps isolate from the command line, the root config or an inline project", async () => {
    const isolated = [
      { name: "dom", isolate: true },
      { name: "other", isolate: true }
    ];
    expect(await resolve({ isolate: true }, { projects: [dom, other] }, isolate)).toEqual(isolated);
    expect(await resolve({}, { isolate: true, projects: [dom, other] }, isolate)).toEqual(isolated);
    // An inline project's isolate can't be matched to its resolved project, so
    // every shared-server project keeps Vitest's.
    const own = { test: { ...other.test, isolate: true } };
    expect(await resolve({}, { projects: [dom, own] }, isolate)).toEqual(isolated);
    // Nor can a function entry's.
    const fn = () => ({ test: { ...other.test } });
    expect(await resolve({}, { projects: [dom, fn] }, isolate)).toEqual(isolated);
  });

  // A project sharing a nested config file's server reads that file's
  // resolved isolate, which can't be told apart from one the file sets.
  test("keeps isolate in projects sharing a nested config file's server", () => {
    const rootServer = {};
    const fake = (vite: object) =>
      ({
        name: "nested",
        sharedViteServer: true,
        vite,
        vitest: {
          vite: rootServer,
          projects: [],
          config: { watch: false, projects: ["nested"], providedOptions: { isolate: false } }
        },
        config: {
          pool: "threads",
          isolate: true,
          sequence: { groupOrder: 0 },
          providedOptions: { isolate: true, maxWorkers: true }
        }
      }) as unknown as TestProject;
    const nested = fake({});
    configureRealmPool(nested);
    expect(nested.config.isolate).toBe(true);
    const shared = fake(rootServer);
    configureRealmPool(shared);
    expect(shared.config.isolate).toBe(false);
  });
});
