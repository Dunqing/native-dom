module.exports = (N, R) => `<!DOCTYPE a [<!ENTITY % e "${" ".repeat(N)}">${"%e;".repeat(R)}]><a/>`;
