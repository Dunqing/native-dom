import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { mount } from '../src/counter'

test('counter 1 increments', async () => {
  mount(1)
  await userEvent.click(page.getByRole('button', { name: 'inc' }))
  await expect.element(page.getByTestId('n')).toHaveTextContent('2')
})

test('layout 1', () => {
  const el = document.createElement('div')
  el.style.width = '10px'
  el.style.height = '10px'
  document.body.append(el)
  expect(el.getBoundingClientRect().width).toBe(10)
})
