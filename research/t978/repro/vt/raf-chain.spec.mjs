import { test } from 'vitest'
test('rAF chain vs setTimeout(0)', async () => {
  const order = []; const t0 = performance.now()
  let n = 0
  const frame = () => { order.push(`raf${++n}@${(performance.now() - t0).toFixed(1)}`); if (n < 6) requestAnimationFrame(frame) }
  requestAnimationFrame(frame)
  setTimeout(() => order.push(`timeout0@${(performance.now() - t0).toFixed(1)}`), 0)
  await new Promise(r => setTimeout(r, 120))
  console.log(JSON.stringify(order))
})
