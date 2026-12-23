// 40 trials started at varying points of the frame: how often does a requestAnimationFrame callback
// run before a MessageChannel task (what React's act uses to settle in browsers) and before a setTimeout(0)?
(async () => {
  const trial = () => new Promise(resolve => {
    const order = []
    requestAnimationFrame(() => order.push('raf'))
    const ch = new MessageChannel(); ch.port1.onmessage = () => order.push('message'); ch.port2.postMessage(0)
    setTimeout(() => order.push('timeout0'), 0)
    setTimeout(() => resolve(order.join('>')), 60)
  })
  const counts = {}
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, (i * 7) % 23)); const o = await trial(); counts[o] = (counts[o] || 0) + 1 }
  return counts
})()
