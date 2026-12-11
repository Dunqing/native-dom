// Gives each browser project its suite copy in the current native-dom install (as bench:browser
// does before a native-dom run) and copies the native-dom configs into the checkouts, without
// running anything. Run from packages/bench with tsx.
import { copyFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { linkNativeDomForSuite, projectRoot, realworldRoot } from "./src/realworld-native-dom.ts";
const projects: [string, string, string, string][] = [
  // ["vuetify", "vuetify", "packages/vuetify", "vitest.package.config.ts"],
  // ["bits-ui", "bits-ui", "tests", "vitest.package.config.ts"],
  // ["bootstrap", "bootstrap", ".", "js/tests/vitest.package.config.mts"],
  ["umbraco-ui", "umbraco-ui", ".", "vitest.package.config.ts"]
];
for (const [name, checkout, cwd, config] of projects) {
  const dir = join(realworldRoot, checkout, cwd);
  const configs = join(projectRoot, "benchmarks", "browser-mode-configs", name);
  for (const file of readdirSync(configs))
    copyFileSync(join(configs, file), join(dir, dirname(config), file));
  console.log(
    linkNativeDomForSuite(`browser-${name}`, dir, [
      "vitest",
      "@vitest/browser-playwright",
      "@vitest/browser"
    ])
  );
}
