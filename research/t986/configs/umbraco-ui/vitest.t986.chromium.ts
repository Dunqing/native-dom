// t986: umbraco-ui's own config (run with --browser=chromium), with Vite's full bundle mode when
// T986_BUNDLE=1.
import { mergeConfig } from 'vitest/config';
import base from './vite.config.ts';

// The project's library build (build.lib, rolldownOptions.external: [/^lit/, /^culori/],
// preserveModules) also shapes Vite's dev bundle: lit stays external, which Chromium can't resolve
// and native-dom loads through Node. Tests don't need it, so bundled runs drop it.
function withoutLibraryBuild(config: any) {
  return { ...config, build: undefined };
}

export default process.env.T986_BUNDLE === '1'
  ? mergeConfig(withoutLibraryBuild(base), { experimental: { bundledDev: true } })
  : base;
