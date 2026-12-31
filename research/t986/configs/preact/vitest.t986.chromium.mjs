// t986: Preact's own config (run with --project "1 (chromium)"), with Vite's full bundle mode
// when T986_BUNDLE=1.
import { mergeConfig } from 'vitest/config';
import base from './vitest.config.mjs';

// Preact's rename-mangle-properties plugin Babel-parses every id containing "src" or "test",
// which with bundling includes Vitest's __vitest_orchestrator__.html (Chromium mode). Skip HTML.
function skipHtml(config) {
	for (const plugin of config.plugins ?? []) {
		if (plugin?.name === 'rename-mangle-properties') {
			const transform = plugin.transform;
			plugin.transform = function (code, id) {
				return /\.html($|\?)/.test(id) ? null : transform.call(this, code, id);
			};
		}
	}
	return config;
}

export default process.env.T986_BUNDLE === '1'
	? mergeConfig(skipHtml(base), { experimental: { bundledDev: true } })
	: skipHtml(base);
