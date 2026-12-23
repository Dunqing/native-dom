import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { environment: process.env.TEST_DOM ?? 'native-dom', pool: process.env.TEST_POOL ?? 'threads', include: [process.env.SPEC ?? '*.spec.mjs'] } })
