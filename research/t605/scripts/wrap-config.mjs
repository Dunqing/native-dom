// t556: wraps a suite's native-dom config with the order sequencer. ND_BASE_CONFIG names it.
import { OrderSequencer } from "./order-sequencer.mjs";
const base = (await import(process.env.ND_BASE_CONFIG)).default;
const config = typeof base === "function" ? await base({ mode: "test", command: "serve" }) : base;
export default {
  ...config,
  test: {
    ...config.test,
    sequence: { ...config.test?.sequence, sequencer: OrderSequencer, shuffle: false }
  }
};
