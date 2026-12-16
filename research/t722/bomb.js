module.exports = (N, R) => `<!DOCTYPE a [<!ENTITY e "${"x".repeat(N)}"><!ENTITY f "${"&e;".repeat(9)}">]><a>${"&f;".repeat(R)}</a>`;
