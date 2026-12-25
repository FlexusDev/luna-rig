/** Power spectra of real signals: a radix-2 FFT with the tables made once per size. */
export class Spectrum {
  /** @param {number} size a power of two */
  constructor(size) {
    this.size = size;
    const n = size >> 1; // N real samples go through as N/2 complex ones
    this.n = n;
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.window = new Float64Array(size);
    let sum = 0;
    for (let i = 0; i < size; i++) {
      this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
      sum += this.window[i] ** 2;
    }
    /** makes the sum over all bins the mean square of the signal */
    this.scale = 2 / (sum * size);
    this.cos = new Float64Array(n);
    this.sin = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((2 * Math.PI * i) / size);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.power = new Float64Array(n);
  }

  /**
   * The newest `size` samples of a ring buffer -> power per bin (bin k is k * rate / size).
   * @param {Ring} ring
   */
  of(ring) {
    const { size, n, re, im, rev, window, cos, sin, power, scale } = this;
    const { data, mask } = ring;
    const from = ring.head - size;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      re[j] = data[(from + 2 * i) & mask] * window[2 * i];
      im[j] = data[(from + 2 * i + 1) & mask] * window[2 * i + 1];
    }
    for (let half = 1; half < n; half <<= 1) {
      const step = n / half; // the tables turn once in `size`, this stage once in 2 * half
      for (let k = 0; k < half; k++) {
        const c = cos[k * step], s = -sin[k * step];
        for (let a = k; a < n; a += half << 1) {
          const b = a + half;
          const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
    power[0] = 0;
    for (let k = 1; k < n; k++) {
      const m = n - k;
      const er = (re[k] + re[m]) / 2, ei = (im[k] - im[m]) / 2;
      const or = (im[k] + im[m]) / 2, oi = (re[m] - re[k]) / 2;
      const xr = er + or * cos[k] + oi * sin[k];
      const xi = ei + oi * cos[k] - or * sin[k];
      power[k] = (xr * xr + xi * xi) * scale;
    }
    return power;
  }
}

/** The newest samples of a stream; `head` counts all of them. */
export class Ring {
  /** @param {number} size a power of two */
  constructor(size) {
    this.data = new Float32Array(size);
    this.mask = size - 1;
    this.head = 0;
  }
  /** @param {number} x */
  push(x) { this.data[this.head++ & this.mask] = x; }
}

/** Every fourth sample, after a low-pass that keeps what folds back below -70 dB in the lower third. */
export class Quarter {
  constructor() {
    const taps = 48;
    this.h = new Float64Array(taps);
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const t = i - (taps - 1) / 2, x = t * 0.1625 * Math.PI;
      const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / taps) + 0.08 * Math.cos((4 * Math.PI * (i + 0.5)) / taps);
      this.h[i] = (Math.sin(x) / x) * w;
      sum += this.h[i];
    }
    for (let i = 0; i < taps; i++) this.h[i] /= sum;
    this.in = new Ring(64);
  }
  /** @param {number} x @param {Ring} out @returns {boolean} a sample went out */
  push(x, out) {
    this.in.push(x);
    if (this.in.head & 3) return false;
    const { data, mask, head } = this.in, h = this.h;
    let y = 0;
    for (let i = 0; i < h.length; i++) y += h[i] * data[(head - 1 - i) & mask];
    out.push(y);
    return true;
  }
}
