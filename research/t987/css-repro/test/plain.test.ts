import { expect, test } from 'vitest'

test('no CSS import', () => {
  expect(document.createElement('div').tagName).toBe('DIV')
})
