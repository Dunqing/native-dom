const docs = [
 '<svg xmlns="http://www.w3.org/2000/svg"><g>', '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg><x/>',
 '<a><b></a>', '<a>&nbsp;</a>', '<a/><b/>', 'text<a/>', '<a/>text', '', '   ', '<a', '<a b="1" b="2"/>',
 '<a b=1/>', '<a>&unknown;</a>', '<!DOCTYPE a [<!ENTITY e "hi">]><a>&e;</a>', '<!DOCTYPE a [<!ENTITY e "<b/>">]><a>&e;</a>',
 '<!DOCTYPE a [<!ENTITY e "<b>">]><a>&e;</a>', '<a><![CDATA[x]]><!-- c --><?pi d?></a>', '<a><![CDATA[x</a>', '<a><!-- c - - --></a>', '<a><!-- a -- b --></a>',
 '<?xml version="1.0"?><a/>', '<?xml version="2.0"?><a/>', '<a/><?xml version="1.0"?>', '<x:a/>', '<x:a xmlns:x="u"><y:b/></x:a>',
 '<a xmlns="u"><b/></a><', '<é>é<b></é>', '<a>\r\n<b>\r\n</a>', '<a>&#0;</a>', '<a>&#x1F600;<b></a>', '<a>\u0001</a>',
 '<html xmlns="http://www.w3.org/1999/xhtml"><body><p></body></html>', '<root><child attr="&lt;&amp;"/></root>', '<a></A>', '<a:b:c/>',
 '<a xmlns:p=""><p:b/></a>', '<a>]]></a>', '<a b="<"/>', '<1a/>', '<a><b/><c><d></c></a>', '<?pi?><a/>', '<?xml-stylesheet href="x"?><a/><b',
 '<!DOCTYPE a><a/>', '<!DOCTYPE a SYSTEM "x.dtd"><a>&e;</a>', '<a>&amp</a>', '<svg xmlns="http://www.w3.org/2000/svg"><text>a</tex></svg>',
];
const types = ["image/svg+xml","application/xml","text/xml","application/xhtml+xml"];
module.exports.cases = []; for (const d of docs) for (const t of types) module.exports.cases.push([d,t]);
module.exports.dump = function dump(n) {
  const out = []; (function w(n, depth) {
    let s = " ".repeat(depth) + n.nodeType + " " + (n.namespaceURI ?? "-") + " " + n.nodeName;
    if (n.attributes) s += " [" + [...n.attributes].map(a => (a.namespaceURI??"")+"|"+a.name+"="+a.value).join(",") + "]";
    if (n.nodeType === 3 || n.nodeType === 4 || n.nodeType === 8 || n.nodeType === 7) s += " " + JSON.stringify(n.data);
    if (n.nodeType === 10) s += ` ${n.publicId}|${n.systemId}`;
    out.push(s); for (const c of n.childNodes) w(c, depth + 1);
  })(n, 0); return out.join("\n");
};
