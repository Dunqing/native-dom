import { EventEmitter } from "node:events";
import fs, { writeSync } from "node:fs";
import { isAbsolute, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { getCallSites, types } from "node:util";

export interface Registration {
  source: "project" | "dependency" | "unknown";
  site?: string;
  packages?: string[];
  projectFrame?: string;
}

/** Where a listener being added was registered. With `outside`, a file outside `root` that
 * isn't in node_modules, such as a monorepo package's setup file, counts as the project's,
 * relative to `root`. */
export function registration(root: string, outside = false): Registration {
  const frames = getCallSites(100, { sourceMap: false });
  let index = frames.findIndex(
    (frame) => frame.scriptName === "node:events" && frame.functionName !== "emit"
  );
  while (frames[index]?.scriptName === "node:events") index++;
  const result: Registration = { source: "unknown" };
  if (index < 0) return result;
  const packages = new Set<string>();
  for (const frame of frames.slice(index)) {
    const name = frame.scriptName.split(/[?#]/, 1)[0]!;
    const path = name.startsWith("file:") ? fileURLToPath(name) : name.replace(/^\/@fs\//, "");
    const location = `:${frame.lineNumber}` + (frame.columnNumber ? `:${frame.columnNumber}` : "");
    const normalized = path.replaceAll("\\", "/");
    const offset = normalized.lastIndexOf("/node_modules/");
    if (isAbsolute(path) && offset !== -1) {
      const module = normalized.slice(offset + "/node_modules/".length);
      const pkg = /^(?!\.)(?:@[^/]+\/)?[^/]+(?=\/)/.exec(module)?.[0];
      if (pkg && module.length <= 512) {
        if (!result.site) {
          result.source = "dependency";
          result.site = module + location;
        }
        if (packages.size < 6 && !/^(?:vite|vitest|@vitest\/.*)$/.test(pkg)) packages.add(pkg);
      }
    } else if (isAbsolute(path)) {
      const local = relative(root, path);
      // Vite's virtual ids (/@id/..., \0) aren't files.
      const file = !path.startsWith("/@") && !path.includes("\0");
      if (
        !isAbsolute(local) &&
        (!local.startsWith("..") || (outside && file)) &&
        local.length <= 512
      ) {
        if (result.site) result.projectFrame = local + location;
        else {
          result.source = "project";
          result.site = local + location;
        }
        break;
      }
    }
    if (!result.site) break;
  }
  if (packages.size) result.packages = [...packages];
  return result;
}

interface Host {
  process: EventEmitter;
  fs: object;
  write(line: string): void;
}

export interface RealmHostHandlesReleased {
  channels: number;
  listeners: number;
}

export function watchRealmRetention(
  global: typeof globalThis,
  target: { file: string; root: string },
  host: Host = { process, fs, write: (line) => writeSync(2, line) }
): ((released?: RealmHostHandlesReleased) => void) | undefined {
  try {
    return observe(new WeakSet([global.Function.prototype]), target, host);
  } catch {
    return undefined;
  }
}

function observe(
  prototypes: WeakSet<object>,
  { file, root }: { file: string; root: string },
  host: Host
): (released?: RealmHostHandlesReleased) => void {
  function belongs(value: unknown): value is object {
    if (typeof value !== "function") return false;
    let current: object | null = value;
    for (let depth = 0; current && depth < 4; depth++) {
      if (types.isProxy(current)) return false;
      if (prototypes.has(current)) return true;
      current = Object.getPrototypeOf(current);
    }
    return false;
  }

  function properties() {
    const found: string[] = [];
    function inspect(object: object, key: string | symbol, name: string) {
      const descriptor = Object.getOwnPropertyDescriptor(object, key);
      if (!descriptor) return;
      if (belongs(descriptor.value)) found.push(name);
      if (belongs(descriptor.get)) found.push(`${name}.get`);
      if (belongs(descriptor.set)) found.push(`${name}.set`);
    }
    for (const name of ["cwd", "chdir", "emit", "reallyExit"]) {
      inspect(host.process, name, `process.${name}`);
    }
    for (const name of ["close", "closeSync"]) inspect(host.fs, name, `fs.${name}`);
    inspect(host.fs, Symbol.for("graceful-fs.queue"), 'fs[Symbol.for("graceful-fs.queue")]');
    return found;
  }

  const registrations = new Map<string, WeakMap<object, Registration>>();
  let captured = 0;
  let truncated = false;
  function onListener(event: string | symbol, callback: unknown) {
    try {
      if (typeof event !== "string" || !belongs(callback)) return;
      if (captured >= 256 || event.length > 160) {
        truncated = true;
        return;
      }
      captured++;
      let listeners = registrations.get(event);
      if (!listeners) registrations.set(event, (listeners = new WeakMap()));
      const previous = listeners.get(callback);
      const site = registration(root);
      listeners.set(
        callback,
        previous && JSON.stringify(previous) !== JSON.stringify(site) ? { source: "unknown" } : site
      );
    } catch {
      truncated = true;
    }
  }

  const { getMaxListeners, listenerCount, on, removeListener, rawListeners } =
    EventEmitter.prototype;
  const limit = getMaxListeners.call(host.process);
  if (!limit || listenerCount.call(host.process, "newListener") < limit) {
    on.call(host.process, "newListener", onListener);
  } else {
    truncated = true;
  }
  return (hostHandlesReleased) => {
    try {
      removeListener.call(host.process, "newListener", onListener);
      const groups = new Map<string, Registration & { events: Record<string, number> }>();
      for (const [event, listeners] of registrations) {
        for (const raw of rawListeners.call(host.process, event)) {
          if (types.isProxy(raw)) continue;
          const callback = listeners.has(raw)
            ? raw
            : Object.getOwnPropertyDescriptor(raw, "listener")?.value;
          if (!belongs(callback) || !listeners.has(callback)) continue;
          const site: Registration = truncated ? { source: "unknown" } : listeners.get(callback)!;
          const key = JSON.stringify(site);
          let group = groups.get(key);
          if (!group) {
            group = { ...site, events: Object.create(null) };
            groups.set(key, group);
          }
          group.events[event] = (group.events[event] ?? 0) + 1;
        }
      }
      const shared = properties();
      const hasReleasedHandles =
        hostHandlesReleased &&
        (hostHandlesReleased.channels > 0 || hostHandlesReleased.listeners > 0);
      if (groups.size || shared.length || truncated || hasReleasedHandles) {
        const report = {
          file: relative(root, file),
          listeners: [...groups.values()],
          properties: shared,
          hostHandlesReleased: hasReleasedHandles ? hostHandlesReleased : undefined,
          truncated: truncated || undefined
        };
        host.write(`[native-dom:realm-retention] ${JSON.stringify(report)}\n`);
      }
    } catch {
      return;
    } finally {
      registrations.clear();
    }
  };
}
