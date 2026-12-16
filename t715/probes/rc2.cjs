const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(`<input id=i value="hello world hello world" style="width:300px"><div id=n style="width:100px;height:30px">plain</div><div id=ce contenteditable style="width:300px">some editable text here</div>`);
  for (const button of ['right','middle','left']) {
    await p.evaluate(()=>{const i=document.getElementById('i');i.focus();i.setSelectionRange(0,0)});
    await p.click('#n', { button });
    console.log('plain', button, 'active=', await p.evaluate(()=>document.activeElement.id||document.activeElement.tagName));
    await p.evaluate(()=>{const i=document.getElementById('i');i.blur();i.setSelectionRange(0,0)});
    await p.click('#i', { button });
    console.log('input', button, 'active=', await p.evaluate(()=>document.activeElement.id||document.activeElement.tagName), 'sel=', await p.evaluate(()=>{const i=document.getElementById('i');return i.selectionStart+','+i.selectionEnd}));
    await p.evaluate(()=>{document.activeElement.blur();getSelection().removeAllRanges()});
    await p.click('#ce', { button });
    console.log('ce', button, 'active=', await p.evaluate(()=>document.activeElement.id||document.activeElement.tagName), 'sel=', await p.evaluate(()=>{const s=getSelection();return s.rangeCount? s.type+':'+s.anchorOffset+'-'+s.focusOffset+':"'+s.toString()+'"':'none'}));
  }
  await b.close();
})();
