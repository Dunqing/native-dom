new Promise(resolve => {
  const seen = {}
  const mk = (name, css) => { const el = document.createElement('div'); el.style.cssText = css; document.body.append(el); new ResizeObserver(es => { for (const e of es) (seen[name] ||= []).push(e.borderBoxSize[0].inlineSize) }).observe(el) }
  mk('zeroWidthBox', 'width:0;height:0')
  mk('displayNone', 'display:none')
  mk('blockInBody', '')
  setTimeout(() => resolve({ innerWidth, observations: seen }), 100)
})
