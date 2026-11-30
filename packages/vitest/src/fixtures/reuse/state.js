// Project source with module-scope state, imported by every test file.
let calls = 0;
export const call = () => ++calls;
