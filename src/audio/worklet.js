// @ts-nocheck: the audio thread's own globals are not in TypeScript's DOM library
/** Hands the microphone's samples to the page, 1024 at a time. */
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(1024); this.n = 0; }
  /** @param {Float32Array[][]} inputs */
  process(inputs) {
    const x = inputs[0][0];
    if (x) for (let i = 0; i < x.length; i++) {
      this.block[this.n++] = x[i];
      if (this.n === this.block.length) { this.port.postMessage(this.block, [this.block.buffer]); this.block = new Float32Array(1024); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('tap', Tap);
