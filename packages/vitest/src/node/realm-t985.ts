// t985 measuring patch (never lands): logs what each realm file leaves open in the worker.
// Enabled by NATIVE_DOM_T985_OUT=<dir>; writes <dir>/<pid>.jsonl. Closes nothing.
import { createHook } from "node:async_hooks";
import net from "node:net";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";

const out = process.env.NATIVE_DOM_T985_OUT;
const root = process.cwd();
// Resource types that are handles or timers; request wraps and promises are left out.
const KINDS = new Set([
  "Timeout",
  "TCPWRAP",
  "TCPSERVERWRAP",
  "PIPEWRAP",
  "PIPESERVERWRAP",
  "UDPWRAP",
  "FSEVENTWRAP",
  "STATWATCHER",
  "PROCESSWRAP",
  "WORKER",
  "MESSAGEPORT",
  "SIGNALWRAP",
  "TTYWRAP",
  "TLSWRAP",
  "HTTP2SESSION",
  "FILEHANDLE",
  "DNSCHANNEL",
  "QUIC_ENDPOINT",
  "Immediate"
]);

interface Rec {
  type: string;
  file: number;
  stack: string;
  res: WeakRef<object>;
  acts: number;
  during?: Set<number | null>;
}

const recs = new Map<number, Rec>();
// Resources created while a finished file's callback ran: asyncId -> that file.
const chain = new Map<number, number>();
const files: string[] = [];
const finished = new Set<number>();
let cur: number | null = null;
let ctx: number | null = null;
const ctxStack: (number | null)[] = [];
let self = false;
let seq = 0;
let file = "";
const typesSeen = new Map<string, number>();
let base = new Set<unknown>();

function log(event: object) {
  try {
    appendFileSync(file, JSON.stringify(event) + "\n");
  } catch {}
}

function stack(): string {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 40;
  const s = new Error().stack ?? "";
  Error.stackTraceLimit = limit;
  return s.split("\n").slice(3).join("\n");
}

const INFRA =
  /^node:|\/node_modules\/(vitest|@vitest|vite|tinypool|tinyspy|birpc|chai|@native-dom|vite-node|tinyrainbow|pathe|std-env)\/|\/native-dom\/packages\/|realm-t985|<anonymous>|^native /;

