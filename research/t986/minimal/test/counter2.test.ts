import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { mount } from '../src/counter'

test('counter 2 increments', async () => {
  mount(2)
  await userEvent.click(page.getByRole('button', { name: 'inc' }))
  await expect.element(page.getByTestId('n')).toHaveTextContent('3')
})

test('layout 2', () => {
  const el = document.createElement('div')
  el.style.width = '20px'
  el.style.height = '10px'
  document.body.append(el)
  expect(el.getBoundingClientRect().width).toBe(20)
})
