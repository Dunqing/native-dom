// Computed value of the background shorthand for an inline background color.
export async function run() {
  const d = document.createElement('div'); d.style.background = 'rgb(82, 100, 220)'; document.body.append(d)
  const c = getComputedStyle(d); return { bg: c.getPropertyValue('background'), bgc: c.backgroundColor, inline: d.style.getPropertyValue('background') }
}
