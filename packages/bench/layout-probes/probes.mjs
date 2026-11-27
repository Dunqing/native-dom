// Geometry probes: small pages whose element boxes are compared between Chromium and
// native-dom's layout. Each probe is a style sheet and body markup; every element in
// the body (and the body itself) is measured with getBoundingClientRect().
const base = "body { font-family: Arial; }";

export const probes = [
  // Block layout
  {
    name: "block-margins",
    css: `${base} .a { margin: 10px 20px; padding: 5px; border: 2px solid; height: 30px; }`,
    html: `<div class=a></div><div class=a style="margin-top: 30px"></div><div style="height: 12px"></div>`
  },
  {
    name: "block-box-sizing",
    css: `${base} div { border: 3px solid; padding: 7px; }`,
    html: `<div style="width: 200px; height: 50px"></div><div style="width: 200px; height: 50px; box-sizing: border-box"></div><div style="width: 50%"></div>`
  },
  {
    name: "block-auto-margins",
    css: `${base} div { height: 20px; }`,
    html: `<div style="width: 300px; margin: 0 auto"></div><div style="width: 300px; margin-left: auto"></div><div style="max-width: 400px; min-width: 100px; margin: 5px auto"></div>`
  },
  {
    name: "margin-collapse",
    css: `${base} section { margin: 20px 0; } p { margin: 16px 0; height: 10px; }`,
    html: `<section><p></p><p></p></section><section><div></div></section><section style="padding-top: 1px"><p></p></section>`
  },
  {
    name: "min-max",
    css: `${base} div { background: red; }`,
    html: `<div style="width: 50%; min-width: 600px; height: 10px"></div><div style="max-height: 20px; height: 100px"></div><div style="min-height: 40px"></div><div style="width: 2000px; max-width: 100%; height: 5px"></div>`
  },
  {
    name: "percent-heights",
    css: `${base} .outer { height: 200px; } .inner { height: 50%; } .auto .inner { height: 50%; }`,
    html: `<div class=outer><div class=inner></div></div><div class=auto><div class=inner></div></div>`
  },
  // calc()
  {
    name: "calc",
    css: `${base} div { height: 10px; }`,
    html: `<div style="width: calc(100% - 40px)"></div><div style="width: calc(50% + 15px); margin-left: calc(10px + 2%)"></div><div style="padding: calc(1em + 2px); height: calc(3 * 10px)"></div><div style="width: calc((100% - 20px) / 3)"></div>`
  },
  // Text and inline layout
  {
    name: "text-paragraph",
    css: `${base} p { width: 300px; font-size: 16px; }`,
    html: `<p>The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs.</p><p style="font-size: 14px; line-height: 1.5">How vexingly quick daft zebras jump! Sphinx of black quartz, judge my vow.</p>`
  },
  {
    name: "text-sizes",
    css: `${base}`,
    html: `<div style="font-size: 12px">small text</div><div style="font-size: 20px">larger text</div><div style="font-size: 32px; line-height: 40px">Heading</div><h1>Title</h1><h2>Subtitle</h2><p>Paragraph</p>`
  },
  {
    name: "spans",
    css: `${base} .p { padding: 4px 8px; border: 1px solid; }`,
    html: `<div>Some <span>inline</span> text with a <span class=p>padded</span> span and <b>bold words</b>.</div><div style="width: 150px">A <span id=wrap>span that wraps across several lines</span> here.</div>`
  },
  {
    name: "inline-block",
    css: `${base} .ib { display: inline-block; width: 50px; height: 30px; margin: 4px; }`,
    html: `<div>text <span class=ib></span><span class=ib></span> more</div><div><span class=ib style="vertical-align: middle"></span>middle</div><div><button>Click</button> <button>OK</button></div>`
  },
  {
    name: "text-align",
    css: `${base} div { width: 400px; }`,
    html: `<div style="text-align: center">centered</div><div style="text-align: right">right <span>aligned</span></div><div style="text-align: center"><span style="display: inline-block; width: 100px; height: 10px"></span></div>`
  },
  {
    name: "white-space",
    css: `${base} div { width: 120px; }`,
    html: `<div style="white-space: nowrap">no wrapping in this long line of text</div><div style="white-space: pre">line one\nline   two</div><div>averyveryverylongwordthatoverflows next</div><div>a<br>b<br><br>c</div>`
  },
  {
    name: "line-height",
    css: `${base}`,
    html: `<div style="line-height: 30px">one</div><div style="line-height: 2">two</div><div style="line-height: 1">three</div><div style="font-size: 13px; line-height: 20px">four<br>five</div>`
  },
  {
    name: "default-font",
    css: `p { width: 250px; }`,
    html: `<p>Default font: the quick brown fox jumps over the lazy dog again and again.</p><div>plain</div>`
  },
  // Flexbox
  {
    name: "flex-row",
    css: `${base} .row { display: flex; gap: 10px; padding: 5px; } .row > div { height: 20px; }`,
    html: `<div class=row><div style="flex: 1"></div><div style="flex: 2"></div><div style="width: 100px"></div></div><div class=row style="justify-content: space-between"><div style="width: 50px"></div><div style="width: 60px"></div><div style="width: 70px"></div></div>`
  },
  {
    name: "flex-column",
    css: `${base} .col { display: flex; flex-direction: column; height: 300px; align-items: center; }`,
    html: `<div class=col><div style="width: 100px; height: 40px"></div><div style="flex: 1; width: 50%"></div><div style="height: 20px; align-self: stretch"></div></div>`
  },
  {
    name: "flex-wrap",
    css: `${base} .w { display: flex; flex-wrap: wrap; width: 330px; gap: 8px; } .w > div { width: 100px; height: 30px; }`,
    html: `<div class=w><div></div><div></div><div></div><div></div><div></div></div>`
  },
  {
    name: "flex-text",
    css: `${base} .bar { display: flex; align-items: center; height: 48px; padding: 0 16px; } .sp { flex: 1; }`,
    html: `<div class=bar><span>Title</span><div class=sp></div><button>Save</button><a href="#">Link</a></div><div style="display: flex"><div>auto sized text item</div><div style="flex: 1; min-width: 0">grows</div></div>`
  },
  {
    name: "flex-shrink",
    css: `${base} .r { display: flex; width: 300px; } .r > div { height: 10px; }`,
    html: `<div class=r><div style="width: 200px"></div><div style="width: 200px; flex-shrink: 2"></div></div><div class=r><div style="flex: 0 0 120px"></div><div style="flex: 1 1 0"></div><div style="flex: 1 1 0"></div></div>`
  },
  // Grid
  {
    name: "grid-columns",
    css: `${base} .g { display: grid; grid-template-columns: 100px 1fr 2fr; gap: 10px 20px; width: 600px; } .g > div { height: 25px; }`,
    html: `<div class=g><div></div><div></div><div></div><div></div><div style="grid-column: span 2"></div></div>`
  },
  {
    name: "grid-repeat",
    css: `${base} .g { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 4px; } .g > div { height: 20px; }`,
    html: `<div class=g><div></div><div></div><div></div><div></div><div></div><div></div><div></div></div>`
  },
  {
    name: "grid-areas",
    css: `${base} .g { display: grid; grid-template: "h h" 50px "s m" 200px "f f" 30px / 150px 1fr; }`,
    html: `<div class=g><header style="grid-area: h"></header><aside style="grid-area: s"></aside><main style="grid-area: m"></main><footer style="grid-area: f"></footer></div>`
  },
  // Positioning
  {
    name: "relative",
    css: `${base} div { height: 20px; width: 100px; }`,
    html: `<div style="position: relative; top: 10px; left: 20px"></div><div style="position: relative; bottom: 5px; right: 5px"></div>`
  },
  {
    name: "absolute",
    css: `${base} .cb { position: relative; margin: 40px; width: 400px; height: 300px; border: 5px solid; padding: 10px; }`,
    html: `<div class=cb><div><div style="position: absolute; top: 0; left: 0; width: 50px; height: 50px"></div><div style="position: absolute; right: 10px; bottom: 10px; width: 20%; height: 10%"></div><div style="position: absolute; inset: 20px"></div></div></div>`
  },
  {
    name: "absolute-static",
    css: `${base} .cb { position: relative; padding: 20px; }`,
    html: `<div class=cb><p>text before</p><div style="position: absolute; width: 30px; height: 30px"></div><p>text after</p></div>`
  },
  {
    name: "absolute-shrink",
    css: `${base} .cb { position: relative; width: 500px; height: 100px; }`,
    html: `<div class=cb><div style="position: absolute; top: 10px; left: 10px; padding: 4px">shrink to fit text</div><div style="position: absolute; top: 40px; left: 50%; transform: translateX(-50%)">centered</div></div>`
  },
  {
    name: "fixed",
    css: `${base}`,
    html: `<div style="position: relative; margin: 50px; transform: none"><div style="position: fixed; top: 0; right: 0; width: 100px; height: 40px"></div></div><div style="position: fixed; inset: 0; display: flex; align-items: center; justify-content: center"><div style="width: 300px; height: 200px"></div></div>`
  },
  {
    name: "menu-below-activator",
    css: `${base} .wrap { position: relative; display: inline-block; margin: 30px; } .menu { position: absolute; top: 100%; left: 0; min-width: 160px; padding: 8px 0; } .item { padding: 6px 16px; }`,
    html: `<div class=wrap><button>Open menu</button><div class=menu><div class=item>First</div><div class=item>Second item</div></div></div>`
  },
  // Replaced elements and form controls
  {
    name: "replaced",
    css: `${base}`,
    html: `<img width=120 height=80><svg width=24 height=24></svg><canvas></canvas><div><img style="width: 50px; height: 50px; display: block"></div><svg style="width: 1em; height: 1em; font-size: 20px"></svg>`
  },
  {
    name: "form-controls",
    css: `${base}`,
    html: `<div><input></div><div><input type=checkbox><label>Check</label></div><div><button>Button</button></div><div><select><option>One</option><option>Longer option</option></select></div><div><textarea></textarea></div>`
  },
  {
    name: "styled-inputs",
    css: `${base} input, button { box-sizing: border-box; border: 1px solid #ccc; padding: 8px 12px; font: 14px Arial; }`,
    html: `<input style="width: 200px"><button>Submit</button><div><input style="width: 100%"></div>`
  },
  // Lists and tables
  {
    name: "lists",
    css: `${base}`,
    html: `<ul><li>One</li><li>Two</li><li>Three</li></ul><ol style="padding-left: 20px"><li>First</li></ol>`
  },
  {
    name: "table",
    css: `${base} td { padding: 4px; }`,
    html: `<table><tr><td>a</td><td>bbbb</td></tr><tr><td>cc</td><td>d</td></tr></table>`
  },
  // Overflow and scroll sizes
  {
    name: "overflow",
    css: `${base} .s { height: 100px; overflow: auto; } .s div { height: 40px; }`,
    html: `<div class=s><div></div><div></div><div></div><div></div></div><div style="overflow: hidden; height: 50px"><div style="height: 200px"></div></div>`
  },
  // Component-like
  {
    name: "card",
    css: `${base} .card { width: 320px; border-radius: 8px; border: 1px solid #ddd; margin: 16px; } .title { font-size: 20px; padding: 16px 16px 8px; } .text { padding: 0 16px 16px; font-size: 14px; line-height: 20px; } .actions { display: flex; justify-content: flex-end; gap: 8px; padding: 8px; }`,
    html: `<div class=card><div class=title>Card title</div><div class=text>Supporting text for the card that wraps over a couple of lines of copy.</div><div class=actions><button>Cancel</button><button>OK</button></div></div>`
  },
  {
    name: "toolbar",
    css: `${base} .tb { display: flex; align-items: center; height: 64px; padding: 0 16px; gap: 12px; } .icon { width: 24px; height: 24px; display: inline-flex; } .t { flex: 1 1 auto; font-size: 20px; white-space: nowrap; overflow: hidden; }`,
    html: `<header class=tb><span class=icon><svg width=24 height=24></svg></span><div class=t>Application</div><span class=icon></span><span class=icon></span></header>`
  },
  {
    name: "list-items",
    css: `${base} .li { display: flex; align-items: center; min-height: 48px; padding: 4px 16px; } .av { width: 40px; height: 40px; margin-right: 16px; flex: none; } .c { flex: 1; } .t { font-size: 16px; } .s { font-size: 14px; }`,
    html: `<div class=li><div class=av></div><div class=c><div class=t>Primary text</div><div class=s>Secondary text</div></div></div><div class=li><div class=av></div><div class=c><div class=t>Another</div></div></div>`
  },
  {
    name: "dialog",
    css: `${base} .overlay { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; } .dlg { width: 400px; max-width: calc(100% - 48px); padding: 24px; } .dlg h2 { margin: 0 0 16px; }`,
    html: `<div class=overlay><div class=dlg><h2>Dialog</h2><p>Are you sure you want to continue?</p><div style="display: flex; justify-content: flex-end; gap: 8px"><button>No</button><button>Yes</button></div></div></div>`
  },
  {
    name: "tabs",
    css: `${base} .tabs { display: flex; border-bottom: 1px solid; } .tab { padding: 12px 16px; font-size: 14px; text-transform: uppercase; } .panel { padding: 16px; }`,
    html: `<div class=tabs><div class=tab>Overview</div><div class=tab>Settings</div><div class=tab>Billing</div></div><div class=panel>Panel content</div>`
  },
  {
    name: "cols-12",
    css: `${base} .row { display: flex; flex-wrap: wrap; margin: 0 -12px; } .col { padding: 12px; box-sizing: border-box; } .c4 { flex: 0 0 33.3333%; max-width: 33.3333%; } .c6 { flex: 0 0 50%; max-width: 50%; } .c12 { flex: 0 0 100%; } .col > div { height: 20px; }`,
    html: `<div style="padding: 0 12px"><div class=row><div class="col c4"><div></div></div><div class="col c4"><div></div></div><div class="col c4"><div></div></div><div class="col c6"><div></div></div><div class="col c6"><div></div></div><div class="col c12"><div></div></div></div></div>`
  },
  {
    name: "chips",
    css: `${base} .chip { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: 16px; margin: 4px; font-size: 14px; }`,
    html: `<div style="width: 300px"><span class=chip>Alpha</span><span class=chip>Beta</span><span class=chip>Gamma delta</span><span class=chip>Epsilon</span></div>`
  },
  {
    name: "min-content-rows",
    css: `${base} .g { display: grid; grid-auto-rows: min-content; grid-template-columns: minmax(0, 1fr); width: 328px; } .b { display: flex; flex-flow: column wrap; justify-content: center; overflow: hidden; }`,
    html: `<div class=g><div style="height: 40px"></div><div class=b><div style="height: 56px; width: 300px"></div><div style="height: 316px; width: 304px"></div></div></div>`
  },
  {
    name: "display-contents",
    css: `${base} .f { display: flex; gap: 5px; } .f div { width: 40px; height: 10px; }`,
    html: `<div class=f><div></div><span style="display: contents"><div></div><div></div></span></div>`
  }
];
