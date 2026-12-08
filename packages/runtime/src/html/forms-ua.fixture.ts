// The t251 audit's form-state probe lists (research/audit/2026-12-03-t251/forms-ua on the
// research branch: pseudo-static.mjs, 481 elements; validity-static.mjs, 341 controls), for
// forms-ua.test.ts. Each element is tagged with its markup as data-k. probeFormStates
// reads, per element, the pseudo-classes its stylesheet state matches (custom properties
// set by `:p` rules), those matches() reports, and the runtime properties (checked,
// selected, willValidate, validity, value). forms-ua.chromium.json holds Chromium 158's
// answers to the same probe (stylesheet and matches() agree there).
/* eslint-disable */

const pseudoTypes =
  "hidden text search tel url email password date month week time datetime-local number range color checkbox radio file submit image reset button bogus".split(
    " "
  );
const pseudoElements: string[] = [];
const addPseudo = (html: string) => pseudoElements.push(html);
for (const t of pseudoTypes) {
  addPseudo(`<input type=${t}>`);
  addPseudo(`<input type=${t} required>`);
  addPseudo(`<input type=${t} disabled>`);
  addPseudo(`<input type=${t} readonly>`);
  addPseudo(`<input type=${t} readonly required>`);
  addPseudo(`<input type=${t} checked>`);
  addPseudo(`<input type=${t} placeholder="p">`);
  addPseudo(`<input type=${t} placeholder="">`);
  addPseudo(`<input type=${t} placeholder="p" value="v">`);
  addPseudo(`<input type=${t} value="abc" min=1 max=5>`);
  addPseudo(`<input type=${t} min=1 max=5>`);
  addPseudo(`<input type=${t} value="abc" pattern="[0-9]+" minlength=5 maxlength=1>`);
}
[
  `<input>`,
  `<input type=TEXT>`,
  `<input type=" text">`,
  `<input type=CheckBox checked>`,
  `<textarea></textarea>`,
  `<textarea required></textarea>`,
  `<textarea required>x</textarea>`,
  `<textarea readonly required></textarea>`,
  `<textarea disabled required></textarea>`,
  `<textarea placeholder=p></textarea>`,
  `<textarea placeholder=""></textarea>`,
  `<textarea placeholder=p>x</textarea>`,
  `<textarea placeholder=p>\n</textarea>`,
  `<textarea minlength=5>ab</textarea>`,
  `<select></select>`,
  `<select required></select>`,
  `<select required><option value="">p</option></select>`,
  `<select required><option value="">p</option><option selected>x</option></select>`,
  `<select required><option>p</option></select>`,
  `<select required multiple><option>p</option></select>`,
  `<select required multiple><option selected>p</option></select>`,
  `<select required size=2><option value="">p</option></select>`,
  `<select required><optgroup><option value="">p</option></optgroup></select>`,
  `<select required disabled></select>`,
  `<select readonly required></select>`,
  `<select required><option value="" disabled>p</option><option value="">q</option></select>`,
  `<button></button>`,
  `<button type=submit></button>`,
  `<button type=reset></button>`,
  `<button type=button></button>`,
  `<button type=bogus></button>`,
  `<button disabled></button>`,
  `<button readonly></button>`,
  `<button type=BUTTON></button>`,
  `<output></output>`,
  `<object></object>`,
  `<fieldset></fieldset>`,
  `<fieldset disabled></fieldset>`,
  `<label></label>`,
  `<legend></legend>`,
  `<form></form>`,
  `<datalist></datalist>`,
  `<meter></meter>`,
  `<progress></progress>`,
  `<progress value=0.5></progress>`,
  `<progress value=abc></progress>`,
  `<option></option>`,
  `<option selected></option>`,
  `<option disabled></option>`,
  `<optgroup></optgroup>`,
  `<optgroup disabled></optgroup>`,
  `<a></a>`,
  `<a href></a>`,
  `<a href="#x"></a>`,
  `<area href="#x">`,
  `<link href="#x">`,
  `<div></div>`,
  `<div contenteditable></div>`,
  `<div contenteditable=false></div>`,
  `<div contenteditable=plaintext-only></div>`,
  `<div contenteditable=bogus></div>`,
  `<span disabled required readonly checked></span>`,
  `<details></details>`,
  `<details open></details>`,
  `<dialog></dialog>`,
  `<dialog open></dialog>`,
  `<div popover></div>`,
  `<x-undefined></x-undefined>`,
  `<div is=x-undefined></div>`,
  `<img>`,
  `<video></video>`,
  `<audio></audio>`,
  `<summary></summary>`
].forEach(addPseudo);
const key = (h: string) => h.replace(/"/g, "'").replace(/\n/g, "\\n");
const tagged = (h: string) => h.replace(/^<([a-z0-9-]+)/i, (m) => `${m} data-k="${key(h)}"`);
const pseudoExtra = `
<select><option data-k="select>option (first, implicit)">a</option><option data-k="select>option 2">b</option></select>
<select><option data-k="select>option[selected] 1" selected>a</option><option data-k="select>option[selected] 2" selected>b</option></select>
<select multiple><option data-k="multiple>option">a</option><option data-k="multiple>option[selected]" selected>b</option><option data-k="multiple>option[selected] 2" selected>c</option></select>
<select size=3><option data-k="size3>option">a</option></select>
<select disabled><option data-k="select[disabled]>option">a</option><optgroup data-k="select[disabled]>optgroup"><option data-k="select[disabled]>optgroup>option">b</option></optgroup></select>
<select><optgroup disabled><option data-k="optgroup[disabled]>option">a</option></optgroup><option data-k="disabled first -> second selected?" >b</option></select>
<select><option disabled data-k="first disabled option">a</option><option data-k="second option after disabled">b</option></select>
<select><div><option data-k="select>div>option">a</option></div></select>
<datalist><option data-k="datalist>option">a</option><option selected data-k="datalist>option[selected]">a</option></datalist>
<datalist><input required data-k="datalist input[required]"><select required data-k="datalist select[required]"></select></datalist>
<fieldset disabled data-k="fieldset[disabled] outer"><legend><input data-k="first legend>input"><fieldset data-k="first legend>fieldset"><input data-k="first legend>fieldset>input"></fieldset></legend><legend><input data-k="second legend>input"></legend><input data-k="disabled fieldset>input"><button data-k="disabled fieldset>button"></button><select data-k="disabled fieldset>select"><option data-k="disabled fieldset>select>option"></option></select><textarea data-k="disabled fieldset>textarea"></textarea><fieldset data-k="disabled fieldset>fieldset"></fieldset><div contenteditable data-k="disabled fieldset>[contenteditable]"></div><a href="#" data-k="disabled fieldset>a"></a><output data-k="disabled fieldset>output"></output><object data-k="disabled fieldset>object"></object><label data-k="disabled fieldset>label"></label></fieldset>
<fieldset disabled><div><legend><input data-k="non-child legend>input"></legend></div></fieldset>
<fieldset disabled><legend disabled><input required data-k="first legend>input[required]"></legend></fieldset>
<fieldset data-k="fieldset with invalid"><input required></fieldset>
<fieldset data-k="fieldset with disabled invalid"><input required disabled></fieldset>
<fieldset data-k="fieldset with nested fieldset invalid"><fieldset><input required></fieldset></fieldset>
<form data-k="form with invalid"><input required></form>
<form data-k="form valid"><input></form>
<form id=f1 data-k="form#f1 with outside invalid control"></form><input required form=f1 data-k="input[form=f1][required]">
<form data-k="form whose child belongs to f1"><input required form=f1></form>
<form data-k="form with invalid in nested fieldset"><fieldset><input required></fieldset></form>
<form data-k="form with radio group"><input type=radio name=g required data-k="radio g required"><input type=radio name=g data-k="radio g other"></form>
<form><input type=radio name=g2 required checked data-k="radio g2 required checked"><input type=radio name=g2 data-k="radio g2 other"></form>
<input type=radio name=free data-k="formless radio a"><input type=radio name=free checked data-k="formless radio b checked"><input type=radio name=free2 data-k="formless radio free2"><input type=radio required data-k="unnamed required radio"><input type=radio name="" required data-k="empty-name required radio">
<form><input type=radio name=free data-k="radio 'free' inside a form"></form>
<form><button data-k="form first button (default)"></button><button data-k="form second button"></button><input type=submit data-k="form input submit (not first)"></form>
<form><button type=button data-k="type=button not default"></button><input type=image data-k="form input image (default)"><button data-k="button after image"></button></form>
<form><button disabled data-k="disabled first submit (default?)"></button><button data-k="second after disabled"></button></form>
<form id=f2><button data-k="f2 inner button"></button></form><button form=f2 data-k="f2 outer button (not default)"></button>
<button form=f3 data-k="f3 outer button before form (default)"></button><form id=f3><button data-k="f3 inner button (not default)"></button></form>
<button data-k="formless button"></button>
<form><input type=checkbox checked data-k="checkbox[checked] default"><input type=checkbox data-k="checkbox"><input type=radio checked data-k="radio[checked] default"></form>
<div contenteditable><p data-k="p in contenteditable"></p><input data-k="input in contenteditable"><input type=checkbox data-k="checkbox in contenteditable"><textarea readonly data-k="textarea[readonly] in contenteditable"></textarea><div contenteditable=false><span data-k="span in contenteditable=false"></span><b contenteditable data-k="nested editable"></b></div><select data-k="select in contenteditable"></select><button data-k="button in contenteditable"></button></div>
<input type=email value="a@b" data-k="email a@b"><input type=email value="a@b.c" data-k="email a@b.c"><input type=email value="a" data-k="email a"><input type=email value=" a@b " data-k="email ' a@b '"><input type=email value="a@b,c@d" data-k="email a@b,c@d"><input type=email multiple value="a@b, c@d" data-k="email multiple a@b, c@d"><input type=email multiple value="a@b,," data-k="email multiple a@b,,"><input type=email multiple value="," data-k="email multiple ,"><input type=email multiple value=" " data-k="email multiple ' '"><input type=email value="a@bücher.de" data-k="email idn"><input type=email value="ü@b.de" data-k="email ü local"><input type=email value="a@b..c" data-k="email a@b..c"><input type=email value="a@.b" data-k="email a@.b"><input type=email value="a@b." data-k="email a@b."><input type=email value="a@b_c.d" data-k="email a@b_c.d"><input type=email value="a..b@c" data-k="email a..b@c"><input type=email value=".a@c" data-k="email .a@c"><input type=email value="a@b@c" data-k="email a@b@c"><input type=email value="a@-b.c" data-k="email a@-b.c"><input type=email value="A@B.C" data-k="email A@B.C"><input type=email value="a@[1.2.3.4]" data-k="email ip literal"><input type=email value="a@b&#10;c" data-k="email newline inside"><input type=email multiple value="a@b&#10;c,d@e" data-k="email multiple newline inside">
<input type=url value="http://a" data-k="url http://a"><input type=url value="a" data-k="url a"><input type=url value="a:b" data-k="url a:b"><input type=url value="//a" data-k="url //a"><input type=url value="http://" data-k="url http://"><input type=url value=" http://a " data-k="url ' http://a '"><input type=url value="http://a b" data-k="url http://a b"><input type=url value="mailto:x" data-k="url mailto:x"><input type=url value="http:a" data-k="url http:a"><input type=url value="http://a:99999" data-k="url bad port"><input type=url value="foo://" data-k="url foo://"><input type=url value="javascript:1" data-k="url javascript:"><input type=url value="http://[::1" data-k="url bad ipv6"><input type=url value="file:///x" data-k="url file"><input type=url value="c:\\x" data-k="url c:\\x"><input type=url value="http://ex ample.com" data-k="url space in host"><input type=url value="http://%zz" data-k="url %zz host"><input type=url value="1http://a" data-k="url 1http"><input type=url value="about:blank" data-k="url about:blank"><input type=url value="http://a/ b" data-k="url space in path"><input type=url value="blob:x" data-k="url blob:x"><input type=url value="http://a.b/%" data-k="url %"><input type=url value="https://user:pw@h/" data-k="url userinfo"><input type=url value="http://＠" data-k="url fullwidth"><input type=url value="http://a..b" data-k="url a..b"><input type=url value="http://1.2.3.4.5" data-k="url ipv4 5 parts"><input type=url value="http://0x100000000" data-k="url ipv4 overflow">
`;

export const pseudoHtml =
  `<!doctype html><html><head></head><body>` +
  pseudoElements.map(tagged).join("\n") +
  pseudoExtra +
  `</body></html>`;

const validityElements: string[] = [];
const addValidity = (h: string) => validityElements.push(h);
const validityTypes =
  "hidden text search tel url email password date month week time datetime-local number range color checkbox radio file submit image reset button".split(
    " "
  );
for (const t of validityTypes)
  for (const a of ["", "required", "readonly", "readonly required", "disabled required"])
    addValidity(`<input type=${t} ${a}>`);
// number
for (const a of [
  `value=5 min=1 max=10`,
  `value=0 min=1`,
  `value=11 max=10`,
  `value=5 min=10 max=1`,
  `value=1.5`,
  `value=1.5 step=0.5`,
  `value=1.5 step=any`,
  `value=1.5 step=ANY`,
  `value=1.5 step=" any"`,
  `value=3 step=2`,
  `value=3 step=2 min=1`,
  `value=4 step=2 min=1`,
  `value=3 step=2abc`,
  `value=3 step=abc`,
  `value=3 step=0`,
  `value=3 step=-2`,
  `value=3 step=" 2"`,
  `value=3 step=2e0`,
  `value=3 step="+2"`,
  `value=3 step=".5"`,
  `value=3 step="2."`,
  `value=0.3 step=0.1`,
  `value=0.30000000000000004 step=0.1`,
  `value=1e2 max=99`,
  `value=".5" min=0`,
  `value="5." min=0`,
  `value="+5"`,
  `value=" 5"`,
  `value=5 min="abc" max="1e1"`,
  `value=5 min="+1"`,
  `value=5 min=" 6"`,
  `value=5 min="6 "`,
  `value=5 min="6px"`,
  `value=-0 min=0`,
  `value=1e400`,
  `value=5 max=1e400`,
  `value=7 step=3 value=7`,
  `value=8 step=3`,
  `value=7 step=3`,
  `value=10 step=3 min=abc`,
  `value=1 step=1e-20`,
  `value=9007199254740993 step=2`,
  `value=0.1 step=0.01 min=0.03`,
  `value=abc min=1 max=5`,
  `min=1 max=5`,
  `value=5 required`,
  `required`,
  `value=5 readonly min=6`,
  `value=5 disabled min=6`
])
  addValidity(`<input type=number ${a}>`);
for (const a of [
  `value=50 max=10`,
  `value=5 min=10 max=1`,
  `value=4 step=3 max=10`,
  `value=abc`,
  `value=5 step=any min=0 max=10`,
  `value=-5`,
  `value=4.5 step=3 max=10`,
  `min=10`,
  `max=-10`,
  `value=150`
])
  addValidity(`<input type=range ${a}>`);
for (const a of [
  `value=2020-01-15 min=2020-01-10 max=2020-01-20`,
  `value=2020-01-05 min=2020-01-10`,
  `value=2020-01-25 max=2020-01-20`,
  `value=2020-01-15 min=2020-01-20 max=2020-01-10`,
  `value=2020-02-30`,
  `value=2020-01-15 step=2`,
  `value=2020-01-16 step=2`,
  `value=2020-01-16 step=2 min=2020-01-15`,
  `value=2020-01-16 step=1.5 min=2020-01-15`,
  `value=2020-01-17 step=1.5 min=2020-01-15`,
  `value=2020-01-16 step=0.4 min=2020-01-15`,
  `value=2020-01-15 min=abc max=2020-13-01`,
  `value=0000-01-01`,
  `value=0001-01-01 min=0001-01-02`,
  `value=10000-01-01`,
  `value=275760-09-13`,
  `value=275760-09-14`,
  `value=20-01-01`,
  `value=2020-1-1`,
  `value=1970-01-08 step=7`,
  `value=1970-01-08 step=7 value=1970-01-08`,
  `value=2020-01-15 step=any`
])
  addValidity(`<input type=date ${a}>`);
for (const a of [
  `value=10:00 min=09:00 max=11:00`,
  `value=08:00 min=09:00`,
  `value=12:00 max=11:00`,
  `value=23:30 min=22:00 max=02:00`,
  `value=12:00 min=22:00 max=02:00`,
  `value=01:00 min=22:00 max=02:00`,
  `value=10:00:30`,
  `value=10:00:30 step=30`,
  `value=10:00:30 step=1`,
  `value=10:00:00.500`,
  `value=10:00:00.500 step=0.5`,
  `value=10:00:00.5 step=0.001`,
  `value=10:00:00.5555`,
  `value=24:00`,
  `value=10:60`,
  `value=1:00`,
  `value=10:00 step=3600`,
  `value=10:30 step=3600`,
  `value=10:30 step=3600 min=00:30`,
  `value=10:00 step=0.0001`,
  `value=10:00:00.001 step=0.0015`,
  `value="10:00:00.000"`,
  `value=10:00:60`
])
  addValidity(`<input type=time ${a}>`);
for (const a of [
  `value=2020-05 min=2020-01 max=2020-12`,
  `value=2019-12 min=2020-01`,
  `value=2021-01 max=2020-12`,
  `value=2020-05 step=2`,
  `value=2020-06 step=2`,
  `value=2020-06 step=2 min=2020-01`,
  `value=2020-13`,
  `value=2020-00`,
  `value=0000-01`,
  `value=1970-03 step=2`,
  `value=275760-09`,
  `value=275760-10`,
  `value=2020-06 step=1.5 min=2020-01`
])
  addValidity(`<input type=month ${a}>`);
for (const a of [
  `value=2020-W10 min=2020-W05 max=2020-W20`,
  `value=2020-W01 min=2020-W05`,
  `value=2020-W25 max=2020-W20`,
  `value=2020-W53`,
  `value=2021-W53`,
  `value=2020-W00`,
  `value=2020-W10 step=2`,
  `value=2020-W11 step=2`,
  `value=2020-W11 step=2 min=2020-W10`,
  `value=1970-W01`,
  `value=1970-W02 step=2`,
  `value=1970-W03 step=2`,
  `value=2020-w10`,
  `value=275760-W37`,
  `value=275760-W38`,
  `value=0001-W01`
])
  addValidity(`<input type=week ${a}>`);
for (const a of [
  `value=2020-01-15T10:00 min=2020-01-15T09:00 max=2020-01-15T11:00`,
  `value=2020-01-15T08:00 min=2020-01-15T09:00`,
  `value=2020-01-15T12:00 max=2020-01-15T11:00`,
  `value="2020-01-15 10:00"`,
  `value=2020-01-15T10:00:30`,
  `value=2020-01-15T10:00:30 step=30`,
  `value=2020-01-15T10:00:00.5 step=0.5`,
  `value=2020-01-15T10:00Z`,
  `value=2020-01-15T10:00:00`,
  `value=2020-01-15T10:00:00.000`,
  `value=2020-01-15T10:00:00.100`,
  `value=2020-01-15T24:00`,
  `value=2020-02-30T10:00`,
  `value=2020-01-15T10:00 step=3600 min=2020-01-15T00:30`,
  `value=275760-09-13T00:00`,
  `value=275760-09-13T00:01`,
  `value=2020-01-15t10:00`,
  `value=2020-01-15T10:00:00.1234`
])
  addValidity(`<input type=datetime-local ${a}>`);
for (const a of [
  `value=abc pattern="[a-z]+"`,
  `value=abc pattern="[a-z]"`,
  `value=abc pattern="a|abc"`,
  `value=abc pattern="^abc$"`,
  `value=abc pattern="[a-z"`,
  `value=abc pattern=")("`,
  `value="" pattern="x"`,
  `value=abc pattern=""`,
  `value="a-b" pattern="[a\\-b]+"`,
  `value="a-b" pattern="[a-b-]+"`,
  `value="{" pattern="{"`,
  `value="aa" pattern="\\p{L}+"`,
  `value="a" pattern="[\\p{L}--[b]]"`,
  `value="(a)" pattern="[(a)]+"`,
  `value="a&&b" pattern="[a&&b]+"`,
  `value=ABC pattern="[a-z]+"`,
  `value="a\nb" pattern="a.b"`,
  `value=abc pattern="(?i)ABC"`,
  `value="x" pattern="(?<n>x)\\k<n>"`,
  `value="ab" pattern="a(?=b)b"`,
  `value="-" pattern="[+-]"`,
  `value="a" pattern="[a-\\d]"`,
  `value="/" pattern="/"`,
  `value="a" pattern="a{,2}"`,
  `value="]" pattern="]"`,
  `value="}" pattern="}"`,
  `value=abc minlength=5`,
  `value=abc maxlength=1`,
  `value=abc minlength=2 maxlength=1`,
  `value=abc required`,
  `required`,
  `value=" " required`
])
  addValidity(`<input type=text ${a}>`);
for (const t of [
  "email",
  "url",
  "tel",
  "search",
  "password",
  "number",
  "date",
  "checkbox",
  "hidden",
  "file",
  "range"
])
  addValidity(`<input type=${t} value="abc" pattern="x+">`);
addValidity(`<input type=email multiple value="a@b,c@d" pattern="[a-z]@[a-z]">`);
addValidity(`<input type=email multiple value="a@b,cc@d" pattern="[a-z]@[a-z]">`);
addValidity(`<input type=email value="a@b,c@d" pattern=".*">`);
addValidity(`<textarea required></textarea>`);
addValidity(`<textarea required>\n</textarea>`);
addValidity(`<textarea required> </textarea>`);
addValidity(`<textarea required readonly></textarea>`);
addValidity(`<textarea minlength=5>ab</textarea>`);
addValidity(`<textarea maxlength=1>ab</textarea>`);
addValidity(`<textarea pattern="x">ab</textarea>`);
addValidity(`<select required></select>`);
addValidity(`<select required><option value="">p</option></select>`);
addValidity(`<select required><option value="">p</option><option value="">q</option></select>`);
addValidity(`<select required><option>p</option></select>`);
addValidity(`<select required><option value="" label=x>p</option></select>`);
addValidity(`<select required><option></option></select>`);
addValidity(`<select required><option>  </option></select>`);
addValidity(`<select required><optgroup><option value="">p</option></optgroup></select>`);
addValidity(`<select required><option value="" disabled>p</option></select>`);
addValidity(
  `<select required><option value="" disabled>p</option><option value="">q</option></select>`
);
addValidity(
  `<select required><option value="" disabled>p</option><option value="x">q</option></select>`
);
addValidity(`<select required multiple><option value="" selected>p</option></select>`);
addValidity(`<select required multiple><option value="">p</option></select>`);
addValidity(`<select required size=2><option value="" selected>p</option></select>`);
addValidity(`<select required size=2><option value="">p</option></select>`);
addValidity(`<select required size=1><option value="">p</option></select>`);
addValidity(`<select required size=0><option value="">p</option></select>`);
addValidity(`<select required size=abc><option value="">p</option></select>`);
addValidity(`<select required size="2x"><option value="">p</option></select>`);
addValidity(
  `<select required><option value="" selected>p</option><option selected value=a>q</option></select>`
);
addValidity(
  `<select required><option selected value=a>q</option><option value="" selected>p</option></select>`
);
addValidity(`<select required><option value="" selected disabled>p</option></select>`);
addValidity(`<select required><hr><option value="">p</option></select>`);
addValidity(`<select required><option value="x">p</option></select>`);
addValidity(`<button></button>`);
addValidity(`<button type=button></button>`);
addValidity(`<output></output>`);
addValidity(`<fieldset></fieldset>`);
addValidity(`<object></object>`);

export const validityHtml =
  `<!doctype html><html><head><meta charset=utf-8></head><body>` +
  validityElements.map(tagged).join("\n") +
  `</body></html>`;

export const PSEUDOS =
  "checked indeterminate default disabled enabled required optional valid invalid user-valid user-invalid in-range out-of-range read-only read-write placeholder-shown autofill link visited any-link focus focus-visible focus-within defined open modal popover-open target".split(
    " "
  );

/**
 * Per `[data-k]` element: `s`, the pseudo-classes the stylesheet matches; `m`, those
 * matches() reports; `p`, the runtime properties. Self-contained, so Chromium runs its
 * source too.
 */
export function probeFormStates(
  document: any,
  window: any,
  pseudos: string[]
): Record<string, { s: string; m: string; p: string }> {
  const style = document.createElement("style");
  style.textContent = pseudos
    .map(
      (p, i) =>
        `@property --p${i} { syntax: "*"; inherits: false; initial-value: 0; }\n:${p} { --p${i}: 1; }`
    )
    .join("\n");
  document.head.appendChild(style);
  const out: Record<string, { s: string; m: string; p: string }> = {};
  for (const el of document.querySelectorAll("[data-k]")) {
    const cs = window.getComputedStyle(el);
    const s: string[] = [];
    const m: string[] = [];
    pseudos.forEach((p, i) => {
      if (cs.getPropertyValue("--p" + i).trim() === "1") s.push(p);
      if (el.matches(":" + p)) m.push(p);
    });
    const v = el.validity;
    const flags: string[] = [];
    if (v) {
      for (const n of [
        "valueMissing",
        "typeMismatch",
        "patternMismatch",
        "tooLong",
        "tooShort",
        "rangeUnderflow",
        "rangeOverflow",
        "stepMismatch",
        "badInput",
        "customError"
      ]) {
        if (v[n]) flags.push(n);
      }
    }
    const props: string[] = [];
    if ("checked" in el) props.push("checked=" + el.checked);
    if ("selected" in el) props.push("selected=" + el.selected);
    if ("willValidate" in el) props.push("willValidate=" + el.willValidate);
    if (v) props.push("validity=[" + flags.join(",") + "]");
    if ("value" in el && el.localName !== "option" && el.localName !== "button")
      props.push("value=" + JSON.stringify(el.value));
    out[el.getAttribute("data-k")] = { s: s.join(" "), m: m.join(" "), p: props.join(" ") };
  }
  return out;
}
