import { expect, test } from 'vitest'
import '../src/style.css'

test('imported CSS applies', () => {
  const el = document.createElement('div')
  el.className = 'box'
  document.body.append(el)
  expect(getComputedStyle(el).color).toBe('rgb(255, 0, 0)')
})
