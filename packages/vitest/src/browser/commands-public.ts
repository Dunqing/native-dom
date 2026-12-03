// `@native-dom/vitest/browser/commands`: the commands API for browser-mode setup files. The
// plugin's own modules import ./commands.js directly; this file re-exports the part users call
// from the same module, so setup files and the plugin share one command registry.
export {
  cdpSession,
  clickAtPoint,
  hitsElement,
  NeedsBrowserError,
  nativeWindowApi,
  pointAt,
  realSetTimeout,
  registerCommands,
  resolveSelector
} from "./commands.js";
