import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { mount } from '../src/counter'

test('counter 6 increments', async () => {
  mount(6)
  await userEvent.click(page.getByRole('button', { name: 'inc' }))
  await expect.element(page.getByTestId('n')).toHaveTextContent('7')
})

test('layout 6', () => {
  const el = document.createElement('div')
  el.style.width = '60px'
  el.style.height = '10px'
  document.body.append(el)
  expect(el.getBoundingClientRect().width).toBe(60)
})
