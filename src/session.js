import { Ear } from './core/ear.js';
import { propose, left } from './core/advice.js';
import { FLAT } from './link/protocol.js';
import { RigLink } from './link/riglink.js';

/** @typedef {import('./core/judge.js').Finding} Finding */
/** @typedef {import('./link/protocol.js').RigEq} RigEq */

const LOOK_MS = 1000, LOW_BANDS = 6;
/** A finding shows once it was there in this many of the last looks, and goes when it is in none: no flicker on the stage. */
const LOOKS = 5, ENOUGH_LOOKS = 3, SAME = 0.17;

/**
 * The app without its page: one microphone (or the trial run), maybe one FM-1, what was found and what was done about it.
 * The sound is changed in `cut`, `compare`, `back` and `restore` only, and those are only called by a tap.
 */
export class Session {
  /** @param {() => void} changed @param {{ now: () => number }} [clock] */
  constructor(changed, clock = performance) {
    this.changed = changed;
    this.clock = clock;
    /** @type {Ear | null} */ this.ear = null;
    /** @type {RigLink | null} */ this.link = null;
    /** @type {((m: Uint8Array) => void) | null} what the FM-1 says that is not the rig's: SPUR */ this.other = null;
    /** @type {import('./core/ear.js').Picture | null} */ this.picture = null;
    /** @type {Finding[][]} */ this.looks = [];
    /** @type {Finding[]} */ this.findings = [];
    this.chosen = 0;
    /** without an FM-1: what the player says they set by hand @type {RigEq} */ this.byHand = { ...FLAT };
    /** what `back` took away @type {RigEq | null} */ this.before = null;
    this.lastLook = -Infinity;
    this.lowBands = new Float64Array(LOW_BANDS);
    /** feels the beat, if the page has a moon @type {import('./ui/heart.js').Heart | null} */ this.heart = null;
  }
  /** @param {number} rate @param {((hz: number) => number) | undefined} [correction] */
  listen(rate, correction) {
    this.ear = new Ear(rate, { correction });
    this.startOver();
  }
  /** @param {ArrayLike<number>} samples */
  hear(samples) {
    if (!this.ear) return;
    this.ear.hear(samples);
    this.heart?.hear(samples, this.ear.listener.rate, this.clock.now() / 1000);
    if (this.clock.now() - this.lastLook < LOOK_MS) return;
    this.lastLook = this.clock.now();
    this.look();
  }
  look() {
    if (!this.ear) return;
    this.picture = this.ear.picture();
    this.looks.push(this.picture.findings);
    if (this.looks.length > LOOKS) this.looks.shift();
    const worst = this.findings[this.chosen];
    this.findings = steadyOf(this.looks);
    // the finger is on its way to the button: the same finding stays under it
    const same = worst ? this.findings.findIndex((f) => near(f, worst)) : 0;
    this.chosen = Math.max(0, same);
    this.changed();
  }
  /** Listen anew: another place, or a sound changed for the microphone alone. */
  startOver() {
    this.ear?.forget();
    this.looks = [];
    this.findings = [];
    this.chosen = 0;
    this.changed();
  }

  /** @param {import('./link/transport.js').Transport} transport */
  async connect(transport) {
    this.disconnect();
    const link = new RigLink(transport, {
      band: (index, db) => { this.ear?.fm1Band(index, db); this.feel(index, db); },
      other: (m) => this.other?.(m),
      change: () => { this.heart?.status(link.status, this.clock.now() / 1000); this.changed(); },
      closed: () => { if (this.link === link) { this.link = null; this.heart?.forget(); this.changed(); } },
    }, this.clock);
    await link.open();
    this.link = link;
    this.changed();
  }
  disconnect() { if (this.link) this.heart?.forget(); this.link?.close(); this.link = null; this.changed(); }
  /** Without a microphone the beat comes from the FM-1's lowest bands, up to 120 Hz. @param {number} index @param {number} db */
  feel(index, db) {
    if (!this.heart || this.ear) return;
    this.lowBands[index] = 10 ** (db / 10);
    if (index !== LOW_BANDS - 1) return;
    const time = this.clock.now() / 1000;
    this.heart.bass(10 * Math.log10(this.lowBands.reduce((a, b) => a + b, 1e-13)), time);
    this.heart.loud(this.link?.status.loudness ?? -127, time);
  }

  get eq() { return this.link ? this.link.eq : this.byHand; }
  get finding() { return this.findings[this.chosen] ?? null; }
  get withFm1() { return this.picture?.withFm1 ?? false; }
  get proposal() { return this.finding ? propose(this.findings, this.chosen, this.eq, this.withFm1) : null; }
  /** dB still standing out at the finding shown */
  get rest() { return this.finding ? left(this.finding, this.eq, this.withFm1) : 0; }
  get isFlat() {
    const e = this.eq;
    return e.ringCut === 0 && e.lowCut === 0 && !e.bypass && [e.low, e.mid, e.high].every((v) => Math.abs(v) < 0.05);
  }
  get canSend() { return this.link?.ready ?? false; }

  /** @param {number} index */
  choose(index) { this.chosen = index; this.changed(); }
  /** Do what is proposed (or, without an FM-1, take note that the player has done it by hand). */
  cut() {
    const p = this.proposal;
    if (p) this.apply(p.change);
  }
  /** @param {boolean} asBefore true: hear it without the rig EQ */
  compare(asBefore) { if (this.link) this.apply({ bypass: asBefore }); }
  /** Everything flat. What was there can be had back once. */
  back() {
    if (this.isFlat) return;
    this.before = { ...this.eq, bypass: false };
    this.apply({ ...FLAT, ringHz: this.eq.ringHz });
  }
  restore() {
    if (!this.before) return;
    this.apply(this.before);
    this.before = null;
  }
  /** @param {Partial<RigEq>} change */
  apply(change) {
    if (this.link) this.link.set(change); else this.byHand = { ...this.byHand, ...change };
    // the microphone alone hears the cut as part of the room
    if (!this.withFm1) this.startOver(); else this.changed();
  }
}

const near = (/** @type {Finding} */ a, /** @type {Finding} */ b) => Math.abs(Math.log2(a.hz / b.hz)) < SAME;

/** Findings that are there look after look, their numbers averaged, the worst first. @param {Finding[][]} looks */
export function steadyOf(looks) {
  /** @type {Finding[][]} */ const groups = [];
  for (const look of looks) for (const f of look) {
    const g = groups.find((g) => near(g[g.length - 1], f));
    if (g) g.push(f); else groups.push([f]);
  }
  const mean = (/** @type {Finding[]} */ g, /** @type {keyof Finding} */ k) => g.reduce((s, f) => s + f[k], 0) / g.length;
  return groups.filter((g) => g.length >= ENOUGH_LOOKS)
    .map((g) => ({ hz: mean(g, 'hz'), amount: mean(g, 'amount'), sure: mean(g, 'sure') }))
    .sort((a, b) => b.amount * b.sure - a.amount * a.sure).slice(0, 3);
}
