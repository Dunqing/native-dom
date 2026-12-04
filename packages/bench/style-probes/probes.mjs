// Style probes: pages whose elements' getComputedStyle values are compared between a
// Playwright browser and native-dom running that browser's profile
// (docs/design/browser-profiles.md). Three sets: general elements, form controls and
// shadow DOM. Every element in the body (and the body and root) is read.

// The properties read on every element: the ones UA sheets, presentational hints,
// inheritance and resolved-value serialization differ on.
export const properties = [
  "display",
  "position",
  "float",
  "box-sizing",
  "width",
  "height",
  "min-width",
  "min-height",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-left-style",
  "border-top-color",
  "border-left-color",
  "border-radius",
  "border-spacing",
  "border-collapse",
  "outline",
  "outline-offset",
  "color",
  "background-color",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "font-variant-numeric",
  "font",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-decoration",
  "text-decoration-line",
  "text-indent",
  "text-transform",
  "text-overflow",
  "text-emphasis",
  "-webkit-text-stroke-width",
  "vertical-align",
  "white-space",
  "white-space-collapse",
  "text-wrap-mode",
  "word-break",
  "overflow-wrap",
  "direction",
  "unicode-bidi",
  "writing-mode",
  "list-style-type",
  "list-style-position",
  "counter-reset",
  "quotes",
  "cursor",
  "user-select",
  "pointer-events",
  "visibility",
  "opacity",
  "overflow",
  "overflow-x",
  "overflow-y",
  "overflow-clip-margin",
  "resize",
  "appearance",
  "inset",
  "z-index",
  "transform",
  "transform-origin",
  "transition",
  "animation",
  "contain",
  "content",
  "object-fit",
  "image-rendering",
  "accent-color",
  "caret-color",
  "column-rule-color",
  "text-emphasis-color",
  "-webkit-text-fill-color",
  "tab-size",
  "hyphens",
  "zoom",
  "color-scheme",
  "forced-color-adjust",
  "border-image",
  "mask",
  "inset-inline-start",
  "flex",
  "gap",
  "grid-template-columns",
  "justify-items",
  "align-items",
  "place-content",
  "marker-start",
  "fill",
  "stroke",
  "stroke-width"
];

const general = `
<h1>h1</h1><h2>h2</h2><h3>h3</h3><h4>h4</h4><h5>h5</h5><h6>h6</h6>
<section><h1>nested h1</h1><article><h1>deep h1</h1></article></section>
<p>p <a href="#x">link</a> <a>anchor</a> <b>b</b> <strong>strong</strong> <i>i</i> <em>em</em>
<cite>cite</cite> <var>var</var> <dfn>dfn</dfn> <code>code</code> <kbd>kbd</kbd> <samp>samp</samp>
<tt>tt</tt> <small>small</small> <big>big</big> <sub>sub</sub> <sup>sup</sup> <u>u</u> <s>s</s>
<strike>strike</strike> <ins>ins</ins> <del>del</del> <mark>mark</mark> <abbr title=t>abbr</abbr>
<q>q</q> <bdo dir=rtl>bdo</bdo> <bdi>bdi</bdi> <span dir=rtl>rtl</span> <font color=red size=5 face="Courier New">font</font>
<nobr>nobr</nobr> <wbr> <br> <time>time</time> <data>data</data> <ruby>r<rp>(</rp><rt>rt</rt><rp>)</rp></ruby></p>
<blockquote>blockquote</blockquote><pre>pre</pre><listing>listing</listing><xmp>xmp</xmp><plaintext hidden></plaintext>
<address>address</address><center>center</center><figure><figcaption>fig</figcaption></figure>
<hr><hr size=5 color=blue noshade width=50%>
<ul><li>ul li<ul><li>nested<ul><li>deep</li></ul></li></ul></li></ul>
<ol type=a start=3><li>ol li</li></ol><menu><li>menu</li></menu><dir><li>dir</li></dir>
<dl><dt>dt</dt><dd>dd</dd></dl>
<table border=1 cellpadding=4 cellspacing=3 rules=all><caption>caption</caption><colgroup><col></colgroup>
<thead><tr><th>th</th></tr></thead><tbody><tr><td>td</td></tr></tbody><tfoot><tr><td align=right valign=top>tf</td></tr></tfoot></table>
<details open><summary>summary</summary>details</details><details><summary>closed</summary>x</details>
<dialog open>dialog</dialog><div popover>popover</div>
<fieldset><legend>legend</legend>fs</fieldset>
<img alt=img width=10 height=10><iframe></iframe><embed><object></object><video></video><audio controls></audio><canvas></canvas>
<svg width=20 height=20><rect width=5 height=5></rect><text>t</text><a href="#y"><circle r=2></circle></a></svg>
<math><mi>x</mi></math>
<marquee>marquee</marquee><search>search</search><main>main</main><nav>nav</nav><aside>aside</aside>
<header>header</header><footer>footer</footer><hgroup><h1>hg</h1></hgroup>
<div hidden>hidden</div><div hidden=until-found>until found</div><slot></slot><template></template>
<div contenteditable>editable</div><div draggable=true>drag</div>`;

