/**
 * Oxlint JS plugin for native-dom: rules that keep test suites fast and
 * their tests meaningful.
 */

import { noConstantMirror } from "./rules/no-constant-mirror.ts";
import { noRealDelay } from "./rules/no-real-delay.ts";
import { requireBrowserReason } from "./rules/require-browser-reason.ts";
import { weakAssertionsOnly } from "./rules/weak-assertions-only.ts";

export { noConstantMirror } from "./rules/no-constant-mirror.ts";
export {
  DELAY_FUNCTION_NAMES,
  noRealDelay,
  type NoRealDelayOptions
} from "./rules/no-real-delay.ts";
export {
  BROWSER_ONLY_SIGNALS,
  BROWSER_TEST_MODULES,
  E2E_TEST_MODULES,
  requireBrowserReason,
  type RequireBrowserReasonOptions
} from "./rules/require-browser-reason.ts";
export {
  DEFAULT_ASSERT_FUNCTION_NAMES,
  weakAssertionsOnly,
  type WeakAssertionsOnlyOptions
} from "./rules/weak-assertions-only.ts";
export type { Rule } from "./shared.ts";

const plugin = {
  meta: { name: "native-dom" },
  rules: {
    "no-constant-mirror": noConstantMirror,
    "no-real-delay": noRealDelay,
    "require-browser-reason": requireBrowserReason,
    "weak-assertions-only": weakAssertionsOnly
  }
};

export default plugin;
