import { BaseSequencer } from "vitest/node";
const { PROJECTS, INCLUDE, PLUGIN = "dom", QUIET, POOL = "unset", ENV, DOCBLOCK } = process.env;
const cfg = await import("@native-dom/vitest/config");
const br = await import("@native-dom/vitest/browser");
class ByName extends BaseSequencer { async sort(f) { return f.sort((a, b) => a.moduleId.localeCompare(b.moduleId)); } }
const opt = QUIET === "plugin" ? { suppressRealmWarnings: true } : {};
const plugins = PLUGIN === "dom" ? [cfg.nativeDom(opt)] : PLUGIN === "browser" ? [br.nativeDomBrowser(opt)] : [];
const test = { ...(POOL === "unset" ? {} : { isolate: false }), maxWorkers: 1, ...(POOL === "vmThreads" ? {} : { execArgv: ["--expose-gc"] }), sequence: { sequencer: ByName } };
if (DOCBLOCK) { test.include = ["g-*.test.js"]; }
if (POOL === "realm") test.pool = cfg.realmPool(QUIET === "pool" ? { suppressRealmWarnings: true } : {});
else if (POOL !== "unset") test.pool = POOL;
if (ENV) test.environment = ENV;
if (INCLUDE) test.include = INCLUDE.split(",");
if (PROJECTS === "inline-env") test.projects = [{ test: { name: "a", environment: "happy-dom", include: ["f-env*"] } }, { extends: true, test: { name: "b", include: ["f-env*"] } }];
if (PROJECTS === "inline-noenv") test.projects = [{ extends: true, test: { name: "b", include: ["f-env*"] } }];
if (PLUGIN === "browser") { const { playwright } = await import("@vitest/browser-playwright"); test.browser = { enabled: true, provider: playwright(), instances: [{ browser: "chromium" }] }; }
export default { plugins, test };
