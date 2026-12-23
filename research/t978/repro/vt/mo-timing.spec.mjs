import { test } from 'vitest'
test('when does a MutationObserver callback run relative to tasks', async () => {
  const order = []
  const host = document.createElement('div'); document.body.append(host)
  new MutationObserver(() => order.push('MO callback')).observe(host, { childList: true })
  setTimeout(() => order.push('setTimeout0 (queued before mutation)'), 0)
  host.append(document.createElement('span'))
  Promise.resolve().then(() => order.push('promise microtask (queued after mutation)'))
  setTimeout(() => order.push('setTimeout0 (queued after mutation)'), 0)
  order.push('sync end')
  await new Promise(r => setTimeout(r, 30))
  console.log(JSON.stringify(order))
})
