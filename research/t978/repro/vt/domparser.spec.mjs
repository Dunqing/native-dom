import { test } from 'vitest'
test('domparser defaultView', () => { const d = new DOMParser().parseFromString('<button>x</button>', 'text/html'); console.log(JSON.stringify({ defaultViewIsNull: d.defaultView === null })) })