function frames(s: string): string[] {
  const result: string[] = [];
  for (const line of s.split("\n")) {
    const m = /\((.*):\d+:\d+\)$/.exec(line) ?? /at (.*):\d+:\d+$/.exec(line);
    const loc = /\(?((?:file:\/\/)?[^()\s]+:\d+:\d+)\)?$/.exec(line.trim())?.[1];
    if (m && loc) result.push(loc.replace(/^file:\/\//, ""));
    else if (line.includes("node:")) result.push("node:");
  }
  return result;
}

/** Owner: the first frame outside Node, Vitest, Vite and native-dom: a package or a project file. */
export function ownerOf(s: string): { owner: string; cls: string } {
  if (/node:internal\/deps\/undici|\/node_modules\/undici\//.test(s))
    return { owner: "undici", cls: "shared-fetch" };
  for (const f of frames(s)) {
    if (INFRA.test(f)) continue;
    const nm = f.lastIndexOf("/node_modules/");
    if (nm !== -1) {
      const rest = f.slice(nm + 14).split("/");
      const name = rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0];
      return { owner: name, cls: "package" };
    }
    return { owner: relative(root, f), cls: "project" };
  }
  const top = frames(s).find((f) => !f.startsWith("node:")) ?? "node";
  const infra = /vitest|@vitest/.test(top)
    ? "vitest"
    : /native-dom/.test(top)
      ? "native-dom"
      : /vite/.test(top)
        ? "vite"
        : "node";
  return { owner: infra, cls: "infra" };
}

const ownerSymbol = (o: object, name: string) =>
  Object.getOwnPropertySymbols(o).find((s) => s.description === name);

function describe(res: any, type: string): Record<string, unknown> {
  const d: Record<string, unknown> = {};
  try {
    if (typeof res.hasRef === "function") d.ref = res.hasRef();
    if (type === "Timeout") {
      d.ms = res._idleTimeout;
      d.repeat = res._repeat != null;
      d.cb = String(res._onTimeout?.name ?? "");
    }
    const o = ownerSymbol(res, "owner_symbol");
    const owner = o ? res[o] : undefined;
    if (owner) d.ctor = owner.constructor?.name;
    if ([0, 1, 2].includes(res.fd)) d.stdio = true;
    if (typeof res.getsockname === "function") {
      const a: Record<string, unknown> = {};
      res.getsockname(a);
      if (a.port !== undefined) d.addr = `${a.address}:${a.port}`;
    }
    if (typeof res.getpeername === "function") {
      const a: Record<string, unknown> = {};
      res.getpeername(a);
      if (a.port !== undefined) d.peer = `${a.address}:${a.port}`;
    }
    if (type === "PIPESERVERWRAP" || type === "PIPEWRAP") d.path = owner?._pipeName ?? owner?.path;
    if (type === "PROCESSWRAP") d.pid = res.pid ?? owner?.pid;
    if (type === "PROCESSWRAP") d.spawnfile = owner?.spawnfile;
  } catch {}
  return d;
}

function brief(s: string): string {
  return s
    .split("\n")
    .filter((l, i) => i < 3 || !/node:internal|realm-t985/.test(l))
    .slice(0, 10)
    .map((l) => l.trim().replace(root + "/", ""))
    .join(" | ");
}

const listenStack = Symbol("t985.listen");
// Experiment only: NATIVE_DOM_T985_CLOSE=worker terminates a finished file's worker threads.
const closeKinds = new Set((process.env.NATIVE_DOM_T985_CLOSE ?? "").split(",").filter(Boolean));
const workers: { f: number; w: WeakRef<any> }[] = [];
let installed = false;
function install() {
  if (installed || !out) return;
  installed = true;
  // A listening handle is created after a tick, so its own stack names no caller.
  const listen = net.Server.prototype.listen;
  net.Server.prototype.listen = function (this: any, ...args: unknown[]) {
    if (cur !== null || ctx !== null) this[listenStack] = stack();
    return listen.apply(this, args as never);
  } as typeof listen;
  const wt = process.getBuiltinModule("node:worker_threads") as any;
  wt.Worker = new Proxy(wt.Worker, {
    construct(target, args, newTarget) {
      const w = Reflect.construct(target, args, newTarget);
      const f = ctx ?? cur;
      if (f !== null) workers.push({ f, w: new WeakRef(w) });
      return w;
    }
  });
  mkdirSync(out, { recursive: true });
  file = join(out, `${process.pid}.jsonl`);
  createHook({
    init(id, type, trigger, resource) {
      if (self) return;
      const inherited = ctx ?? chain.get(trigger);
      if (inherited !== undefined && inherited !== null) chain.set(id, inherited);
      if (!KINDS.has(type)) return;
      typesSeen.set(type, (typesSeen.get(type) ?? 0) + 1);
      const owner = inherited ?? cur;
      if (owner === null || owner === undefined) return;
      // Resource objects for init are passed only to init; keep a weak ref.
      recs.set(id, {
        type,
        file: owner,
        stack: stack(),
        res: new WeakRef(resource as object),
        acts: 0
      });
    },
    before(id) {
      ctxStack.push(ctx);
      const r = recs.get(id);
      const f = r ? r.file : chain.get(id);
      ctx = f !== undefined && finished.has(f) ? f : null;
      if (r && ctx !== null) {
        r.acts++;
        r.during ??= new Set();
        if (!r.during.has(cur)) {
          r.during.add(cur);
          self = true;
          try {
            log({
              e: "act",
              pid: process.pid,
              f: r.file,
              file: files[r.file],
              during: cur,
              duringFile: cur === null ? null : (files[cur] ?? "(running)"),
              id,
              type: r.type,
              ...ownerOf(r.stack),
              at: brief(r.stack),
              cb: r.type === "Timeout" ? String((r.res.deref() as any)?._onTimeout?.name ?? "") : undefined,
              ms: r.type === "Timeout" ? (r.res.deref() as any)?._idleTimeout : undefined
            });
          } finally {
            self = false;
          }
        }
      }
    },
    after() {
      ctx = ctxStack.pop() ?? null;
    },
    destroy(id) {
      recs.delete(id);
      chain.delete(id);
    }
  }).enable();
  process.on("uncaughtExceptionMonitor", (error) => {
    if (ctx === null) return;
    self = true;
    try {
      log({
        e: "err",
        pid: process.pid,
        f: ctx,
        file: files[ctx],
        during: cur,
        message: String((error as Error)?.stack ?? error).slice(0, 600)
      });
    } finally {
      self = false;
    }
  });
}

export function t985Start(): void {
  if (!out) return;
  install();
  self = true;
  try {
    base = new Set((process as any)._getActiveHandles());
  } finally {
    self = false;
  }
  cur = seq++;
  files[cur] = "(running)";
  log({ e: "start", pid: process.pid, f: cur, t: Date.now() });
}

export function t985End(path: string | undefined): void {
  if (!out || cur === null) return;
  const f = cur;
  cur = null;
  files[f] = path ? relative(root, path) : "(unknown)";
  finished.add(f);
  self = true;
  try {
    const active = (process as any)._getActiveHandles() as any[];
    const diff = active
      .filter((h) => !base.has(h))
      .map((h) => ({
        ctor: h?.constructor?.name,
        ref: typeof h?.hasRef === "function" ? h.hasRef() : undefined
      }));
    if (closeKinds.has("worker")) {
      let closed = 0;
      for (let i = workers.length - 1; i >= 0; i--) {
        if (workers[i].f !== f) continue;
        const w = workers[i].w.deref();
        workers.splice(i, 1);
        if (w && w.threadId !== -1) {
          closed++;
          w.terminate().catch(() => {});
        }
      }
      if (closed) log({ e: "closed", pid: process.pid, f, kind: "worker", n: closed });
    }
    const candidates: number[] = [];
    const types: Record<string, number> = {};
    for (const [id, r] of recs)
      if (r.file === f) {
        candidates.push(id);
        types[r.type] = (types[r.type] ?? 0) + 1;
      }
    log({ e: "td", pid: process.pid, f, file: files[f], candidates: types, handlesDiff: diff });
    const check = () => {
      const left = [];
      for (const id of candidates) {
        const r = recs.get(id);
        const res = r?.res.deref() as any;
        if (!r || !res) continue;
        if (r.type === "Timeout" && res._destroyed) continue;
        if (r.type === "Immediate" && res._destroyed) continue;
        let st = r.stack;
        const os = ownerSymbol(res, "owner_symbol");
        const obj = os ? res[os] : undefined;
        const ls = obj?.[listenStack] ?? obj?.server?.[listenStack];
        if (ls && ownerOf(st).cls === "infra") st = ls;
        left.push({ id, type: r.type, ...describe(res, r.type), ...ownerOf(st), at: brief(st) });
      }
      log({ e: "end", pid: process.pid, f, file: files[f], left });
    };
    setTimeout(() => {
      self = true;
      try {
        check();
      } finally {
        self = false;
      }
    }, 300).unref();
  } finally {
    self = false;
  }
}

export function t985Types(): Record<string, number> {
  return Object.fromEntries(typesSeen);
}
