// Like vitest.config.mjs, with native-dom's realmPool() when TEST_POOL=realm.
import { defineConfig } from 'vitest/config'
const realm = process.env.TEST_POOL === 'realm' ? (await import('@native-dom/vitest/config')).realmPool : undefined
export default defineConfig({ test: { environment: process.env.TEST_DOM ?? 'native-dom', pool: realm ? realm() : (process.env.TEST_POOL ?? 'threads'), include: [process.env.SPEC ?? '*.spec.mjs'] } })
