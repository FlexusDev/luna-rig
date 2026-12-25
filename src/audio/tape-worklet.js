// @ts-nocheck: the audio thread's own globals are not in TypeScript's DOM library
/** Hands left and right, in turns, to the port it was given, 4096 frames at a time. */
class Tape extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(8192); this.n = 0; this.out = null;
    this.port.onmessage = (e) => { this.out = e.data; };
  }
  /** @param {Float32Array[][]} inputs */
  process(inputs) {
    const [left, right = left] = inputs[0];
    if (left && this.out) for (let i = 0; i < left.length; i++) {
      this.block[this.n++] = left[i]; this.block[this.n++] = right[i];
      if (this.n === this.block.length) { this.out.postMessage(this.block, [this.block.buffer]); this.block = new Float32Array(8192); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('tape', Tape);
