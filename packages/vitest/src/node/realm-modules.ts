// NATIVE_DOM_VITEST_MODULES=1: counts the modules each realm-mode file evaluates in its realm, by
// package, so users can pick packages to pre-bundle with test.deps.optimizer. Vitest creates a
// realm's node_modules ES modules again in every file (V8 doesn't share compiled module code
// between contexts), and on Element Web that was 24.9 s of 33.5 s of per-realm module creation
// (t832). docs/diagnostics.md, "Modules each realm loads".
//
// The worker counts through an in-process inspector session: V8 reports every script it
// instantiates in a context (Debugger.scriptParsed), with that context's id, whichever code
// created it. Vitest's vm loader keeps its own reference to vm.SourceTextModule, so wrapping the
// constructor from the environment would miss it. Off, nothing but the flag read below runs.

export const modulesFlag = "NATIVE_DOM_VITEST_MODULES";
export const modulesDocs =
  "https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#modules-each-realm-loads";

/** Read once, when the worker loads the environment. */
const enabled = /^(1|true|yes)$/i.test(process.env[modulesFlag] ?? "");
const probeName = "native-dom:realm-modules";
const listedPerFile = 5;
const listedPerRun = 15;

/** Package counts, most first. Plain data: realmPool() sends it to its main process. */
export type PackageCounts = [name: string, modules: number][];

/**
 * The package a script URL or path belongs to: the name after its last node_modules, "(project
 * files)" outside node_modules, undefined for Node's and Vitest's internal scripts.
 */
export function packageOf(url: string): string | undefined {
  let path = url;
  if (path.startsWith("file://")) path = path.slice(7);
  else if (!path.startsWith("/") && !/^[a-zA-Z]:[\\/]/.test(path)) return undefined;
  path = path.replaceAll("\\", "/");
  const at = path.lastIndexOf("/node_modules/");
  if (at < 0) return "(project files)";
  const [scope = "", name = ""] = path.slice(at + 14).split("/");
  // Vitest writes test.deps.optimizer's bundles under node_modules/.vite.
  if (scope === ".vite") return "(test.deps.optimizer bundles)";
  return scope.startsWith("@") ? `${scope}/${name}` : scope;
}

export class ModuleCounter {
  /** Counts by package, by the context id of a watched realm. */
  private readonly realms = new Map<number, Map<string, number>>();
  private probed: number | undefined;
  /** Resolves after V8 has enabled scriptParsed notifications. */
  readonly ready: Promise<void>;

  constructor() {
    const { Session } = process.getBuiltinModule(
      "node:inspector"
    ) as typeof import("node:inspector");
    const session = new Session();
    session.connect();
    session.on("Debugger.scriptParsed", ({ params }) => {
      const { url, executionContextId: id } = params;
      if (url === probeName) {
        this.probed = id;
        this.realms.set(id, new Map());
        return;
      }
      const realm = this.realms.get(id);
      if (!realm) return;
      const name = packageOf(url);
      if (name) realm.set(name, (realm.get(name) ?? 0) + 1);
    });
    this.ready = new Promise((resolve) => {
      session.post("Debugger.enable", (error) => {
        if (!error) {
          // Nothing can resume a session on its own thread, so a `debugger` statement would stop
          // the worker for good.
          session.post("Debugger.setSkipAllPauses", { skip: true }, () => resolve());
        } else {
          resolve();
        }
      });
    });
  }

  /** Starts counting `context`'s scripts after inspector notifications are enabled. */
  async watch(context: object): Promise<number | undefined> {
    await this.ready;
    this.probed = undefined;
    const vm = process.getBuiltinModule("node:vm") as typeof import("node:vm");
    vm.runInContext("", context as import("node:vm").Context, { filename: probeName });
    return this.probed;
  }

  /** Stops counting the realm with context id `id` and returns its counts, most first. */
  take(id: number | undefined): PackageCounts {
    if (id === undefined) return [];
    const realm = this.realms.get(id);
    this.realms.delete(id);
    return realm ? [...realm].sort((a, b) => b[1] - a[1]) : [];
  }
}

let counter: ModuleCounter | null | undefined;

/** The worker's counter, or undefined when NATIVE_DOM_VITEST_MODULES is off or this Node has no
 * inspector. */
export function moduleCounter(): ModuleCounter | undefined {
  if (!enabled) return undefined;
  if (counter === undefined) {
    try {
      counter = new ModuleCounter();
    } catch {
      counter = null;
    }
  }
  return counter ?? undefined;
}

const total = (packages: PackageCounts) => packages.reduce((sum, [, n]) => sum + n, 0);

/** One file's line under Vitest's vm pools, where each worker reports for itself. */
export function modulesLine(file: string, packages: PackageCounts): string {
  const top = packages
    .slice(0, listedPerFile)
    .map(([name, n]) => `${name} ${n}`)
    .join(", ");
  return `[native-dom:modules] ${file}: ${total(packages)} modules${top ? ` (${top})` : ""}\n`;
}

/** realmPool()'s end-of-run report: modules per file, by package, over `files` files. */
export function modulesReport(files: number, totals: ReadonlyMap<string, number>): string {
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  const perFile = (n: number) => String(Math.round(n / files)).padStart(6);
  const lines = sorted
    .slice(0, listedPerRun)
    .map(([name, n]) => `[native-dom:modules] ${perFile(n)}  ${name}`);
  if (sorted.length > listedPerRun)
    lines.push(`[native-dom:modules]         and ${sorted.length - listedPerRun} more packages`);
  return (
    `[native-dom:modules] ${files} files evaluated ${Math.round(total(sorted) / files)} modules ` +
    `each in their realms. Modules per file, by package:\n${lines.join("\n")}\n` +
    `[native-dom:modules] Packages with many modules may load faster pre-bundled: ${modulesDocs}\n`
  );
}
