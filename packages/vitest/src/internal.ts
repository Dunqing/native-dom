// `@native-dom/vitest/internal`: helpers shared with native-dom's other packages and this
// repository's tooling. No compatibility guarantee: they change without notice
// (docs/design/public-api.md).
export { installWindowGlobals } from "./node/environment.js";
export {
  fileResetKey,
  registerFileReset,
  type FileReset,
  type FileResetHooks
} from "./node/file-reset.js";
export { missingYoungGenerationFlags, youngGenerationFlags } from "./node/young-generation.js";
