'use strict';
(() => {
  const { fireEvent } = TestingLibraryDom
  const out = {}
  const data = new Map(); const types = []
  const dt = { dropEffect: 'none', effectAllowed: 'uninitialized', files: [], getData: t => data.get(t) ?? '', setData: (t, v) => { data.set(t, v); if (!types.includes(t)) types.push(t) }, setDragImage() {}, types }
  const el = document.createElement('div'); document.body.append(el)
  el.addEventListener('dragstart', e => { try { e.dataTransfer.setData('x/y', '1'); e.dataTransfer.effectAllowed = 'move'; out.startTypes = [...e.dataTransfer.types] } catch (err) { out.startErr = String(err) } })
  el.addEventListener('dragover', e => { try { out.overTypes = [...e.dataTransfer.types]; e.dataTransfer.dropEffect = 'move'; out.dropEffect = e.dataTransfer.dropEffect } catch (err) { out.overErr = String(err) } })
  try { fireEvent.dragStart(el, { dataTransfer: dt }) } catch (e) { out.fireStartErr = String(e) }
  try { fireEvent.dragOver(el, { dataTransfer: dt }) } catch (e) { out.fireOverErr = String(e) }
  try { new DragEvent('dragover', { dataTransfer: dt }); out.ctorPlain = 'ok' } catch (e) { out.ctorPlain = String(e) }
  // What testing-library does after construction, done by hand on a real DragEvent:
  try {
    const ev = new DragEvent('dragover', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'dataTransfer', { value: Object.getOwnPropertyNames(dt).reduce((acc, k) => { Object.defineProperty(acc, k, { value: dt[k] }); return acc }, new DataTransfer()) })
    const d = Object.getOwnPropertyDescriptor(ev.dataTransfer, 'dropEffect'); out.ownDropEffectWritable = d.writable
    out.protoDropEffectIsAccessor = typeof Object.getOwnPropertyDescriptor(DataTransfer.prototype, 'dropEffect').set === 'function'
    ev.dataTransfer.dropEffect = 'move'; out.manualAssign = 'ok'
  } catch (e) { out.manualAssign = String(e) }
  return out
})()
