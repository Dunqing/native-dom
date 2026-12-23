// defaultView of a DOMParser document (Testing Library's within() needs a window).
export async function run() { const d = new DOMParser().parseFromString('<button type="button">x</button>', 'text/html'); return { defaultViewIsNull: d.defaultView === null } }
