// Tells the user what a finished realm-mode file left on the worker's shared process and fs:
// process listeners and replaced process or fs members. A realm-mode worker runs many files,
// so a setup file or dependency that does this once per file adds up, and whatever stays keeps
// its file's realm in memory. native-dom doesn't undo it (it only removes a finished file's
// process error listeners), so the user has to change the code. On by default: a file that
// adds no process listener costs an empty array and up to six descriptors at teardown, and a
// stack is captured only for a listener a realm adds to process. docs/design/realm-mode.md,
// "Leftover detector".

import { processErrorEvents } from "./realm-host-handles.js";
import { registration } from "./realm-retention.js";

const { types } = process.getBuiltinModule("node:util") as typeof import("node:util");
// Taken before any realm runs: a dependency may replace process's or EventEmitter's methods.
const { on, rawListeners, eventNames } = (
  process.getBuiltinModule("node:events") as typeof import("node:events")
).EventEmitter.prototype;

/** The working directory when the worker started, which paths in reports are relative to.
 * Read once: a file may replace process.cwd or change directory. */
export const reportRoot = process.cwd();
/** The code of the warning, for `process.on("warning")` and --disable-warning. */
export const leftoverCode = "NATIVE_DOM_REALM_LEFTOVER";
export const leftoverDocs =
  "https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#listeners-and-patches-left-on-shared-objects";
/** Registrations traced per file; later ones count as unknown. */
const tracedListeners = 64;

/** What one source left in one file. Plain data: the pool sends it to the main process. */
export interface Leftover {
  /** Groups the same leftovers from the same source across files: the source and what it left. */
  key: string;
  /** "dependency": a package (`source`) added them; "project": a project file (`source`, with
   * its line); "unknown": no trace, or members replaced in place. */
  kind: "dependency" | "project" | "unknown";
  source?: string;
  /** Process events whose listeners stay until the worker retires, keeping the realm. */
  stayed: string[];
  /** Process error events whose listeners native-dom removed at teardown. */
  removed: string[];
  /** Shared members replaced by the file's functions, such as "process.cwd". */
  patched: string[];
}

interface Traced {
  event: string | symbol;
  callback: object;
  source: Pick<Leftover, "kind" | "source">;
}

interface Member {
  object: object;
  key: string;
  name: string;
  /** The own descriptor at the previous teardown. Compared by its functions, so no getter
   * runs. */
  last: PropertyDescriptor | undefined;
}

function sameDescriptor(a: PropertyDescriptor | undefined, b: PropertyDescriptor | undefined) {
  return a?.value === b?.value && a?.get === b?.get && a?.set === b?.set;
}

function descriptorMadeBy(descriptor: PropertyDescriptor | undefined, prototype: object) {
  return (
    !!descriptor &&
    (madeBy(descriptor.value, prototype) ||
      madeBy(descriptor.get, prototype) ||
      madeBy(descriptor.set, prototype))
  );
}

const none: readonly Leftover[] = [];
const errorEvents = new Set<string | symbol>(processErrorEvents);

function eventName(event: string | symbol) {
  return typeof event === "symbol" ? event.toString() : JSON.stringify(event);
}

/** Whether a function's prototype chain reaches `prototype`, skipping proxies. */
function madeBy(value: unknown, prototype: object): boolean {
  if (typeof value !== "function") return false;
  let current: object | null = value;
  for (let depth = 0; current && depth < 4; depth++) {
    if (types.isProxy(current)) return false;
    if (current === prototype) return true;
    current = Object.getPrototypeOf(current);
  }
  return false;
}

function attribute(root: string): Traced["source"] {
  const site = registration(root, true);
  if (site.source === "dependency" && site.packages?.length) {
    return { kind: "dependency", source: site.packages[0] };
  }
  // Only Vite's or Vitest's frames above a project file: the project registered it.
  if (site.source === "dependency" && site.projectFrame) {
    return { kind: "project", source: site.projectFrame };
  }
  if (site.source === "project") return { kind: "project", source: site.site };
  return { kind: "unknown" };
}

interface Host {
  process: NodeJS.Process;
  fs: object;
}

export class RealmLeftovers {
  #host: Host;
  /** Each live realm's traced listeners, by its Function.prototype. */
  #realms = new WeakMap<object, Traced[]>();
  #members: Member[];
  #observing = false;
  #retainers = new WeakMap<object, string>();

