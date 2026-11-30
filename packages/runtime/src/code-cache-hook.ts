// dist/index.js compiles the bundled runtime with a V8 code cache (code-cache/loader.js). When
// it has no usable cache, it sets these hooks to write one once the first Window exists, so the
// cache also holds the functions that building a window compiles, and again when a window
// closes, so it also holds the functions the DOM calls of a test file compiled. A process
// that read a usable cache sets neither.
const firstWindowHook = Symbol.for("native-dom.codeCache.firstWindow");
const windowClosedHook = Symbol.for("native-dom.codeCache.windowClosed");
let notified = false;

export function notifyWindowCreated(): void {
  if (notified) {
    return;
  }
  notified = true;
  runHook(firstWindowHook);
}

export function notifyWindowClosed(): void {
  runHook(windowClosedHook);
}

function runHook(key: symbol): void {
  const host = globalThis as unknown as Record<symbol, unknown>;
  const hook = host[key];
  if (typeof hook === "function") {
    delete host[key];
    (hook as () => void)();
  }
}
