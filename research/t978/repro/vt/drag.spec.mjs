import { test } from 'vitest'
import { fireEvent } from '@testing-library/dom'
test('drag', () => {
  const out = {}
  const data = new Map(); const types = []
  const dt = { dropEffect: 'none', effectAllowed: 'uninitialized', files: [], getData: t => data.get(t) ?? '', setData: (t, v) => { data.set(t, v); if (!types.includes(t)) types.push(t) }, setDragImage() {}, types }
  const el = document.createElement('div'); document.body.append(el)
  el.addEventListener('dragstart', e => { try { e.dataTransfer.setData('x/y', '1'); e.dataTransfer.effectAllowed = 'move'; out.startTypes = [...e.dataTransfer.types]; out.isDT = e.dataTransfer instanceof DataTransfer; out.effectAllowed = e.dataTransfer.effectAllowed } catch (err) { out.startErr = String(err) } })
  el.addEventListener('dragover', e => { try { out.overTypes = [...e.dataTransfer.types]; out.overGet = e.dataTransfer.getData('x/y'); e.dataTransfer.dropEffect = 'move'; out.dropEffect = e.dataTransfer.dropEffect } catch (err) { out.overErr = String(err) } })
  try { fireEvent.dragStart(el, { dataTransfer: dt }) } catch (e) { out.fireStartErr = String(e) }
  try { fireEvent.dragOver(el, { dataTransfer: dt }) } catch (e) { out.fireOverErr = String(e) }
  out.plainTypes = types
  try { const d = new DataTransfer(); Object.defineProperty(d, 'types', { value: types }); out.defineTypes = d.types === types } catch (e) { out.defineErr = String(e) }
  try { new DragEvent('dragover', { dataTransfer: dt }); out.ctorPlain = 'ok' } catch (e) { out.ctorPlain = String(e) }
  const own = Object.getOwnPropertyDescriptor(new DataTransfer(), 'dropEffect'); out.freshOwnDropEffect = own ? { writable: own.writable } : 'none (prototype accessor)'
  console.log(JSON.stringify(out))
})
