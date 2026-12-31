import { defineConfig } from 'vitest/config'
import { playwright } from '@vitest/browser-playwright'

// MODE=native|chromium, BUNDLE=1|0
const native = process.env.MODE !== 'chromium'
const bundle = process.env.BUNDLE === '1'
const plugins = native ? [(await import(process.env.ND_BROWSER_PACKAGE ?? '@native-dom/vitest/browser')).nativeDomBrowser()] : []

export default defineConfig({
  ...(bundle ? { experimental: { bundledDev: true } } : {}),
  plugins,
  server: { fs: { allow: ['/'] } },
  test: {
    include: ['test/**/*.test.ts'],
    browser: { enabled: true, headless: true, provider: playwright(), instances: [{ browser: 'chromium' }] },
  },
})
