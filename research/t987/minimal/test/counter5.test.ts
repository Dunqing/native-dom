import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { mount } from '../src/counter'

test('counter 5 increments', async () => {
  mount(5)
  await userEvent.click(page.getByRole('button', { name: 'inc' }))
  await expect.element(page.getByTestId('n')).toHaveTextContent('6')
})

test('layout 5', () => {
  const el = document.createElement('div')
  el.style.width = '50px'
  el.style.height = '10px'
  document.body.append(el)
  expect(el.getBoundingClientRect().width).toBe(50)
})
