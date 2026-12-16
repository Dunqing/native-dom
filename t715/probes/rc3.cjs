const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(`<p id=t style="width:300px">some plain text here for selection</p><p id=u>other</p><input id=i value="hello world">`);
  const sel = () => p.evaluate(()=>{const s=getSelection();return s.type+':"'+s.toString()+'"'});
  for (const button of ['right','middle','left']) {
    await p.evaluate(()=>getSelection().selectAllChildren(document.getElementById('t')));
    await p.click('#t', { button }); console.log(button, 'inside selection ->', await sel());
    await p.evaluate(()=>getSelection().selectAllChildren(document.getElementById('t')));
    await p.click('#u', { button }); console.log(button, 'outside selection ->', await sel());
    await p.evaluate(()=>{const i=document.getElementById('i');i.focus();i.select()});
    await p.click('#i', { button }); console.log(button, 'input all selected ->', await p.evaluate(()=>{const i=document.getElementById('i');return i.selectionStart+','+i.selectionEnd}));
  }
  await b.close();
})();
