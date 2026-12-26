/**
 * Where a film lies on the rendered sound: both are turned into curves of how suddenly it gets louder, and the curves are laid over
 * each other. No page, no files. The film's own sound is a room, a crowd and a phone's microphone, so only the attacks are compared.
 */
export const STEP = 0.005;
const WINDOW = 20 / STEP, REACH = 0.7 / STEP;

const BANDS = 3;

/** Sound in, in pieces of any size; three curves out (all of it, its low part, its high part), one value every STEP seconds. */
export class Onsets {
  /** @param {number} rate */
  constructor(rate) {
    this.rate = rate;
    this.count = 0; this.last = 0;
    this.edge = Math.round(STEP * rate);
    this.under = [1 - Math.exp(-6.283 * 800 / rate), 1 - Math.exp(-6.283 * 3000 / rate)];
    this.low = 0; this.mid = 0; this.lastLow = 0;
    this.sum = new Float64Array(BANDS); this.one = new Float64Array(BANDS); this.two = new Float64Array(BANDS); this.slow = new Float64Array(BANDS).fill(NaN);
    /** @type {number[][]} */ this.curves = Array.from({ length: BANDS }, () => []);
  }
  get length() { return this.curves[0].length; }
  /** @param {ArrayLike<number>} mono -1 .. 1 */
  add(mono) {
    const { sum, one, two, slow, curves, under } = this;
    for (let i = 0; i < mono.length; i++) {
      const x = mono[i], d = x - this.last; // (the difference: a phone hears no sub)
      this.last = x;
      this.low += (x - this.low) * under[0]; this.mid += (x - this.mid) * under[1];
      const l = this.low - this.lastLow, h = x - this.mid;
      this.lastLow = this.low;
      sum[0] += d * d; sum[1] += l * l; sum[2] += h * h;
      if (++this.count < this.edge) continue;
      for (let b = 0; b < BANDS; b++) {
        // over three steps, not one: else it matters where in a step an attack falls, and a wrong beat can fit better than the right one
        const loud = Math.log(two[b] + 2 * one[b] + sum[b] + 1e-6);
        if (Number.isNaN(slow[b])) slow[b] = loud;
        curves[b].push(Math.max(0, loud - slow[b]));
        slow[b] += (loud - slow[b]) * 0.15;
        two[b] = one[b]; one[b] = sum[b]; sum[b] = 0;
      }
      this.edge = Math.round((this.length + 1) * STEP * this.rate);
    }
  }
}

/** how alike a piece of `a` and the piece of `b` at `at` are, 0 where there is too little of either @param {ArrayLike<number>} a @param {number} from @param {number} n @param {ArrayLike<number>} b @param {number} at */
function alike(a, from, n, b, at) {
  let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, m = 0;
  for (let i = 0; i < n; i++) {
    const y = b[at + i];
    if (y === undefined) continue;
    const x = a[from + i];
    sa += x; sb += y; aa += x * x; bb += y * y; ab += x * y; m++;
  }
  if (m < n / 2) return 0;
  const va = aa - sa * sa / m, vb = bb - sb * sb / m;
  return va > 1e-9 && vb > 1e-9 ? (ab - sa * sb / m) / Math.sqrt(va * vb) : 0;
}

/**
 * @param {Onsets} film @param {Onsets} sound
 * @param {number} guess seconds of the sound at the film's beginning, as the radio's clock has it
 * @returns {{ lead: number, rate: number, likeness: number } | null} sound time = lead + film time * rate; null: nothing to go by
 */
export function match(film, sound, guess) {
  const n = film.length, g = Math.round(guess / STEP), width = Math.min(WINDOW, n), windows = Math.max(1, Math.floor(n / width));
  if (n < 3 / STEP) return null;
  /** likeness of every window at every place around the guess @type {Float64Array[]} */ const at = [];
  for (let w = 0; w < windows; w++) {
    const row = new Float64Array(2 * REACH + 1);
    for (let b = 0; b < BANDS; b++) for (let k = -REACH; k <= REACH; k++) row[k + REACH] += alike(film.curves[b], w * width, width, sound.curves[b], w * width + g + k) / BANDS;
    at.push(row);
  }
  // two crystals differ by some millionths: over an hour that is a tenth of a second, so the line may lean
  const lean = n * STEP > 60 ? 200 : 0;
  let best = { score: 0, k: 0, ppm: 0, likeness: 0 };
  const value = (/** @type {number} */ k, /** @type {number} */ ppm) => {
    let sum = 0;
    for (let w = 0; w < windows; w++) sum += at[w][Math.round(k + (w + 0.5) * width * ppm / 1e6) + REACH] ?? 0;
    return sum / windows;
  };
  for (let ppm = -lean; ppm <= lean; ppm += 10) {
    for (let k = -REACH; k <= REACH; k++) {
      const likeness = value(k, ppm), far = k * STEP; // a beat further on looks nearly as good: if in doubt the nearer one
      const score = likeness * Math.exp(-far * far / 2) * (1 - Math.abs(ppm) / 20000);
      if (score > best.score) best = { score, k, ppm, likeness };
    }
  }
  if (best.likeness < Math.max(0.12, 8 / Math.sqrt(n))) return null;
  const l = value(best.k - 1, best.ppm), r = value(best.k + 1, best.ppm), bend = l - 2 * best.likeness + r;
  const between = bend < 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * bend))) : 0;
  return { lead: (g + best.k + between) * STEP, rate: 1 + best.ppm / 1e6, likeness: best.likeness };
}

/**
 * The radio's clock: the FM-1 says how far it has played, a little late and never early, so the earliest of the last seconds is the
 * one to believe.
 */
export class Clock {
  constructor() {
    /** @type {{ now: number, late: number }[]} */ this.heard = [];
  }
  /** @param {number} now ms @param {number} seconds of the performance */
  hear(now, seconds) {
    this.heard.push({ now, late: now / 1000 - seconds });
    while (this.heard[0].now < now - 12_000) this.heard.shift();
  }
  /** seconds of the performance at this moment; null: nothing heard @param {number} now ms */
  at(now) { return this.heard.length ? now / 1000 - Math.min(...this.heard.map((h) => h.late)) : null; }
}
