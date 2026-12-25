import { random } from './rng.js';
import { Biquad } from './filters.js';

/**
 * A small tekno groove, endless: kick, bass, acid line, hats, clap; 12 bars on, 4 bars break without the kick.
 * @typedef {{ seed?: number, bpm?: number, note?: { hz: number, gain: number }, show?: boolean }} GrooveOptions
 *   show: ten bars, two of break, four of build with a hole as the last, a drop: for the eye, not for the bench
 *   note: a loud bass note that never moves (what sounds like a resonance and is none)
 */
export class Groove {
  /** @param {number} rate @param {GrooveOptions} [o] */
  constructor(rate, o = {}) {
    const r = random(o.seed ?? 1);
    this.rate = rate;
    this.r = r;
    this.bpm = o.bpm ?? r.range(150, 185);
    this.note = o.note;
    this.show = o.show ?? false;
    this.gate = 1;
    this.step = Math.round((rate * 60) / this.bpm / 4);
    this.at = 0;
    const root = r.range(41, 58), scale = [0, 0, 3, 5, 7, 8, 10, 12];
    const line = (/** @type {number} */ density) => Array.from({ length: 16 }, () => (r.next() < density ? r.pick(scale) : null));
    this.parts = Array.from({ length: 4 }, () => ({ bass: line(0.7), acid: line(0.8) }));
    this.root = root;
    this.kickHz = r.range(43, 56);
    this.kickTail = r.range(0.09, 0.2);
    this.kick = { t: 1, phase: 0 };
    this.bass = { hz: root, env: 0, phase: 0, f: new Biquad() };
    this.acid = { hz: root * 4, env: 0, phase: 0, f: new Biquad(), cut: 1 };
    this.hat = 0; this.clap = 0; this.steady = 0; this.steadyPhase = 0;
    this.hatF = new Biquad().highpass(rate, 7000);
    this.clapF = new Biquad().band(rate, 1500, 1.2);
    this.bar = 0;
  }
  /** What comes, as the FM-1 tells it: never that a build begins. */
  get position() {
    const inRound = this.bar % 16, pause = this.show ? 10 : 12;
    return inRound < pause ? { bars: pause - inRound, next: 1 } : { bars: 16 - inRound, next: 3 };
  }
  next() {
    const { rate, step } = this;
    if (this.at % step === 0) this.trigger(Math.floor(this.at / step));
    const inStep = (this.at % step) / step;
    this.at++;
    let y = 0;
    const k = this.kick;
    if (k.t < 0.5) {
      const hz = this.kickHz + 260 * Math.exp(-k.t * 45) + 40 * Math.exp(-k.t * 16);
      k.phase += hz / rate;
      const amp = k.t < 0.06 ? 1 : Math.exp(-(k.t - 0.06) / (this.kickTail * 0.45));
      y += 0.62 * Math.tanh(2.6 * Math.sin(2 * Math.PI * k.phase) * amp) * Math.min(1, k.t * 900);
      k.t += 1 / rate;
    }
    const b = this.bass;
    b.env *= inStep > 0.75 ? 0.9985 : 0.99997;
    b.phase = (b.phase + b.hz / rate) % 1;
    y += 0.28 * b.f.run((2 * b.phase - 1) * b.env);
    const a = this.acid;
    a.env *= 0.99985; a.cut *= 0.9998;
    if ((this.at & 31) === 0) a.f.lowpass(rate, 220 + 2600 * a.cut * (0.4 + 0.6 * this.sweep), 5);
    a.phase = (a.phase + a.hz / rate) % 1;
    y += 0.1 * a.f.run((2 * a.phase - 1) * a.env);
    if (this.note) {
      this.steady *= inStep > 0.8 ? 0.9985 : 1;
      this.steadyPhase += this.note.hz / rate;
      y += this.note.gain * this.steady * Math.sin(2 * Math.PI * this.steadyPhase);
    }
    const noise = this.r.next() * 2 - 1;
    this.hat *= 0.9991; this.clap *= 0.9994;
    y += 0.12 * this.hatF.run(noise * this.hat) + 0.35 * this.clapF.run(noise * this.clap);
    if (this.show) {
      this.gate += ((this.hole ? 0 : 1) - this.gate) * 0.002;
      return (y + this.rise * 0.16 * noise) * 0.6 * this.gate;
    }
    return y * 0.6;
  }
  /** @param {number} n steps since the start */
  trigger(n) {
    const s = n % 16;
    this.bar = Math.floor(n / 16);
    const inRound = this.bar % 16, broken = inRound >= 12;
    if (this.show) {
      const build = inRound >= 12 && inRound < 15;
      this.hole = inRound === 15;
      this.rise = build ? ((inRound - 12) * 16 + s) / 48 : 0;
      if (build && s % (inRound === 14 ? 2 : 4) === 0) this.kick = { t: 0, phase: 0 };
    }
    const part = this.parts[Math.floor(this.bar / 4) % this.parts.length];
    if (s % 4 === 0 && !broken) this.kick = { t: 0, phase: 0 };
    const bass = part.bass[s];
    if (bass !== null && s % 4 !== 0) {
      this.bass.hz = this.root * 2 ** (bass / 12);
      this.bass.env = 1;
      this.bass.f.lowpass(this.rate, 260, 1.5);
    }
    const acid = part.acid[s];
    if (acid !== null) { this.acid.hz = this.root * 4 * 2 ** (acid / 12); this.acid.env = 1; this.acid.cut = 1; }
    this.sweep = 0.5 + 0.5 * Math.sin((2 * Math.PI * n) / 300);
    if (s % 4 === 2) this.hat = 1; else if (s % 2 === 1) this.hat = 0.35;
    if (s % 8 === 4 && inRound >= 4) this.clap = 1;
    if (this.note && s % 4 !== 0) this.steady = 1;
  }
  sweep = 0;
  hole = false;
  rise = 0;
}
