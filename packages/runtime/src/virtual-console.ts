import { Event } from "./events/event.js";

export const VirtualConsoleLogLevelEnum = {
  log: 0,
  info: 1,
  warn: 2,
  error: 3
} as const;

export const VirtualConsoleLogTypeEnum = {
  assert: "assert",
  count: "count",
  countReset: "countReset",
  debug: "debug",
  dir: "dir",
  dirxml: "dirxml",
  error: "error",
  group: "group",
  groupCollapsed: "groupCollapsed",
  info: "info",
  log: "log",
  table: "table",
  timeEnd: "timeEnd",
  timeLog: "timeLog",
  trace: "trace",
  warn: "warn"
} as const;

export type VirtualConsoleLogLevel =
  (typeof VirtualConsoleLogLevelEnum)[keyof typeof VirtualConsoleLogLevelEnum];

export interface VirtualConsoleLogGroup {
  id: number;
  label: string;
  collapsed: boolean;
  parent: VirtualConsoleLogGroup | null;
}

export interface VirtualConsoleLogEntry {
  type: (typeof VirtualConsoleLogTypeEnum)[keyof typeof VirtualConsoleLogTypeEnum];
  level: VirtualConsoleLogLevel;
  message: unknown[];
  group: VirtualConsoleLogGroup | null;
}

export class VirtualConsolePrinter {
  #entries: VirtualConsoleLogEntry[] = [];
  #listeners: Record<"clear" | "print", Array<(event: Event) => void>> = {
    clear: [],
    print: []
  };
  #closed = false;

  get closed(): boolean {
    return this.#closed;
  }

  print(entry: VirtualConsoleLogEntry): void {
    if (this.#closed) {
      return;
    }
    this.#entries.push(entry);
    this.dispatchEvent(new Event("print"));
  }

  clear(): void {
    if (this.#closed) {
      return;
    }
    this.#entries = [];
    this.dispatchEvent(new Event("clear"));
  }

  close(): void {
    if (this.#closed) {
      return;
    }
    this.#entries = [];
    this.#listeners = { clear: [], print: [] };
    this.#closed = true;
  }

  addEventListener(type: "clear" | "print", listener: (event: Event) => void): void {
    if (this.#closed) {
      return;
    }
    const listeners = this.#listeners[type];
    if (!listeners) {
      throw new Error(`Event type "${type}" is not supported.`);
    }
    listeners.push(listener);
  }

  removeEventListener(type: "clear" | "print", listener: (event: Event) => void): void {
    if (this.#closed) {
      return;
    }
    const listeners = this.#listeners[type];
    if (!listeners) {
      throw new Error(`Event type "${type}" is not supported.`);
    }
    const index = listeners.indexOf(listener);
    if (index !== -1) {
      listeners.splice(index, 1);
    }
  }

  dispatchEvent(event: Event): void {
    if (this.#closed) {
      return;
    }
    if (event.type !== "clear" && event.type !== "print") {
      throw new Error(`Event type "${event.type}" is not supported.`);
    }
    for (const listener of this.#listeners[event.type]) {
      listener(event);
    }
  }

  read(): VirtualConsoleLogEntry[] {
    const entries = this.#entries;
    this.#entries = [];
    return entries;
  }

  readAsString(logLevel: VirtualConsoleLogLevel = VirtualConsoleLogLevelEnum.log): string {
    return this.read()
      .filter((entry) => entry.level >= logLevel)
      .map((entry) => stringifyVirtualConsoleEntry(entry))
      .join("");
  }

  _write(value: unknown): void {
    const message = Array.isArray(value) ? value : [value];
    this.print({
      group: null,
      level: VirtualConsoleLogLevelEnum.log,
      message,
      type: VirtualConsoleLogTypeEnum.log
    });
  }

  _clear(): void {
    this.clear();
  }
}

export class VirtualConsole {
  readonly #printer: VirtualConsolePrinter;
  readonly #counts = new Map<string, number>();
  readonly #times = new Map<string, number>();
  readonly #groups: VirtualConsoleLogGroup[] = [];
  #groupId = 0;

  constructor(printer: VirtualConsolePrinter) {
    this.#printer = printer;
  }

