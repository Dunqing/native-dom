import { test, vi } from 'vitest'
test('raf spy + fake timers', () => {
  const q = []
  const before = Object.getOwnPropertyDescriptor(window, 'requestAnimationFrame')
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { q.push(cb); return 1 })
  vi.useFakeTimers()
  const fakedRaf = !vi.isMockFunction(globalThis.requestAnimationFrame)
  requestAnimationFrame(() => {})
  console.log(JSON.stringify({ ownBefore: before ? Object.keys(before) : 'none (inherited)', protoHas: 'requestAnimationFrame' in Object.getPrototypeOf(window), fakeTimersReplacedSpy: fakedRaf, spyQueued: q.length }))
  vi.useRealTimers()
})
