import { test } from 'vitest'
test('initial ResizeObserver observation of a container', async () => {
  const el = document.createElement('div'); document.body.append(el)
  const seen = []
  new ResizeObserver(entries => { for (const e of entries) seen.push(e.borderBoxSize[0].inlineSize) }).observe(el)
  await new Promise(r => setTimeout(r, 50))
  console.log(JSON.stringify({ observations: seen }))
})
