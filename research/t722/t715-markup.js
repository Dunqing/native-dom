module.exports.markup = `<style>body{margin:0} div,button,p,input{display:block;height:30px;margin:4px;width:200px}</style>
<div id=menu tabindex=-1>Menu</div><button id=b>B</button>
<div id=kept tabindex=0>Kept</div><p id=plain>Plain text</p><input id=i value="hello">
<div id=ce contenteditable>edit me here</div>`;
module.exports.setup = `(() => { window.__log = [];
for (const t of ["mousedown","mouseup","focusin","focusout","contextmenu","auxclick","click"]) document.addEventListener(t, e => __log.push(t+":"+(e.target.id||e.target.nodeName)+(e.button!==undefined&&t.startsWith("mouse")||t==="auxclick"?"/"+e.button:"")), true);
document.getElementById("kept").addEventListener("mousedown", e => e.preventDefault()); })()`;
module.exports.snap = `(() => { const s=getSelection(); const i=document.getElementById("i"); const r={log:__log.splice(0), active: document.activeElement.id||document.activeElement.nodeName, sel:[i.selectionStart,i.selectionEnd], docsel: s.rangeCount? (s.anchorNode.nodeName+":"+s.anchorOffset+"-"+s.focusOffset):"none"}; return r; })()`;
module.exports.steps = [];
for (const button of ["right","middle","back","forward"]) for (const id of ["menu","b","kept","plain","i","ce"]) module.exports.steps.push({button,id});
