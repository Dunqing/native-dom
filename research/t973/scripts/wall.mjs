// Wall time of CodSpeed's "type 22 characters into an input" body (packages/bench/src/codspeed/events.ts
// at 18024db), with the same per-call setup and teardown outside the timed part.
// usage: node wall.mjs <iterations> <warmup>  -> prints JSON {median, mean, p10, p90} in microseconds
import { Window as NativeWindow } from "/home/user/native-dom/packages/runtime/dist/index.js";

const iterations = Number(process.argv[2] ?? 2000);
const warmup = Number(process.argv[3] ?? 200);
const typedText = "native-dom@example.com";
let sink = 0;
const consume = (v) => {
  sink += v;
};

function setup() {
  const window = new NativeWindow(
    '<form id="form"><label for="email">Email</label><input id="email" name="email" type="text"><button>Send</button></form>'
  );
  const form = window.document.getElementById("form");
  for (const type of ["keydown", "keyup", "beforeinput", "input", "change", "focusin", "focusout"]) {
    form.addEventListener(type, () => {
      consume(1);
    });
  }
  return { window, input: window.document.getElementById("email") };
}

function run({ window, input }) {
  input.focus();
  for (const key of typedText) {
    input.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
    input.dispatchEvent(
      new window.InputEvent("beforeinput", {
        bubbles: true,
        cancelable: true,
        data: key,
        inputType: "insertText"
      })
    );
    input.value += key;
    input.dispatchEvent(new window.InputEvent("input", { bubbles: true, data: key, inputType: "insertText" }));
    input.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true, cancelable: true, key }));
  }
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  input.blur();
  consume(input.value.length);
}

const times = [];
for (let i = 0; i < warmup + iterations; i++) {
  const state = setup();
  const t0 = process.hrtime.bigint();
  run(state);
  const t1 = process.hrtime.bigint();
  state.window.close();
  if (i >= warmup) times.push(Number(t1 - t0) / 1000);
}
times.sort((a, b) => a - b);
const q = (p) => times[Math.floor(p * (times.length - 1))];
const mean = times.reduce((a, b) => a + b, 0) / times.length;
console.log(JSON.stringify({ median: q(0.5), mean, p10: q(0.1), p90: q(0.9), sink }));
