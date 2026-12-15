// Prints a div's own properties, private names and brands included (--allow-natives-syntax).
import { Window } from "/home/user/native-dom/packages/runtime/dist/index.js";
const d = new Window().document; const el = d.createElement("div");
%DebugPrint(el);