  constructor(host: Host = { process, fs: process.getBuiltinModule("node:fs") }) {
    this.#host = host;
    const member = (object: object, key: string, name: string): Member => ({
      object,
      key,
      name,
      last: Object.getOwnPropertyDescriptor(object, key)
    });
    const { process: hostProcess, fs } = host;
    this.#members = [
      ...["cwd", "chdir", "emit", "reallyExit"].map((key) =>
        member(hostProcess, key, `process.${key}`)
      ),
      ...["close", "closeSync"].map((key) => member(fs, key, `fs.${key}`))
    ];
  }

  /** Before a realm's code runs: traces the process listeners it adds. */
  start(global: typeof globalThis) {
    try {
      this.#observe();
      this.#realms.set(global.Function.prototype, []);
    } catch {}
  }

  #observe() {
    if (this.#observing) return;
    this.#observing = true;
    const realms = this.#realms;
    on.call(this.#host.process, "newListener", (event: string | symbol, callback: unknown) => {
      try {
        if (typeof callback !== "function") return;
        let realm: Traced[] | undefined;
        let current: object | null = callback;
        for (let depth = 0; current && !realm && depth < 4; depth++) {
          if (types.isProxy(current)) return;
          current = Object.getPrototypeOf(current);
          if (current) realm = realms.get(current);
        }
        if (!realm) return;
        let source: Traced["source"] = { kind: "unknown" };
        // Relative to the starting working directory, not the project root: the main process
        // groups all projects' reports.
        if (realm.length < tracedListeners) source = attribute(reportRoot);
        realm.push({ event, callback, source });
      } catch {}
    });
  }

  /**
   * After the realm's VM teardown, before native-dom removes its error listeners: what it
   * left on process and fs, by source. Empty when it left nothing.
   */
  finish(global: typeof globalThis): readonly Leftover[] {
    // Allocated only when the file left something.
    let found: Map<string, Leftover> | undefined;
    const group = (source: Traced["source"]) => {
      const key = `${source.kind}:${source.source ?? ""}`;
      found ??= new Map();
      let leftover = found.get(key);
      if (!leftover) {
        leftover = { key, ...source, stayed: [], removed: [], patched: [] };
        found.set(key, leftover);
      }
      return leftover;
    };
    try {
      const prototype = global.Function.prototype;
      const traced = this.#realms.get(prototype);
      this.#realms.delete(prototype);
      if (traced?.length) {
        const attached = new Map<string | symbol, unknown[]>();
        for (const { event, callback, source } of traced) {
          let raw = attached.get(event);
          if (!raw) attached.set(event, (raw = rawListeners.call(this.#host.process, event)));
          const stays = raw.some(
            (listener) =>
              listener === callback ||
              (typeof listener === "function" &&
                !types.isProxy(listener) &&
                Object.getOwnPropertyDescriptor(listener, "listener")?.value === callback)
          );
          if (!stays) continue;
          const leftover = group(source);
          const list = errorEvents.has(event) ? leftover.removed : leftover.stayed;
          const name = eventName(event);
          if (!list.includes(name)) list.push(name);
        }
      }
      for (const member of this.#members) {
        const descriptor = Object.getOwnPropertyDescriptor(member.object, member.key);
        if (sameDescriptor(descriptor, member.last)) continue;
        member.last = descriptor;
        if (descriptorMadeBy(descriptor, prototype)) {
          group({ kind: "unknown" }).patched.push(member.name);
        }
      }
    } catch {}
    if (!found) return none;
    const leftovers = [...found.values()];
    for (const leftover of leftovers) {
      const { stayed, removed, patched } = leftover;
      leftover.key += `:${JSON.stringify([stayed, removed, patched])}`;
    }
    const retainer = describeRetainer(leftovers);
    if (retainer) this.#retainers.set(global, retainer);
    return leftovers;
  }

  /**
   * For the leak warning: what likely keeps a finished realm alive. What `finish` found, or
   * else a scan of process listeners, the members and the worker's global for its functions.
   */
  retainer(global: object): string | undefined {
    const known = this.#retainers.get(global);
    if (known) return known;
    try {
      const prototype = (global as typeof globalThis).Function.prototype;
      const hostProcess = this.#host.process;
      for (const event of eventNames.call(hostProcess)) {
        for (const raw of rawListeners.call(hostProcess, event)) {
          const callback =
            typeof raw === "function" && !types.isProxy(raw) && !madeBy(raw, prototype)
              ? Object.getOwnPropertyDescriptor(raw, "listener")?.value
              : raw;
          if (madeBy(callback, prototype)) return `a process ${eventName(event)} listener`;
        }
      }
      for (const member of this.#members) {
        if (
          descriptorMadeBy(Object.getOwnPropertyDescriptor(member.object, member.key), prototype)
        ) {
          return `a replaced ${member.name}`;
        }
      }
      for (const key of Reflect.ownKeys(globalThis)) {
        if (descriptorMadeBy(Object.getOwnPropertyDescriptor(globalThis, key), prototype)) {
          return `a function on the worker's global (${eventName(key)})`;
        }
      }
    } catch {}
    return undefined;
  }
}

function listeners(events: string[]) {
  return events.length === 1
    ? `a process ${events[0]} listener`
    : `process ${events.slice(0, -1).join(", ")} and ${events.at(-1)} listeners`;
}

function by(leftover: Leftover) {
  if (leftover.kind === "dependency") return ` added by ${leftover.source}`;
  if (leftover.kind === "project") return ` added at ${leftover.source}`;
  return "";
}

/** The first leftover that keeps the realm, for the leak warning. */
export function describeRetainer(leftovers: readonly Leftover[]): string | undefined {
  for (const leftover of leftovers) {
    if (leftover.stayed.length) return `${listeners(leftover.stayed)}${by(leftover)}`;
    if (leftover.patched.length) return `a replaced ${leftover.patched[0]}`;
  }
  return undefined;
}

/** One line per source: what it left and what to change. `nodeForks`: realmPool(), which runs
 * a file pinned to Vitest's node environment in a fork of its own. */
export function leftoverLine(leftover: Leftover, nodeForks = false): string {
  const parts: string[] = [];
  const all = [...leftover.stayed, ...leftover.removed];
  if (all.length) {
    let what = listeners(all);
    if (leftover.kind === "dependency") what = `${leftover.source} adds ${what} when imported`;
    else if (leftover.kind === "project") what = `${leftover.source} adds ${what}`;
    else what = `a file adds ${what}`;
    const one = all.length === 1;
    if (!leftover.removed.length)
      what += `; ${one ? "it stays" : "they stay"} until the worker retires`;
    else if (!leftover.stayed.length)
      what += `; native-dom removed ${one ? "it" : "them"} at teardown`;
    else what += `; native-dom removed the ${leftover.removed.join(", ")} ones, the rest stay`;
    parts.push(what);
    if (leftover.kind === "dependency") {
      parts.push(
        nodeForks
          ? "Pin the tests that import it and use no DOM to // @vitest-environment node, " +
              `which run in a fork of their own; in the others, mock ${leftover.source} ` +
              '(vi.mock) where they don\'t use it, or run them in a project with pool "forks"'
          : `Mock ${leftover.source} (vi.mock) in tests that don't use it, or run the tests ` +
              'that import it in a project with pool "forks"'
      );
    } else if (leftover.kind === "project") {
      const it = one ? "it" : "them";
      parts.push(`Add ${it} once for the run, or remove ${it} in afterAll`);
    } else {
      parts.push(
        "Run the file under realmPool() with NATIVE_DOM_VITEST_RETENTION=1 to find where it's added"
      );
    }
  }
  if (leftover.patched.length) {
    parts.push(
      `${parts.length ? "A" : "a"} file replaces ${leftover.patched.join(", ")} with its own functions, which stay ` +
        "until the worker retires. Restore the originals in afterAll, or replace them once for the run"
    );
  }
  return parts.join(". ") + ".";
}

/** The warning text: a header and one line per source, each with its files. */
export function leftoverWarning(
  lines: readonly { line: string; files: number; example?: string }[],
  total = lines.length
): string {
  const listed = lines.map(({ line, files, example }) => {
    const where =
      files > 1 ? ` (${files} files, such as ${example})` : example ? ` (${example})` : "";
    return `\n  ${line}${where}`;
  });
  if (total > lines.length) listed.push(`\n  and ${total - lines.length} more`);
  return (
    "Test files left listeners or functions on the worker's shared process or fs. A realm-mode " +
    "worker runs many files, so these add up: each runs for later files, and one that stays " +
    `keeps its file's realm in memory. Change the code that adds them (${leftoverDocs}):` +
    listed.join("")
  );
}
