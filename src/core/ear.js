import { COUNT, db } from './bands.js';
import { weigh } from './evidence.js';
import { Falls } from './falls.js';
import { judge } from './judge.js';
import { Listener, TICK } from './listener.js';
import { Reference } from './reference.js';
import { solveRoom } from './solve.js';

/** @typedef {import('./judge.js').Finding} Finding */
/**
 * @typedef {{
 *   curve: Float64Array, level: Float64Array, findings: Finding[], steadyTones: number[], seconds: number,
 *   withFm1: boolean, match: number, sound: 'ok' | 'clipped' | 'quiet', peakDb: number, rmsDb: number }} Picture
 *   curve: how far each band stands out, dB; level: the microphone's spectrum, dB; seconds: listened to so far
 */

/** Seconds a moment lasts, how many are kept, how many it takes to say anything. */
const MOMENT = 1, MOST = 36, LEAST = 8;
const QUIET_DB = -62, MATCH = 0.3;

/** Everything that is measured, from samples and the FM-1's bands to findings. Knows neither page nor MIDI. */
export class Ear {
  /** @param {number} rate @param {{ correction?: (hz: number) => number }} [o] correction: the microphone's error in dB, taken off */
  constructor(rate, o = {}) {
    const { correction } = o;
    this.listener = new Listener(rate);
    this.gain = Float64Array.from(this.listener.fine, (b) => (correction ? 10 ** (-correction(Math.sqrt(b.lo * b.hi)) / 10) : 1));
    this.reference = new Reference();
    this.falls = new Falls(this.listener.tickSeconds);
    /** @type {{ fine: Float64Array, fm1: Float64Array | null }[]} */
    this.moments = [];
    /** @type {Float64Array | null} */
    this.room = null;
    this.sum = new Float64Array(COUNT);
    this.ticks = 0;
    this.time = 0;
    this.shown = new Float64Array(COUNT).fill(NaN);
    /** @type {{ peak: number, rms: number, clipped: number }[]} */
    this.recent = [];
  }
  /** @param {ArrayLike<number>} samples */
  hear(samples) { this.listener.feed(samples, () => this.tick()); }
  /** @param {number} index @param {number} level dB */
  fm1Band(index, level) { this.reference.band(index, level, this.time); }

  tick() {
    const { listener: l, gain, sum, shown } = this, seconds = l.tickSeconds;
    this.time += seconds;
    this.reference.tick(l.shortCoarse, this.time, seconds);
    this.recent.push(l.tick);
    if (this.recent.length * seconds > 2) this.recent.shift();
    if (20 * Math.log10(l.tick.rms + 1e-9) > QUIET_DB) this.falls.add(l.short);
    const blend = 1 - Math.exp(-seconds / 1.2);
    for (let i = 0; i < COUNT; i++) {
      const p = l.long[i] * gain[i], y = db(p);
      sum[i] += p;
      shown[i] = Number.isNaN(shown[i]) ? y : shown[i] + (y - shown[i]) * blend;
    }
    if (++this.ticks * seconds >= MOMENT) this.endMoment();
  }
  endMoment() {
    const n = this.ticks, moment = { fine: this.sum.map((s) => db(s / n)), fm1: this.reference.take() };
    this.sum.fill(0);
    this.ticks = 0;
    // the long windows are full only after a while
    if (this.time < 2 || this.sound() === 'quiet') return;
    this.moments.push(moment);
    if (this.moments.length > MOST) this.moments.shift();
  }
  /** Begin anew: another place, another room. */
  forget() {
    this.moments = [];
    this.room = null;
    this.falls = new Falls(this.listener.tickSeconds);
  }
  /** @returns {Picture['sound']} */
  sound() {
    if (this.recent.length === 0) return 'quiet';
    const clipped = this.recent.reduce((n, t) => n + t.clipped, 0), rms = Math.max(...this.recent.map((t) => t.rms));
    if (clipped > this.recent.length * TICK * 0.0005) return 'clipped';
    return 20 * Math.log10(rms + 1e-9) < QUIET_DB ? 'quiet' : 'ok';
  }
  /** Peaks with their evidence, before anyone judges them. */
  evidence() {
    /** @type {import('./solve.js').Moment[]} */
    const known = [];
    for (const { fine, fm1 } of this.moments) if (fm1) known.push({ fine, fm1 });
    const { follow, match } = this.reference.match(), quickest = this.falls.quickest();
    const withFm1 = known.length >= LEAST && known.length * 2 >= this.moments.length && match >= MATCH;
    if (!withFm1) return { withFm1, match, ...weigh({ moments: this.moments, quickest }) };
    const room = solveRoom(known, this.room);
    this.room = room.gain;
    return { withFm1, match, ...weigh({ moments: this.moments, quickest, room, follow }) };
  }
  /** @returns {Picture} */
  picture() {
    const { curve, peaks, withFm1, match } = this.evidence();
    const peak = Math.max(0, ...this.recent.map((t) => t.peak)), rms = Math.max(0, ...this.recent.map((t) => t.rms));
    const { findings, steadyTones } = this.moments.length < LEAST ? { findings: [], steadyTones: [] } : judge(peaks, withFm1);
    return {
      curve, level: this.shown, findings, steadyTones, seconds: this.moments.length * MOMENT, withFm1, match, sound: this.sound(),
      peakDb: 20 * Math.log10(peak + 1e-9), rmsDb: 20 * Math.log10(rms + 1e-9),
    };
  }
}
