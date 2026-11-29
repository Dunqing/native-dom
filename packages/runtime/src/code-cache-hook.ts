// dist/index.js compiles the bundled runtime with a V8 code cache (code-cache/loader.js). When
// it has no usable cache, it sets this hook to write one once the first Window exists, so the
// cache also holds the functions that building a window compiles.
const firstWindowHook = Symbol.for("native-dom.codeCache.firstWindow");
let notified = false;

export function notifyWindowCreated(): void {
  if (notified) {
    return;
  }
  notified = true;
  const host = globalThis as unknown as Record<symbol, unknown>;
  const hook = host[firstWindowHook];
  if (typeof hook === "function") {
    delete host[firstWindowHook];
    (hook as () => void)();
  }
}
