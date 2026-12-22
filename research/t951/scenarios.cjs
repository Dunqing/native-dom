const STYLE = "@keyframes g { from { opacity: 0 } to { opacity: 0.5 } } .f { animation: g 50ms forwards } .n { animation: g 50ms } " +
  ".b::before { content: 'x'; animation: g 50ms } .nb::before { content: none } .hide { display: none } .off { animation-name: none } .inf { animation: g 1s infinite }";
module.exports = { STYLE,
  busyThenHide: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="f"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(20);
    const t = performance.now(); while (performance.now() - t < 150) {}
    el.classList.add('hide'); w.getComputedStyle(el).opacity; const l = el.getAnimations().length;
    await wait(50);
    return [l, a.playState];
  },
  pauseStale: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="inf"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(30);
    el.classList.add('hide'); w.getComputedStyle(el).opacity; el.classList.remove('hide'); w.getComputedStyle(el).opacity;
    a.pause();
    const [n] = el.getAnimations(); await wait(30);
    return [n === a, n.playState, a.playState];
  },
  hideRunningListed: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="inf"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(30);
    el.classList.add('hide'); const l = el.getAnimations().length; const s = a.playState;
    el.classList.remove('hide'); const [n] = el.getAnimations();
    return [l, s, n === a, a.playState, n.playState];
  },
  reverseDetail: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="n"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(150);
    a.reverse(); const out = [];
    for (let i = 0; i < 4; i++) { out.push([a.playState, Math.round(a.currentTime), a.playbackRate, el.getAnimations().length, w.getComputedStyle(el).opacity]); await wait(25); }
    return out;
  },
  reverseFill: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="f"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(150);
    a.reverse(); const out = [];
    for (let i = 0; i < 4; i++) { out.push([a.playState, Math.round(a.currentTime), el.getAnimations().length, w.getComputedStyle(el).opacity]); await wait(25); }
    return out;
  },
  // ended non-fill, element removed
  removed: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="n"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(150);
    const s1 = a.playState; el.remove(); d.body.offsetTop; await wait(50);
    return [s1, a.playState];
  },
  // ended non-fill ::before, content none
  pseudoGone: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="b"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations({ subtree: true }); await wait(150);
    const s1 = a.playState; el.classList.add('nb'); w.getComputedStyle(el).opacity; const s2 = a.playState; await wait(50);
    el.classList.remove('nb'); w.getComputedStyle(el).opacity; const [n] = el.getAnimations({ subtree: true });
    return [s1, s2, a.playState, n === a, n && n.playState];
  },
  // play() on an ended non-fill object
  playAfterEnd: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="n"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(150);
    const s1 = a.playState; a.play(); const s2 = a.playState; const l = el.getAnimations();
    await wait(20);
    return [s1, s2, l.length, l[0] === a, a.playState, a.currentTime > 0, w.getComputedStyle(el).opacity];
  },
  // ended non-fill, hidden without a listing in between, playState checked after a flush
  hideNoListing: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="n"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(150);
    el.classList.add('hide'); w.getComputedStyle(el).opacity;
    return [a.playState];
  },
  // running when hidden: canceled
  hideRunning: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="inf"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(30);
    el.classList.add('hide'); w.getComputedStyle(el).opacity; const s = a.playState;
    el.classList.remove('hide'); const [n] = el.getAnimations();
    return [s, n === a];
  },
  // finished then reverse() on ended non-fill
  reverseAfterEnd: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE}</style>`;
    d.body.innerHTML = '<div class="n"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(150);
    a.reverse(); const s = a.playState; const l = el.getAnimations().length;
    await wait(100);
    return [s, l, a.playState, el.getAnimations().length];
  },
  // name changed to another and back: ended non-fill
  renameOther: async (w, wait) => {
    const d = w.document; d.head.innerHTML = `<style>${STYLE} .h { animation-name: hh } @keyframes hh { to { opacity: 1 } }</style>`;
    d.body.innerHTML = '<div class="n"></div>'; const el = d.querySelector('div');
    const [a] = el.getAnimations(); await wait(150);
    el.classList.add('h'); w.getComputedStyle(el).opacity; const s = a.playState;
    return [s, el.getAnimations().map(x => x.animationName)];
  },
};
