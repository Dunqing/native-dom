// A project's own browser commands (`test.browser.commands`) run in Vitest's
// main process, as they do in Chromium mode, where @vitest/browser runs them
// next to the provider. The plugin (../index.ts) serves them over a local socket
// and tells each worker its path with `project.provide()`; the worker's
// command dispatcher (../commands.ts) sends each call there. State a command
// keeps (a server it starts, a counter) is shared by every test file, as in
// Chromium mode, instead of being set up again in each worker.
//
// Messages are JSON lines. Arguments and results cross as through Vitest's
// browser RPC (flatted with its replacer and reviver): undefined survives, also
// as a property value, an Error becomes a plain object with its name, message,
// stack and own properties, and other values become what JSON makes of them.
// Unlike flatted, JSON refuses cyclic values. A command's error reaches the
// test as an Error with the command's error name and message.
import { mkdtempSync, rmSync } from "node:fs";
import { createConnection, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The `project.provide()` key the worker reads with `inject()`. */
export const MAIN_COMMANDS_KEY = "@native-dom/vitest/browser:main-commands";

export interface MainCommandsInfo {
  /** The socket (a named pipe on Windows) the main process listens on. */
  path: string;
  /** The project's own command names. */
  names: string[];
}

type Command = (context: any, ...args: any[]) => unknown;

interface Request {
  id: number;
  name: string;
  testPath: string | undefined;
  sessionId: string;
  args: unknown[];
}

interface Response {
  id: number;
  result?: unknown;
  error?: { name: string; message: string };
}

const UNDEFINED_VALUE = "__vitest_undefined__";

function replace(_key: string, value: unknown): unknown {
  if (value instanceof Error) {
    const clone: Record<string, unknown> = {};
    for (const prop of Object.getOwnPropertyNames(value)) clone[prop] = (value as any)[prop];
    return { name: value.name, message: value.message, stack: value.stack, ...clone };
  }
  return value === undefined ? UNDEFINED_VALUE : value;
}

// Not a JSON.parse reviver: one returning undefined deletes the property, where
// Vitest's flatted reviver keeps it with the value undefined.
function revive(value: unknown): unknown {
  if (value === UNDEFINED_VALUE) return undefined;
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      (value as any)[key] = revive((value as any)[key]);
    }
  }
  return value;
}

const decode = <T>(line: string) => revive(JSON.parse(line)) as T;

const encode = (message: Request | Response) => `${JSON.stringify(message, replace)}\n`;

function onLines(socket: Socket, handle: (line: string) => void) {
  let buffered = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    buffered += chunk;
    let end: number;
    while ((end = buffered.indexOf("\n")) !== -1) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      if (line) handle(line);
    }
  });
}

const needsBrowser = (what: string) =>
  new Error(`[native-dom] ${what} needs a real browser (not available in native-dom)`);

/**
 * Serves `commands` to the project's workers. Each runs with a context like
 * Chromium mode's: testPath, sessionId (one per worker), project and
 * triggerCommand for the project's other commands. There is no browser
 * provider: `provider.name` is "native-dom", and the provider's page, frame,
 * iframe and context throw.
 */
export function serveMainCommands(
  project: unknown,
  commands: Record<string, Command>
): { info: MainCommandsInfo; close: () => Promise<void> } {
  let dir: string | undefined;
  let path: string;
  if (process.platform === "win32") {
    path = `\\\\.\\pipe\\native-dom-vitest-browser-${randomUUID()}`;
  } else {
    // A private directory: other users can't reach the socket.
    dir = mkdtempSync(join(tmpdir(), "native-dom-commands-"));
    path = join(dir, "s");
  }

  const run = (name: string, request: Request): Promise<unknown> => {
    const command = commands[name];
    if (typeof command !== "function") {
      return Promise.reject(needsBrowser(`browser command "${name}"`));
    }
    const context: Record<string, unknown> = {
      testPath: request.testPath,
      sessionId: request.sessionId,
      contextId: request.sessionId,
      project,
      provider: { name: "native-dom" },
      mark: async () => {},
      triggerCommand: (other: string, ...args: unknown[]) => run(other, { ...request, args })
    };
    for (const name of ["page", "frame", "iframe", "context"]) {
      Object.defineProperty(context, name, {
        enumerable: true,
        get() {
          throw needsBrowser(`a browser command's context.${name}`);
        }
      });
    }
    return new Promise((resolve) => resolve(command(context, ...request.args)));
  };

  const server: Server = createServer((socket) => {
    onLines(socket, (line) => {
      const request = decode<Request>(line);
      const fail = (error: unknown) => {
        const { name, message } = (error ?? {}) as Partial<Error>;
        return encode({
          id: request.id,
          error: { name: name ?? "Error", message: message ?? String(error) }
        });
      };
      void run(request.name, request)
        .then(
          (result) => encode({ id: request.id, result }),
          // A result JSON refuses (a cycle) fails the call too.
          fail
        )
        .catch(fail)
        .then((message) => socket.write(message));
    });
    // A worker that exits mid-call: nothing to answer.
    socket.on("error", () => {});
  });
  server.listen(path);
  server.unref();

  return {
    info: { path, names: Object.keys(commands) },
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        if (dir) rmSync(dir, { recursive: true, force: true });
      })
  };
}

// node:crypto on first use: a browser-mode worker imports this module whether or not its
// tests run a command, and loading node:crypto there took about 1.4 ms per test file.
function randomUUID(): string {
  return process.getBuiltinModule("node:crypto").randomUUID();
}

/** A worker's connection to the main process's commands. */
export function connectMainCommands(info: MainCommandsInfo) {
  // One per worker, made by its first call.
  let sessionId: string | undefined;
  const pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void; error: Error }
  >();
  let socket: Socket | undefined;
  let nextId = 0;
  // Set on a file realm's global by @native-dom/vitest's realm mode (node/realm.ts).
  const inRealm = (globalThis as Record<symbol, unknown>)[Symbol.for("native-dom.realm")] === true;

  const connect = () => {
    const created = createConnection(info.path);
    onLines(created, (line) => {
      const response = decode<Response>(line);
      const call = pending.get(response.id);
      if (!call) return;
      pending.delete(response.id);
      if (!pending.size) {
        if (inRealm) {
          // Realm mode evaluates this module per file: an open socket would keep it, and so
          // its file's realm (module graph, Window, Document), alive for the rest of the
          // worker. Closed once idle; the next call connects again.
          if (socket === created) socket = undefined;
          created.destroy();
        } else {
          created.unref();
        }
      }
      if (response.error) {
        // As Chromium mode's client: the error made at the call, with the command's
        // error name and message.
        const { error } = call;
        error.stack = error.stack?.replace(error.message, response.error.message);
        error.message = response.error.message;
        error.name = response.error.name;
        call.reject(error);
      } else {
        call.resolve(response.result);
      }
    });
    created.on("error", (error) => {
      for (const call of pending.values()) call.reject(error);
      pending.clear();
      socket = undefined;
    });
    created.on("close", () => {
      if (socket === created) socket = undefined;
    });
    return created;
  };

  return {
    has: (name: string) => info.names.includes(name),
    call(name: string, args: unknown[], testPath: string | undefined): Promise<unknown> {
      const id = nextId++;
      sessionId ??= randomUUID();
      const line = encode({ id, name, testPath, sessionId, args });
      socket ??= connect();
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, error: new Error("empty") });
        // Keeps the worker alive only while a call waits for its answer.
        socket!.ref();
        socket!.write(line);
      });
    }
  };
}
