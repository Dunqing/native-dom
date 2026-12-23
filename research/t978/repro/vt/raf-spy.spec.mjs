import { test, vi } from 'vitest'
test('raf spy', () => {
  const out = { windowIsGlobal: window === globalThis }
  const q = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { q.push(cb); return 1 })
  requestAnimationFrame(() => {})
  out.bareCallQueued = q.length
  out.sameFn = globalThis.requestAnimationFrame === window.requestAnimationFrame
  const d = document.createElement('div'); document.body.append(d)
  let w = ''
  const orig = d.style
  try {
    Object.defineProperty(d, 'style', { configurable: true, value: new Proxy(orig, { set(t, p, v) { if (p === 'width') w = String(v); return Reflect.set(t, p, v) }, get(t, p) { if (p === 'width') return w; const r = Reflect.get(t, p); return typeof r === 'function' ? r.bind(t) : r } }) })
    d.style.width = '720px'; out.styleProxyWrite = w; out.inline = d.getAttribute('style')
  } catch (e) { out.styleErr = String(e) }
  console.log(JSON.stringify(out))
})
