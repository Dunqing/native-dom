// t978 diagnostic only: report computed display "inline" as "", which is what happy-dom 21 returns
// without a style sheet. dom-accessibility-api adds a space around a child whose display isn't "inline".
const original = window.getComputedStyle.bind(window)
window.getComputedStyle = ((element: Element, pseudo?: string | null) => {
  const style = original(element, pseudo)
  return new Proxy(style, {
    get(target, key) {
      if (key === 'display') return target.display === 'inline' ? '' : target.display
      if (key === 'getPropertyValue')
        return (name: string) => {
          const v = target.getPropertyValue(name)
          return name === 'display' && v === 'inline' ? '' : v
        }
      const v = Reflect.get(target, key, target)
      return typeof v === 'function' ? v.bind(target) : v
    },
  })
}) as typeof window.getComputedStyle
