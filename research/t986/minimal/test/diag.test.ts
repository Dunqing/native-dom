import { test } from 'vitest'
import { h } from 'preact'

test('diag', () => {
  const stack = new Error('x').stack!.split('\n').slice(1, 3).join(' | ')
  console.log(`DIAG url=${import.meta.url} preact.h=${String(h).length} rolldown=${typeof (globalThis as any).__rolldown_runtime__} stack=${stack}`)
})
