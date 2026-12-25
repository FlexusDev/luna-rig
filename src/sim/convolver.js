/** Uniformly partitioned convolution: any length of impulse response, one block of delay. */
export class Convolver {
  /** @param {Float64Array} h @param {number} [block] a power of two */
  constructor(h, block = 1024) {
    this.block = block;
    const n = (this.n = block * 2);
    this.fft = new ComplexFft(n);
    this.parts = [];
    for (let at = 0; at < h.length; at += block) {
      const re = new Float64Array(n), im = new Float64Array(n);
      for (let i = 0; i < block && at + i < h.length; i++) re[i] = h[at + i];
      this.fft.run(re, im, 1);
      this.parts.push({ re, im });
    }
    this.past = this.parts.map(() => ({ re: new Float64Array(n), im: new Float64Array(n) }));
    this.at = 0;
    this.last = new Float64Array(block);
  }
  /** @param {Float32Array} x one block @returns {Float32Array} */
  run(x) {
    const { n, block, parts, past } = this;
    this.at = (this.at + past.length - 1) % past.length;
    const now = past[this.at];
    now.im.fill(0);
    now.re.set(this.last);
    for (let i = 0; i < block; i++) { now.re[block + i] = x[i]; this.last[i] = x[i]; }
    this.fft.run(now.re, now.im, 1);
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let p = 0; p < parts.length; p++) {
      const a = past[(this.at + p) % past.length], b = parts[p];
      for (let k = 0; k <= block; k++) {
        re[k] += a.re[k] * b.re[k] - a.im[k] * b.im[k];
        im[k] += a.re[k] * b.im[k] + a.im[k] * b.re[k];
      }
    }
    for (let k = 1; k < block; k++) { re[n - k] = re[k]; im[n - k] = -im[k]; }
    this.fft.run(re, im, -1);
    const y = new Float32Array(block);
    for (let i = 0; i < block; i++) y[i] = re[block + i] / n;
    return y;
  }
}

class ComplexFft {
  /** @param {number} n */
  constructor(n) {
    this.n = n;
    this.cos = Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n));
    this.sin = Float64Array.from({ length: n / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / n));
  }
  /** @param {Float64Array} re @param {Float64Array} im @param {1 | -1} way */
  run(re, im, way) {
    const { n, cos, sin } = this;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let half = 1; half < n; half <<= 1) {
      const step = n / (2 * half);
      for (let k = 0; k < half; k++) {
        const c = cos[k * step], s = -way * sin[k * step];
        for (let a = k; a < n; a += 2 * half) {
          const b = a + half, xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
  }
}
