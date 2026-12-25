import { FM1_COUNT } from './bands.js';

/**
 * What the FM-1 says it plays, as it drips in: a value per band, some of them late, some lost.
 * Also how late it is, and for each band whether what the microphone hears there follows it: noise and other people's music do not.
 */
const RATE = 8, LAGS = 5, MEMORY = 24 * RATE, LEAST = 4 * RATE;

export class Reference {
  constructor() {
    this.now = new Float64Array(FM1_COUNT).fill(NaN);
    this.sum = new Float64Array(FM1_COUNT);
    this.n = 0;
    this.newest = -Infinity;
    /** @type {Float64Array[]} dB per band, eight a second */ this.mic = [];
    /** @type {Float64Array[]} */ this.fm1 = [];
    this.slot = 0;
    this.micSum = new Float64Array(FM1_COUNT);
    this.micN = 0;
  }
  /** @param {number} index @param {number} level dB @param {number} time seconds */
  band(index, level, time) { this.now[index] = level; this.newest = time; }
  /** Once a tick. @param {Float64Array} heard the microphone in the FM-1's bands, power @param {number} time seconds @param {number} tickSeconds */
  tick(heard, time, tickSeconds) {
    if (!this.alive(time)) return;
    for (let i = 0; i < FM1_COUNT; i++) { this.sum[i] += 10 ** (this.now[i] / 10); this.micSum[i] += heard[i]; }
    this.n++; this.micN++;
    this.slot += tickSeconds;
    if (this.slot < 1 / RATE) return;
    this.slot -= 1 / RATE;
    const n = this.micN;
    this.mic.push(this.micSum.map((s) => 10 * Math.log10(s / n + 1e-14)));
    this.fm1.push(Float64Array.from(this.now));
    this.micSum.fill(0);
    this.micN = 0;
    if (this.mic.length > MEMORY) { this.mic.shift(); this.fm1.shift(); }
  }
  /** All bands known and the last word not older than a second. @param {number} time */
  alive(time) { return time - this.newest < 1 && !this.now.some(Number.isNaN); }
  /** The mean of what came since the last call, dB, or null. */
  take() {
    const n = this.n;
    if (n === 0) return null;
    const mean = this.sum.map((s) => 10 * Math.log10(s / n + 1e-13));
    this.sum.fill(0);
    this.n = 0;
    return mean;
  }
  /** Per band, -1..1: how the two levels move together. @param {number} lag in eighths of a second */
  together(lag) {
    return Float64Array.from({ length: FM1_COUNT }, (_, b) => {
      let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      for (let i = 0; i < this.mic.length; i++) {
        const x = this.fm1[i + lag]?.[b], y = this.mic[i][b];
        if (x === undefined) continue;
        n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      }
      return (n * sxy - sx * sy) / Math.sqrt((n * sxx - sx * sx + 1) * (n * syy - sy * sy + 1));
    });
  }
  /** @returns {{ follow: Float64Array, match: number, delay: number }} per band and over all, at the best delay, seconds */
  match() {
    if (this.mic.length < LEAST) return { follow: new Float64Array(FM1_COUNT), match: 0, delay: 0 };
    let best = { follow: new Float64Array(FM1_COUNT), match: -1, delay: 0 };
    for (let lag = 0; lag < LAGS; lag++) {
      const follow = this.together(lag), match = [...follow].sort((a, b) => b - a)[FM1_COUNT / 3];
      if (match > best.match) best = { follow, match, delay: lag / RATE };
    }
    return best;
  }
}
