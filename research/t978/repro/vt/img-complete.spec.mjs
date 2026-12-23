import { test } from 'vitest'
test('img.complete for an unresolvable blob: URL', async () => {
  const log = []
  const img = document.createElement('img')
  img.addEventListener('load', () => log.push(`load complete=${img.complete} naturalWidth=${img.naturalWidth}`))
  img.addEventListener('error', () => log.push(`error complete=${img.complete}`))
  img.src = 'blob:avatar-preview'
  log.push(`after src set (detached) complete=${img.complete}`)
  document.body.append(img)
  log.push(`after insert complete=${img.complete}`)
  await new Promise(r => setTimeout(r, 200))
  log.push(`after 200ms complete=${img.complete}`)
  console.log(JSON.stringify(log))
})
