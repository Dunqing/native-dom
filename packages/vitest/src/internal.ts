// `@native-dom/vitest/internal`: helpers shared with native-dom's other packages and this
// repository's tooling. No compatibility guarantee: they change without notice
// (docs/design/public-api.md).
export { installWindowGlobals } from "./environment.js";
export {
  fileResetKey,
  registerFileReset,
  type FileReset,
  type FileResetHooks
} from "./file-reset.js";
export { missingYoungGenerationFlags, youngGenerationFlags } from "./young-generation.js";
