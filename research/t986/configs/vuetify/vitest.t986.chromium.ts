// t986: Vuetify's own config (run with --project browser), without the file that mocks a module,
// and with Vite's full bundle mode when T986_BUNDLE=1.
import { configDefaults, defineConfig } from 'vitest/config'
import base from './vitest.config'

const mocked = '**/VTextarea.sizer.spec.browser.tsx'

export default defineConfig(async env => {
  const config: any = await (base as any)(env)
  for (const project of config.test.projects) {
    if (project.test?.name === 'browser') {
      project.test.exclude = [...(project.test.exclude ?? configDefaults.exclude), mocked]
    }
  }
  if (process.env.T986_BUNDLE === '1') config.experimental = { ...config.experimental, bundledDev: true }
  return config
})
