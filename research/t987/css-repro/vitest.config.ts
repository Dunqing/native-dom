import { defineConfig } from 'vitest/config'

// t987 CSS repro. MODE=native|chromium|jsdom|happy-dom, BUNDLE=1|0.
// native and chromium run Vitest browser mode; jsdom and happy-dom run in Node with test.css on (CSS=0: off).
const mode = process.env.MODE ?? 'native'
const bundle = process.env.BUNDLE === '1'
const browser = mode === 'native' || mode === 'chromium'
const plugins = mode === 'native'
  ? [(await import(process.env.ND_BROWSER_PACKAGE ?? '@native-dom/vitest/browser')).nativeDomBrowser()]
  : []
const { playwright } = browser ? await import('@vitest/browser-playwright') : { playwright: undefined }

export default defineConfig({
  ...(bundle ? { experimental: { bundledDev: true } } : {}),
  plugins,
  server: { fs: { allow: ['/'] } },
  test: {
    include: ['test/**/*.test.ts'],
    ...(browser
      ? { browser: { enabled: true, headless: true, provider: playwright!(), instances: [{ browser: 'chromium' }] } }
      : { environment: mode, css: process.env.CSS !== '0' }),
  },
})
