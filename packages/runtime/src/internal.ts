// `@native-dom/runtime/internal`: helpers shared with native-dom's other packages and this
// repository's tooling. No compatibility guarantee: they change without notice
// (docs/design/public-api.md).
// The runtime's modules import each other in a cycle through index.ts, which has to load first.
import "./index.js";
export { checkBooleanOption, checkBrowserOption, checkOptionNames } from "./errors.js";
export { releaseControllerSignal } from "./events/abort-controller.js";
export { hostLazyGlobalNames, isUntouchedHostGlobal } from "./host-globals.js";
export { linkHostFormData } from "./platform/form-data.js";
export { inputDateIsoWeek, inputIsoWeekDate, sanitizeInputValue } from "./input-values.js";
export { prepareTesterFrame } from "./html/embedded.js";
export { enableDynamicScripts } from "./html/script-running.js";
export { releaseCompiledSelectors } from "./query-results.js";
export {
  allowTestAssignments,
  clearTestAssignments,
  installUnforgeableLocation,
  nativeDomGlobalNames,
  releaseUnforgeableLocation
} from "./register-globals.js";
export {
  getRuntimeStats,
  resetRuntimeStats,
  setRuntimeStatsEnabled,
  type RuntimeStatsSnapshot
} from "./stats.js";
export { resetWindow, type WindowPendingTasks } from "./window-reset.js";
export { trackTransferredPorts } from "./window/structured-clone.js";
/**
 * The descriptors each window defines its operations from ([Global]); a harness that
 * replaces an operation for every window (the happy-dom compatibility shim) edits this map
 * before it makes windows.
 */
export { windowOperations } from "./window/window.js";
