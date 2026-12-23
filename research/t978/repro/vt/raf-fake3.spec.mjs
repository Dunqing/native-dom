import { test, vi } from 'vitest'
const desc = () => { const d = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'); return d ? Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'function' ? (vi.isMockFunction(v) ? 'mock' : 'fn') : v])) : null }
test('descriptor trail', () => {
  const out = { before: desc() }
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
  out.afterSpy = desc()
  vi.useFakeTimers()
  out.afterFake = desc(); out.getterValueIsMock = vi.isMockFunction(globalThis.requestAnimationFrame)
  console.log(JSON.stringify(out))
  vi.useRealTimers()
})
