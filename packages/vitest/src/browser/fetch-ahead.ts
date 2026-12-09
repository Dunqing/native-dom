// The setup file nativeDomBrowser() runs before its own: from here on, the worker fetches the
// test file's modules ahead of the module runner, starting with the setup files after this one
// and the test file itself (refreshWarmModulesAfterEntry(), fetchEntriesAhead()). Its own file,
// with no imports but these, so that it runs before the rest of this package's setup graph is
// fetched.
import { fileURLToPath } from "node:url";
import { fetchEntriesAhead, refreshWarmModulesAfterEntry } from "./vitest-internals.js";

refreshWarmModulesAfterEntry();
fetchEntriesAhead(fileURLToPath(import.meta.url));
