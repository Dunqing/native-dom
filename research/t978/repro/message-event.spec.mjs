// MessageEventInit.source with the Vitest global window, window.parent, an iframe's contentWindow, and a plain object.
import { test, expect } from 'vitest'
const tryMake = (source) => { try { new MessageEvent('message', { source }); return 'ok' } catch (e) { return String(e).slice(0, 80) } }
test('MessageEvent source', () => {
  const f = document.createElement('iframe'); document.body.append(f)
  const r = { window: tryMake(window), parent: tryMake(window.parent), self: tryMake(self), top: tryMake(window.top), iframe: tryMake(f.contentWindow), plain: tryMake({}) }
  console.log(JSON.stringify(r), window === globalThis, window.parent === window)
  expect(r.window).toBe('ok')
})
