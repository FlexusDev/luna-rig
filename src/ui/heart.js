/**
 * What LUNA feels: kicks, silence, the bars that are left, the limiter; and what of it shows at a moment. No page, no canvas.
 * @typedef {{ pulse: number[], reach: number, left: number, trails: number, flare: number, red: number, dark: number, turn: number,
 *   alone: boolean, count: { next: number, bars: number } | null }} Beat
 *   pulse: 0..1, one per crescent, each a little later; reach: how far a pulse moves them; left: lit part, 0..1; trails: 0 points,
 *   1 closed circles; dark: 1 no signal; turn: of the sky, radians; alone: nothing is heard, she moves by herself
 */
const DROP = 3, MORE = 127;
/** The trails grow over the last bars before a drop: the FM-1 announces no build. */
const TRAIL_BARS = 8;
/** No second flare within this many seconds: far below three flashes a second, whatever comes in. */
export const FLARE_GAP = 1.5;
const FLARE_SECONDS = 0.9, KICK_GAP = 0.22, RISE = 5, SILENT_AFTER = 0.4, LOST_AFTER = 1.5;

export class Heart {
  /** @param {{ calm?: boolean }} [o] calm: less motion is wished for */
  constructor({ calm = false } = {}) {
    this.calm = calm;
    this.low = -120; this.lows = /** @type {number[]} */ ([]); this.lowTop = -120;
    this.y1 = 0; this.y2 = 0;
    this.kick = -Infinity; this.strength = 0;
    this.loudTop = -120; this.quietSince = Infinity; this.heard = -Infinity;
    this.flareAt = -Infinity;
    this.bars = MORE; this.next = 0; this.total = 8;
    this.barAt = 0; this.barSeconds = 1.5; this.told = -Infinity;
    this.limiter = 0;
    this.shown = { trails: 0, red: 0, dark: 0, left: 1, turn: 0, at: NaN };
  }
  /** A block from the microphone. @param {ArrayLike<number>} x @param {number} rate @param {number} time seconds */
  hear(x, rate, time) {
    const k = 1 - Math.exp((-2 * Math.PI * 110) / rate);
    let low = 0, all = 0;
    for (let i = 0; i < x.length; i++) {
      this.y1 += (x[i] - this.y1) * k; this.y2 += (this.y1 - this.y2) * k;
      low += this.y2 * this.y2; all += x[i] * x[i];
    }
    this.bass(10 * Math.log10(low / x.length + 1e-12), time);
    this.loud(10 * Math.log10(all / x.length + 1e-12), time);
  }
  /** The level below some 110 Hz. @param {number} db @param {number} time */
  bass(db, time) {
    this.lowTop = Math.max(db, this.lowTop - 0.05);
    const before = Math.min(...this.lows, db);
    this.lows.push(db);
    if (this.lows.length > 5) this.lows.shift();
    if (db - before < RISE || db < this.lowTop - 12 || db < -60 || time - this.kick < KICK_GAP) return;
    const back = this.quietSince < time - SILENT_AFTER;
    this.kick = time;
    this.strength = Math.min(1, Math.max(0.4, 1 + (db - this.lowTop) / 12));
    this.quietSince = Infinity;
    if (back) this.flare(time);
  }
  /** The level of everything. @param {number} db @param {number} time */
  loud(db, time) {
    this.heard = time;
    this.loudTop = Math.max(db, this.loudTop - 0.02);
    if (db > this.loudTop - 24 && db > -62) this.quietSince = Infinity;
    else if (this.quietSince === Infinity) this.quietSince = time;
  }
  /** What the FM-1 says is to come. @param {{ bars?: number, next?: number, limiter?: number }} s @param {number} time */
  status({ bars = MORE, next = 0, limiter = 0 }, time) {
    const first = this.told === -Infinity;
    this.told = time;
    this.limiter = limiter;
    if (next !== this.next || bars > this.bars) {
      // a countdown is over: what was to come is here. One that breaks off earlier was put off, or the player jumped
      if (!first && this.bars <= 1 && this.next === DROP) this.flare(time);
      this.total = bars;
      this.barAt = time;
    } else if (bars < this.bars) {
      this.barSeconds = Math.min(4, Math.max(0.8, time - this.barAt));
      this.barAt = time;
    }
    if (first) this.total = 2 ** Math.ceil(Math.log2(Math.max(1, bars)));
    this.bars = bars;
    this.next = next;
  }
  /** @param {number} time */
  flare(time) { if (time - this.flareAt >= FLARE_GAP) this.flareAt = time; }
  /** The connection or the microphone is gone: nothing of it may linger. */
  forget() { const { calm, shown } = this; Object.assign(this, new Heart({ calm }), { shown }); }

  /** @param {number} time @returns {Beat} */
  at(time) {
    const { shown: s, calm } = this, dt = Number.isNaN(s.at) ? 0 : Math.min(0.1, Math.max(0, time - s.at));
    s.at = time;
    const toward = (/** @type {number} */ v, /** @type {number} */ to, /** @type {number} */ seconds) => v + (to - v) * (1 - Math.exp(-dt / seconds));
    const alone = time - Math.max(this.heard, this.told) > LOST_AFTER, counting = !alone && time - this.told < LOST_AFTER && this.next > 0 && this.bars < MORE;
    const bars = this.bars - Math.min(1, (time - this.barAt) / this.barSeconds), left = counting ? Math.max(0, Math.min(1, bars / this.total)) : 1;
    const lit = left ** 0.65; // what is left of the last bar can still be seen
    const closing = counting && this.next === DROP;
    const dark = !alone && time - this.quietSince > SILENT_AFTER ? 1 : 0;
    s.trails = toward(s.trails, closing ? Math.max(0, 1 - bars / TRAIL_BARS) : 0, closing ? 0.15 : 0.5);
    s.dark = toward(s.dark, dark, dark ? 0.14 : 0.03);
    s.red = toward(s.red, alone ? 0 : Math.min(1, this.limiter / 4), 0.2);
    // alone she goes through a month in a minute and a half
    s.left = toward(s.left, alone ? 0.55 + 0.45 * Math.cos((2 * Math.PI * time) / 90) : lit, lit > s.left ? 0.06 : 0.12);
    s.turn += calm ? 0 : dt * (0.012 + 0.1 * s.trails);
    const pulse = [0, 1, 2].map((k) => {
      if (alone) return 0.35 + 0.35 * Math.sin((2 * Math.PI * time) / 7 - k * 0.5);
      const since = time - this.kick - (2 - k) * 0.035; // from the inner one outwards
      return since < 0 ? 0 : this.strength * Math.min(1, since / 0.02) * Math.exp(-since / 0.16);
    });
    const since = time - this.flareAt;
    return {
      pulse: calm ? [0.3, 0.3, 0.3] : pulse, reach: calm ? 0 : 1, left: s.left, trails: s.trails, red: s.red, dark: s.dark, turn: s.turn, alone,
      flare: calm || since < 0 || since > FLARE_SECONDS ? 0 : (1 - since / FLARE_SECONDS) ** 2,
      count: counting ? { next: this.next, bars: this.bars } : null,
    };
  }
}
