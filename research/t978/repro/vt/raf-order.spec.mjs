// Does a requestAnimationFrame callback (and a second, nested one) run before React's
// async act() resolves? React's act resolves after a macrotask (setImmediate in Node).
import { test } from 'vitest'
import { act, render } from '@testing-library/react'
import { createElement } from 'react'
import ReactFlow, { ReactFlowProvider, useReactFlow } from 'reactflow'
globalThis.IS_REACT_ACT_ENVIRONMENT = true
test('raf vs setImmediate / act', async () => {
  const order = []
  requestAnimationFrame(() => { order.push('raf1'); requestAnimationFrame(() => order.push('raf2')) })
  setImmediate(() => order.push('setImmediate'))
  setTimeout(() => order.push('setTimeout0'), 0)
  await act(async () => {})
  order.push('act resolved')
  await new Promise(r => setTimeout(r, 50))
  console.log(JSON.stringify({ order }))
})
test('reactflow setViewport is visible right after await act()', async () => {
  let flow
  const Grab = () => { flow = useReactFlow(); return null }
  const div = document.createElement('div'); div.style.cssText = 'width:800px;height:600px'; document.body.append(div)
  render(createElement('div', { style: { width: 800, height: 600 } }, createElement(ReactFlowProvider, null, createElement(ReactFlow, { nodes: [], edges: [], defaultViewport: { x: 40, y: 60, zoom: 1.2 } }), createElement(Grab))))
  await act(async () => { flow.setViewport({ x: 0, y: 0, zoom: 0.7 }) })
  const afterAct = flow.getViewport()
  await new Promise(r => setTimeout(r, 50))
  console.log(JSON.stringify({ afterAct, after50ms: flow.getViewport() }))
})
