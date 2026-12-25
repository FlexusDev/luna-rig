import { random } from './rng.js';
import { Biquad } from './filters.js';
import { COUNT, bandOf, db, hzOf } from '../core/bands.js';

/**
 * @typedef {{ hz: number, t60: number, gain: number }} Mode gain: dB over its surroundings in a twelfth of an octave
 * @typedef {{ seed?: number, t60?: number, wet?: number, modes?: Mode[], dips?: number }} RoomOptions
 *   t60 of the reverberation at 1 kHz; wet: its level against the direct sound, dB
 */

/**
 * An impulse response: the direct sound, reverberation as decaying noise (longer below, shorter above) and the modes.
 * @param {number} rate @param {RoomOptions} o
 */
export function impulse(rate, o) {
  const r = random(o.seed ?? 1), t60 = o.t60 ?? 1.2, wet = 10 ** ((o.wet ?? -4) / 20);
  const modes = o.modes ?? [];
  const length = Math.ceil(rate * Math.min(3, Math.max(t60 * 1.3, ...modes.map((m) => m.t60)) * 0.9));
  const h = new Float64Array(length);
  // three bands of noise, each with its own decay
  for (const [lo, hi, k] of [[0, 250, 1.35], [250, 2500, 1], [2500, 0, 0.55]]) {
    const hp = new Biquad(), lp = new Biquad();
    if (lo) hp.highpass(rate, lo);
    if (hi) lp.lowpass(rate, hi);
    const fall = Math.exp(-6.91 / (t60 * k * rate)), level = wet * Math.sqrt(13.8 / (t60 * k * rate));
    let e = level;
    const start = Math.round(0.012 * rate);
    for (let i = start; i < length; i++) { h[i] += lp.run(hp.run(r.gauss() * e)); e *= fall; }
  }
  h[0] += 1;
  for (const m of modes) {
    const ring = new Float64Array(length), phase = r.range(0, 2 * Math.PI), fall = Math.exp(-6.91 / (m.t60 * rate));
    let e = 1;
    for (let i = 0; i < length; i++) { ring[i] = e * Math.sin((2 * Math.PI * m.hz * i) / rate + phase); e *= fall; }
    // as strong as it takes to stand `gain` above its surroundings
    const base = [0, ...AROUND].map((s) => points(h, rate, m.hz * 2 ** (s / 12)));
    const own = [0, ...AROUND].map((s) => points(ring, rate, m.hz * 2 ** (s / 12)));
    let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) {
      const a = (lo + hi) / 2;
      const [here, ...there] = base.map((b, j) => db(b.reduce((sum, [x, y], p) => sum + (x + a * own[j][p][0]) ** 2 + (y + a * own[j][p][1]) ** 2, 0)));
      if (here - there.reduce((x, y) => x + y, 0) / there.length < m.gain) lo = a; else hi = a;
    }
    for (let i = 0; i < length; i++) h[i] += lo * ring[i];
  }
  return h;
}

const AROUND = [-9, -7, -5, -3, 3, 5, 7, 9];
/** The response at five points within a twelfth of an octave. @param {Float64Array} h @param {number} rate @param {number} hz */
function points(h, rate, hz) {
  return [-2, -1, 0, 1, 2].map((p) => {
    const w = (2 * Math.PI * hz * 2 ** (p / 60)) / rate, c = 2 * Math.cos(w);
    let a = 0, b = 0;
    for (let i = h.length - 1; i >= 0; i--) { const t = h[i] + c * a - b; b = a; a = t; }
    return [a - b * Math.cos(w), b * Math.sin(w)];
  });
}
/** @param {Float64Array} h @param {number} rate @param {number} hz */
const response = (h, rate, hz) => points(h, rate, hz).reduce((sum, [x, y]) => sum + (x * x + y * y) / 5, 0);

/** What the room truly does, dB per fine band: the judge of every finding. @param {Float64Array} h @param {number} rate */
export function truth(h, rate) {
  return Float64Array.from({ length: COUNT }, (_, i) => db(response(h, rate, hzOf(i))));
}
/** @param {Float64Array} t from truth() @param {number} hz */
export function truePeak(t, hz) {
  const c = Math.round(bandOf(hz));
  let best = -99;
  for (let i = Math.max(0, c - 1); i <= Math.min(COUNT - 1, c + 1); i++) {
    let sum = 0, n = 0;
    for (const s of [-9, -8, -7, -6, -5, -4, -3, 3, 4, 5, 6, 7, 8, 9]) if (t[i + s] !== undefined) { sum += t[i + s]; n++; }
    best = Math.max(best, t[i] - sum / n);
  }
  return best;
}
