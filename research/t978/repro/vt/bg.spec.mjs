import { test } from 'vitest'
test('bg', () => { const d = document.createElement('div'); d.style.background = 'rgb(82, 100, 220)'; document.body.append(d)
  const c = getComputedStyle(d); console.log(JSON.stringify({ bg: c.getPropertyValue('background'), bgc: c.backgroundColor, inline: d.style.getPropertyValue('background') })) })
