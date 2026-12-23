new Promise(resolve => {
  const log = []
  const img = document.createElement('img')
  img.addEventListener('load', () => log.push(`load complete=${img.complete} naturalWidth=${img.naturalWidth}`))
  img.addEventListener('error', () => log.push(`error complete=${img.complete}`))
  img.src = 'blob:avatar-preview'
  log.push(`after src set (detached) complete=${img.complete}`)
  document.body.append(img)
  log.push(`after insert complete=${img.complete}`)
  // also a real but unloaded blob URL
  const img2 = document.createElement('img'); img2.src = URL.createObjectURL(new Blob(['static-avatar'], { type: 'image/png' })); document.body.append(img2)
  log.push(`real blob (invalid png) after insert complete=${img2.complete}`)
  img2.addEventListener('error', () => log.push(`real blob error complete=${img2.complete}`))
  setTimeout(() => { log.push(`after 200ms complete=${img.complete}`); resolve(log) }, 200)
})
