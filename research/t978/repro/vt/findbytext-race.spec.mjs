// A transient element is appended in one task and replaced with an equal one in the next task.
// Does @testing-library/react's findByText return the connected replacement or the removed original?
import { test } from 'vitest'
import { screen } from '@testing-library/react'
test('findByText race', async () => {
  const host = document.createElement('div'); document.body.append(host)
  setTimeout(() => {
    const a = document.createElement('div'); a.id = 'first'; a.textContent = 'Ready.'; host.append(a)
    setTimeout(() => { const b = document.createElement('div'); b.id = 'second'; b.textContent = 'Ready.'; a.replaceWith(b) }, 0)
  }, 0)
  const el = await screen.findByText('Ready.')
  console.log(JSON.stringify({ found: el.id, connected: el.isConnected }))
})
