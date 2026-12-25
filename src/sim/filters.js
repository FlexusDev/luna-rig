/** Biquads after the Audio EQ Cookbook (R. Bristow-Johnson), transposed direct form 2. */
export class Biquad {
  constructor() { this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = this.z1 = this.z2 = 0; }
  /** @param {number} b0 @param {number} b1 @param {number} b2 @param {number} a0 @param {number} a1 @param {number} a2 */
  set(b0, b1, b2, a0, a1, a2) {
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  /** @param {number} x */
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  /** @param {number} hz @param {number} q @param {number} rate */
  static angle(hz, q, rate) {
    const w = (2 * Math.PI * hz) / rate;
    return { c: Math.cos(w), alpha: Math.sin(w) / (2 * q) };
  }
  /** @param {number} rate @param {number} hz @param {number} q @param {number} gain dB */
  peak(rate, hz, q, gain) {
    const { c, alpha } = Biquad.angle(hz, q, rate), A = 10 ** (gain / 40);
    return this.set(1 + alpha * A, -2 * c, 1 - alpha * A, 1 + alpha / A, -2 * c, 1 - alpha / A);
  }
  /** @param {number} rate @param {number} hz @param {number} q */
  band(rate, hz, q) {
    const { c, alpha } = Biquad.angle(hz, q, rate);
    return this.set(alpha, 0, -alpha, 1 + alpha, -2 * c, 1 - alpha);
  }
  /** @param {number} rate @param {number} hz @param {number} [q] */
  highpass(rate, hz, q = Math.SQRT1_2) {
    const { c, alpha } = Biquad.angle(hz, q, rate);
    return this.set((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }
  /** @param {number} rate @param {number} hz @param {number} [q] */
  lowpass(rate, hz, q = Math.SQRT1_2) {
    const { c, alpha } = Biquad.angle(hz, q, rate);
    return this.set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }
  /** @param {number} rate @param {number} hz @param {number} gain dB @param {1 | -1} side 1 low shelf, -1 high shelf */
  shelf(rate, hz, gain, side) {
    const { c, alpha } = Biquad.angle(hz, Math.SQRT1_2, rate), A = 10 ** (gain / 40), k = 2 * Math.sqrt(A) * alpha, d = side * c;
    return this.set(
      A * (A + 1 - (A - 1) * d + k), side * 2 * A * (A - 1 - (A + 1) * d), A * (A + 1 - (A - 1) * d - k),
      A + 1 + (A - 1) * d + k, side * -2 * (A - 1 + (A + 1) * d), A + 1 + (A - 1) * d - k);
  }
}
