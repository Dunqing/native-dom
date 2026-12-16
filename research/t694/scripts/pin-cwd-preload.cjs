// Research only (t694): keeps graceful-fs's polyfills.js, evaluated again in
// every realm, from chaining each realm's process.cwd and process.chdir
// wrappers to the previous realm's. That chain keeps every finished realm
// alive until the fork exits (TanStack React Query: jest's expect ->
// jest-message-util -> graceful-fs). Not a fix: it changes what code observes
// when it assigns these properties.
//  - cwd: reads always return Node's function; assignments are ignored.
//  - chdir: reads return a trampoline to the latest assigned function, except
//    the first read after an assignment, which returns the assigned function
//    (graceful-fs then calls Object.setPrototypeOf(process.chdir, chdir)).
if (/vitest\/dist\/workers\//.test(process.argv[1] ?? "")) {
  const cwd = process.cwd;
  Object.defineProperty(process, "cwd", { get: () => cwd, set() {}, configurable: true });
  let current = process.chdir;
  let justSet;
  const trampoline = function chdir(directory) { return current.call(this, directory); };
  Object.defineProperty(process, "chdir", {
    get() {
      const value = justSet ?? trampoline;
      justSet = undefined;
      return value;
    },
    set(value) { current = justSet = value; },
    configurable: true
  });
}
