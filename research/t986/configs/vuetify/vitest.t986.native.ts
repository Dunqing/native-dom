// t986: the harness's native-dom config for Vuetify, without the one file that mocks a module
// (VTextarea.sizer.spec.browser.tsx: vi.mock, which bundled mode refuses), and with Vite's full
// bundle mode when T986_BUNDLE=1.
import { configDefaults, defineConfig } from 'vitest/config'
import base from './vitest.package.config'

export const mocked = '**/VTextarea.sizer.spec.browser.tsx'

export default defineConfig(async env => {
  const config: any = await (base as any)(env)
  config.test.exclude = [...(config.test.exclude ?? configDefaults.exclude), mocked]
  if (process.env.T986_BUNDLE === '1') config.experimental = { ...config.experimental, bundledDev: true }
  return config
})
