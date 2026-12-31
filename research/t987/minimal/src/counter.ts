import { h, render } from 'preact'
import { useState } from 'preact/hooks'

function Counter({ start }: { start: number }) {
  const [n, setN] = useState(start)
  return h('div', null, h('span', { 'data-testid': 'n' }, String(n)), h('button', { onClick: () => setN(n + 1) }, 'inc'))
}

export function mount(start = 0): HTMLElement {
  const root = document.createElement('div')
  document.body.append(root)
  render(h(Counter, { start }), root)
  return root
}
