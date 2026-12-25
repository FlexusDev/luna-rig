import { COUNT, db } from './bands.js';

/**
 * How fast each band ever falls. Music can end a note as abruptly as it likes, but a band that rings cannot follow: so the
 * quickest falls seen in a band tell of the room, not of the music. From every half second the quickest one is kept.
 */
const LAG_SECONDS = 0.13, WINDOW_SECONDS = 0.5, KEEP = 60, NEAR_TOP = 10;

export class Falls {
  /** @param {number} tickSeconds */
  constructor(tickSeconds) {
    this.lag = Math.round(LAG_SECONDS / tickSeconds);
    this.window = Math.round(WINDOW_SECONDS / tickSeconds);
    /** @type {Float64Array[]} levels, newest last */ this.past = [];
    /** @type {Float64Array[]} per half second */ this.kept = [];
    this.best = new Float64Array(COUNT);
    this.top = new Float64Array(COUNT).fill(-200);
    this.ticks = 0;
  }
  /** @param {Float64Array} power short windows */
  add(power) {
    const now = power.map(db);
    this.past.push(now);
    if (this.past.length <= this.lag) return;
    const from = /** @type {Float64Array} */ (this.past.shift());
    for (let b = 0; b < COUNT; b++) {
      // a fall counts from near the top: further down there is only the noise
      this.top[b] = Math.max(from[b], this.top[b] - 0.15);
      if (from[b] > this.top[b] - NEAR_TOP) this.best[b] = Math.max(this.best[b], from[b] - now[b]);
    }
    if (++this.ticks % this.window) return;
    this.kept.push(this.best);
    this.best = new Float64Array(COUNT);
    if (this.kept.length > KEEP) this.kept.shift();
  }
  /** The typical quickest fall per band in dB; NaN before there is anything to say. */
  quickest() {
    const n = this.kept.length;
    return Float64Array.from({ length: COUNT }, (_, b) => (n < 8 ? NaN : this.kept.map((k) => k[b]).sort((x, y) => x - y)[Math.floor(n * 0.6)]));
  }
}
