module.exports.markup = `<button id=b>B</button><input id=i value="hello world"><textarea id=t>hello world</textarea>`;
module.exports.cases = [["i","none"],["i","sel05"],["t","none"],["t","sel05"]];
module.exports.prep = `(([id, mode]) => { const el = document.getElementById(id); if (mode === "sel05") el.setSelectionRange(0, 5); document.getElementById("b").focus(); })`;
module.exports.snap = `((id) => { const el = document.getElementById(id); return [document.activeElement.id, el.selectionStart, el.selectionEnd]; })`;
