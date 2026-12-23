// MessageEventInit.source with the contentWindow of an iframe whose src is cross-origin.
import { test } from 'vitest'
test('cross-origin iframe contentWindow as MessageEvent source', () => {
  const f = document.createElement('iframe'); f.src = 'https://marketplace.example.com/plugins/x'; document.body.append(f)
  const w = f.contentWindow
  let r; try { new MessageEvent('message', { source: w }); r = 'ok' } catch (e) { r = String(e).slice(0, 120) }
  console.log(JSON.stringify({ r, type: Object.prototype.toString.call(w), isNull: w === null }))
})
