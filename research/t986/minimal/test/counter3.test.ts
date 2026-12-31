import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { mount } from '../src/counter'

test('counter 3 increments', async () => {
  mount(3)
  await userEvent.click(page.getByRole('button', { name: 'inc' }))
  await expect.element(page.getByTestId('n')).toHaveTextContent('4')
})

test('layout 3', () => {
  const el = document.createElement('div')
  el.style.width = '30px'
  el.style.height = '10px'
  document.body.append(el)
  expect(el.getBoundingClientRect().width).toBe(30)
})