const forms = `
<form>
<input><input type=text value=v><input type=password><input type=search><input type=email>
<input type=url><input type=tel><input type=number><input type=range><input type=color>
<input type=date><input type=time><input type=datetime-local><input type=month><input type=week>
<input type=checkbox><input type=radio><input type=file><input type=image alt=i><input type=hidden>
<input type=submit><input type=reset><input type=button value=b><input disabled><input readonly>
<input type=checkbox disabled><input placeholder=ph><input size=5>
<button>button</button><button disabled>dis</button><button type=reset>reset</button>
<select><option>one</option><optgroup label=g><option>two</option></optgroup></select>
<select multiple><option>m</option></select><select size=3><option selected>s</option></select>
<select disabled><option>d</option></select>
<textarea>ta</textarea><textarea cols=5 rows=2 disabled></textarea>
<progress value=1 max=2></progress><progress></progress><meter value=0.5></meter><output>out</output>
<label>label <input></label><datalist><option>dl</option></datalist>
<fieldset disabled><legend>l</legend><input></fieldset>
</form>`;

const shadow = `<div id=host1><span>light</span></div><div id=host2></div><my-el></my-el>`;

// Runs in the browser and in native-dom after the markup is in place.
function shadowSetup(document, window) {
  const r1 = document.getElementById("host1").attachShadow({ mode: "open" });
  r1.innerHTML =
    "<style>:host { display: block; color: green; } ::slotted(span) { font-weight: 700 }</style><p>shadow</p><slot></slot>";
  const r2 = document.getElementById("host2").attachShadow({ mode: "open" });
  r2.innerHTML =
    "<style>:host(:hover) { color: red } div { padding: 1em }</style><div><input><button>b</button><details open><summary>s</summary></details></div>";
  window.customElements.define(
    "my-el",
    class extends window.HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "open" }).innerHTML = "<span>ce</span>";
      }
    }
  );
}

export const pages = [
  { name: "general", html: general },
  { name: "forms", html: forms },
  { name: "shadow", html: shadow, setup: shadowSetup },
  {
    name: "author",
    css: `.t { transform: rotate(45deg) scale(1.5); transition: opacity 1s, color 2s ease-in; animation: a 1s 2 alternate; outline: 2px dotted red; text-emphasis: filled red; -webkit-text-stroke: 1px; font: italic bold 12px/30px Georgia, "Times New Roman", serif; user-select: none; } .u { transform: translate(10px, 0px) scale(2, 2); border: medium solid; outline: auto; text-decoration: underline wavy red; border-image: linear-gradient(red, blue) 10; mask: url(#m) center; }
    .v { zoom: 2; line-height: 1.5; font-family: sans-serif, "sans-serif", Arial; inset: 1px 2px; } .w { overflow: visible; } @keyframes a { to { opacity: 0 } }`,
    html: `<div class=t>t<span>child</span></div><div class=u>u<span>c</span></div><div class=v>v</div><textarea class=w></textarea><p style="user-select: none"><span>inherited?</span></p>`
  }
];

// Declaration blocks whose CSSOM serialization is compared: each is set as an inline
// style and as a rule, and `style.cssText`, the rule's `cssText` and each shorthand's
// value are read back.
export const declarations = [
  "font-family: Times New Roman, Arial, sans-serif",
  'font: italic bold 12px/30px Georgia, "Times New Roman", serif',
  "text-align: -moz-center",
  "text-align: -webkit-center",
  "border: 1px solid red",
  "border-image: linear-gradient(red, blue) 10",
  "border-block: 2px dashed blue",
  "outline: 2px dotted",
  "outline: red",
  "text-emphasis: filled",
  "text-emphasis: open red",
  "transform: scale(1, 1) translate(1px, 0px) skew(10deg, 0deg)",
  "transform: rotate(45deg) scale(2)",
  "transform-origin: 10px 20px",
  "transition: opacity 1s",
  "animation: spin 2s infinite",
  "animation: 1s",
  "margin: 0",
  "inset: 0 1px",
  "background: url(#a) no-repeat",
  "mask: none",
  "line-height: 0",
  "flex: 1",
  "grid-template-columns: repeat(2, 1fr)",
  "text-decoration: underline wavy red",
  "-webkit-text-stroke: 1px red",
  "user-select: none",
  "-webkit-user-select: none",
  "overflow: hidden auto",
  "gap: 0",
  "place-items: center",
  "columns: 2 100px",
  "list-style: square inside",
  "word-break: break-word",
  "white-space: pre-line",
  "font-variant: small-caps",
  "font-size: medium",
  "color: rgba(1, 2, 3, 0.5)",
  "width: calc(10px + 1em)",
  "translate: 1px 0px",
  "scale: 1 1",
  "zoom: 1.5"
];
