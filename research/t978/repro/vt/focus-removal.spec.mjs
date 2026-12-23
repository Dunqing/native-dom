import { test } from 'vitest'
test('focused element removal', async () => {
  const log = []
  const b = document.createElement('button'); b.textContent = 'x'; document.body.append(b); b.focus()
  for (const t of ['blur', 'focusout']) b.addEventListener(t, e => log.push(`${t} sync relatedTarget=${e.relatedTarget} active=${document.activeElement.tagName} connected=${b.isConnected}`))
  b.remove(); log.push(`after remove active=${document.activeElement.tagName}`)
  queueMicrotask(() => log.push('microtask'))
  await new Promise(r => setTimeout(r, 50))
  console.log(JSON.stringify(log))
})
