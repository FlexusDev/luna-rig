import { Quarter, Ring, Spectrum } from './fft.js';
import { COUNT, FM1_COUNT, FM1_OCTAVES, PER_OCTAVE, between, fm1Hz, hzOf } from './bands.js';

/**
 * Samples in, band powers out. Three copies of the signal, each a quarter of the rate of the one before, so that a window can be
 * long where the bands are narrow (1.4 s below 300 Hz) and short where they are wide.
 * Two views: `long` windows say how loud a band is, `short` ones how fast it falls.
 */
const TIERS = [
  { below: 300, long: 4096, short: 512, every: 8 },
  { below: 2000, long: 4096, short: 512, every: 4 },
  { below: Infinity, long: 4096, short: 1024, every: 2 },
];
export const TICK = 1024;

export class Listener {
  /** @param {number} rate samples a second */
  constructor(rate) {
    this.rate = rate;
    this.tickSeconds = TICK / rate;
    this.quarter = [new Quarter(), new Quarter()];
    this.tiers = TIERS.map((t, i) => {
      const r = rate / [16, 4, 1][i];
      return { ...t, ring: new Ring(8192), longFft: new Spectrum(t.long), shortFft: new Spectrum(t.short), longBin: r / t.long, shortBin: r / t.short };
    });
    const half = 2 ** (0.5 / PER_OCTAVE), wide = 2 ** (1 / PER_OCTAVE), coarse = 2 ** (FM1_OCTAVES / 2);
    const tierOf = (/** @type {number} */ hz) => TIERS.findIndex((t) => hz < t.below);
    this.fine = Array.from({ length: COUNT }, (_, i) => {
      const hz = hzOf(i);
      return { tier: tierOf(hz), lo: hz / half, hi: hz * half, wlo: hz / wide, whi: hz * wide };
    });
    this.coarse = Array.from({ length: FM1_COUNT }, (_, i) => {
      const hz = fm1Hz(i);
      return { tier: tierOf(hz), lo: hz / coarse, hi: hz * coarse };
    });
    /** mean square per fine band, long windows; new at different ticks per tier */
    this.long = new Float64Array(COUNT);
    /** the FM-1's bands, short windows */
    this.shortCoarse = new Float64Array(FM1_COUNT);
    /** fine bands, twice as wide, short windows; new at every tick */
    this.short = new Float64Array(COUNT);
    this.ticks = 0;
    this.count = 0;
    this.peak = 0;
    this.square = 0;
    this.flat = 0;
    this.last = 0;
    /** level facts of the tick just done */
    this.tick = { peak: 0, rms: 0, clipped: 0 };
  }

  /**
   * @param {ArrayLike<number>} samples
   * @param {() => void} onTick called after every TICK samples, when `long` and `short` are up to date
   */
  feed(samples, onTick) {
    const [low, mid, full] = this.tiers;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      full.ring.push(x);
      if (this.quarter[0].push(x, mid.ring)) this.quarter[1].push(mid.ring.data[(mid.ring.head - 1) & mid.ring.mask], low.ring);
      const a = Math.abs(x);
      if (a > this.peak) this.peak = a;
      this.square += x * x;
      // an overloaded microphone shows as full scale, or as a flat top somewhat below it
      if (a > 0.985 || (a > 0.25 && x === this.last)) this.flat++;
      this.last = x;
      if (++this.count === TICK) { this.endTick(); onTick(); }
    }
  }

  endTick() {
    this.tick = { peak: this.peak, rms: Math.sqrt(this.square / TICK), clipped: this.flat };
    this.count = this.peak = this.square = this.flat = 0;
    this.ticks++;
    const spectra = this.tiers.map((t) => ({
      long: this.ticks % t.every === 0 ? t.longFft.of(t.ring) : null,
      short: t.shortFft.of(t.ring),
    }));
    for (let i = 0; i < COUNT; i++) {
      const b = this.fine[i], t = this.tiers[b.tier], s = spectra[b.tier];
      if (s.long) this.long[i] = between(s.long, t.longBin, b.lo, b.hi);
      this.short[i] = between(s.short, t.shortBin, b.wlo, b.whi);
    }
    for (let i = 0; i < FM1_COUNT; i++) {
      const b = this.coarse[i], t = this.tiers[b.tier], s = spectra[b.tier];
      this.shortCoarse[i] = between(s.short, t.shortBin, b.lo, b.hi);
    }
  }
}
