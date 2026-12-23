import { test, vi } from 'vitest'
test('does vi.useFakeTimers fake requestAnimationFrame', () => {
  const real = globalThis.requestAnimationFrame
  vi.useFakeTimers()
  let ran = false
  requestAnimationFrame(() => { ran = true })
  const replaced = globalThis.requestAnimationFrame !== real
  vi.advanceTimersByTime(20)
  console.log(JSON.stringify({ rafReplacedByFakeTimers: replaced, ranAfterAdvance20ms: ran }))
  vi.useRealTimers()
})