  assert(assertion: boolean, message?: unknown, ...args: unknown[]): void {
    if (assertion) {
      return;
    }
    this.#print(VirtualConsoleLogTypeEnum.assert, VirtualConsoleLogLevelEnum.error, [
      "Assertion failed:",
      ...(message ? [message, ...args] : args)
    ]);
  }

  clear(): void {
    this.#printer.clear();
  }

  count(label = "default"): void {
    const next = (this.#counts.get(label) ?? 0) + 1;
    this.#counts.set(label, next);
    this.#print(VirtualConsoleLogTypeEnum.count, VirtualConsoleLogLevelEnum.info, [
      `${label}: ${next}`
    ]);
  }

  countReset(label = "default"): void {
    this.#counts.delete(label);
    this.#print(VirtualConsoleLogTypeEnum.countReset, VirtualConsoleLogLevelEnum.warn, [
      `${label}: 0`
    ]);
  }

  debug(message?: unknown, ...args: unknown[]): void {
    this.#print(
      VirtualConsoleLogTypeEnum.debug,
      VirtualConsoleLogLevelEnum.log,
      messageArgs(message, args)
    );
  }

  dir(data: unknown): void {
    this.#print(VirtualConsoleLogTypeEnum.dir, VirtualConsoleLogLevelEnum.log, [data]);
  }

  dirxml(data: unknown): void {
    this.#print(VirtualConsoleLogTypeEnum.dirxml, VirtualConsoleLogLevelEnum.log, [data]);
  }

  error(message?: unknown, ...args: unknown[]): void {
    this.#print(
      VirtualConsoleLogTypeEnum.error,
      VirtualConsoleLogLevelEnum.error,
      messageArgs(message, args)
    );
  }

  exception(...args: unknown[]): void {
    this.error(...args);
  }

  group(label = "default"): void {
    this.#openGroup(label, false);
  }

  groupCollapsed(label = "default"): void {
    this.#openGroup(label, true);
  }

  groupEnd(): void {
    this.#groups.pop();
  }

  info(message?: unknown, ...args: unknown[]): void {
    this.#print(
      VirtualConsoleLogTypeEnum.info,
      VirtualConsoleLogLevelEnum.info,
      messageArgs(message, args)
    );
  }

  log(message?: unknown, ...args: unknown[]): void {
    this.#print(
      VirtualConsoleLogTypeEnum.log,
      VirtualConsoleLogLevelEnum.log,
      messageArgs(message, args)
    );
  }

  profile(): void {
    throw new Error("Method not implemented.");
  }

  profileEnd(): void {
    throw new Error("Method not implemented.");
  }

  table(data: unknown): void {
    this.#print(VirtualConsoleLogTypeEnum.table, VirtualConsoleLogLevelEnum.log, [data]);
  }

  time(label = "default"): void {
    this.#times.set(label, performance.now());
  }

  timeEnd(label = "default"): void {
    const start = this.#times.get(label);
    if (start === undefined) {
      return;
    }
    this.#print(VirtualConsoleLogTypeEnum.timeEnd, VirtualConsoleLogLevelEnum.info, [
      `${label}: ${performance.now() - start}ms - timer ended`
    ]);
  }

  timeLog(label = "default", ...args: unknown[]): void {
    const start = this.#times.get(label);
    if (start === undefined) {
      return;
    }
    this.#print(VirtualConsoleLogTypeEnum.timeLog, VirtualConsoleLogLevelEnum.info, [
      `${label}: ${performance.now() - start}ms`,
      ...args
    ]);
  }

  timeStamp(): void {
    throw new Error("Method not implemented.");
  }

  trace(message?: unknown, ...args: unknown[]): void {
    const stack = new Error("stack").stack?.replace("Error: stack", "") ?? "";
    this.#print(VirtualConsoleLogTypeEnum.trace, VirtualConsoleLogLevelEnum.log, [
      ...messageArgs(message, args),
      stack
    ]);
  }

  warn(message?: unknown, ...args: unknown[]): void {
    this.#print(
      VirtualConsoleLogTypeEnum.warn,
      VirtualConsoleLogLevelEnum.warn,
      messageArgs(message, args)
    );
  }

  #openGroup(label: string, collapsed: boolean): void {
    const group = {
      collapsed,
      id: ++this.#groupId,
      label,
      parent: this.#groups.at(-1) ?? null
    };
    this.#groups.push(group);
    this.#printer.print({
      group,
      level: VirtualConsoleLogLevelEnum.log,
      message: [label],
      type: collapsed ? VirtualConsoleLogTypeEnum.groupCollapsed : VirtualConsoleLogTypeEnum.group
    });
  }

  #print(
    type: VirtualConsoleLogEntry["type"],
    level: VirtualConsoleLogLevel,
    message: unknown[]
  ): void {
    this.#printer.print({
      group: this.#groups.at(-1) ?? null,
      level,
      message,
      type
    });
  }
}

function messageArgs(message: unknown, args: unknown[]): unknown[] {
  return message ? [message, ...args] : args;
}

function stringifyVirtualConsoleEntry(entry: VirtualConsoleLogEntry): string {
  if (isCollapsed(entry)) {
    return "";
  }
  const indent = groupIndent(entry);
  let output = indent;
  for (const part of entry.message) {
    output += output !== "" && output !== indent ? " " : "";
    if (isPlainObjectLike(part)) {
      try {
        output += JSON.stringify(part);
      } catch {
        output += new Error("Failed to JSON stringify object in log entry.").stack!.replaceAll(
          "\n    at",
          `\n    ${indent}at`
        );
      }
    } else if (isErrorLike(part)) {
      output += String(part.stack).replaceAll("\n    at", `\n    ${indent}at`);
    } else {
      output += iconForEntry(entry) + String(part);
    }
  }
  return `${output}\n`;
}

function groupIndent(entry: VirtualConsoleLogEntry): string {
  let indent = "";
  let group =
    entry.type === VirtualConsoleLogTypeEnum.group ||
    entry.type === VirtualConsoleLogTypeEnum.groupCollapsed
      ? entry.group?.parent
      : entry.group;
  while (group) {
    indent += "  ";
    group = group.parent;
  }
  return indent;
}

function isCollapsed(entry: VirtualConsoleLogEntry): boolean {
  let group =
    entry.type === VirtualConsoleLogTypeEnum.group ||
    entry.type === VirtualConsoleLogTypeEnum.groupCollapsed
      ? entry.group?.parent
      : entry.group;
  while (group) {
    if (group.collapsed) {
      return true;
    }
    group = group.parent;
  }
  return false;
}

function iconForEntry(entry: VirtualConsoleLogEntry): string {
  if (entry.type === VirtualConsoleLogTypeEnum.group) {
    return "▼ ";
  }
  if (entry.type === VirtualConsoleLogTypeEnum.groupCollapsed) {
    return "▶ ";
  }
  return "";
}

function isPlainObjectLike(value: unknown): boolean {
  return (
    typeof value === "object" &&
    (value === null || value.constructor?.name === "Object" || Array.isArray(value))
  );
}

function isErrorLike(value: unknown): value is { message: string; stack: string } {
  return typeof value === "object" && value !== null && "message" in value && "stack" in value;
}
