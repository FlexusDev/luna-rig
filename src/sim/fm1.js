import { FM1_COUNT, FM1_OCTAVES, fm1Hz } from '../core/bands.js';
import { RING_Q } from '../core/advice.js';
import { CC, FLAT, VERSION, control, parse, settingsToMidi } from '../link/protocol.js';
import { Biquad } from './filters.js';

/** As rig_eq() in the FM-1's firmware has them (dsp.c, branch v5). */
const SHAPE = { lowHz: 120, midHz: 1000, midQ: 1 / 1.4, highHz: 4000 };
const SILENT_AFTER = 6;

/**
 * The FM-1's side of PROTOCOL.md: takes the music, puts the rig EQ on it, measures its 24 bands about 8 times a second.
 * It answers MIDI with MIDI, as the box would.
 */
export class Fm1 {
  /** @param {number} rate @param {(message: Uint8Array) => void} send */
  constructor(rate, send) {
    this.rate = rate;
    this.send = send;
    /** @type {import('../link/protocol.js').RigEq} */
    this.eq = { ...FLAT };
    this.position = { bars: 127, next: 0 };
    this.meter = Array.from({ length: FM1_COUNT }, (_, i) => new Biquad().band(rate, fm1Hz(i), 1 / (2 ** (FM1_OCTAVES / 2) - 2 ** (-FM1_OCTAVES / 2))));
    this.sums = new Float64Array(FM1_COUNT);
    this.every = Math.round(rate / 8);
    this.count = 0;
    this.time = 0;
    this.heard = -Infinity;
    this.frames = 0;
    this.square = 0;
    this.limited = 1;
    this.setFilters();
  }
  setFilters() {
    const { rate, eq } = this;
    const on = !eq.bypass;
    this.chain = [
      ...(on && eq.ringCut > 0 ? [new Biquad().peak(rate, eq.ringHz, RING_Q, -eq.ringCut)] : []),
      ...(on && eq.low !== 0 ? [new Biquad().shelf(rate, SHAPE.lowHz, eq.low, 1)] : []),
      ...(on && eq.mid !== 0 ? [new Biquad().peak(rate, SHAPE.midHz, SHAPE.midQ, eq.mid)] : []),
      ...(on && eq.high !== 0 ? [new Biquad().shelf(rate, SHAPE.highHz, eq.high, -1)] : []),
      ...(on && eq.lowCut > 0 ? [new Biquad().highpass(rate, eq.lowCut)] : []),
    ];
  }
  /** @param {Uint8Array} message */
  receive(message) {
    const m = parse(message);
    if (m?.kind === 'hello') {
      this.heard = this.time;
      this.send(control(CC.HELLO, VERSION));
      this.sendSettings(this.eq);
    } else if (m?.kind === 'setting') {
      Object.assign(this.eq, m.eq);
      this.setFilters();
      this.sendSettings(m.eq);
    }
  }
  /** @param {Partial<import('../link/protocol.js').RigEq>} eq */
  sendSettings(eq) { for (const m of settingsToMidi(eq)) this.send(m); }
  /** @param {Float32Array} x is changed in place */
  run(x) {
    for (let i = 0; i < x.length; i++) {
      let y = x[i];
      for (const f of this.chain ?? []) y = f.run(y);
      const over = Math.abs(y) * this.limited;
      if (over > 0.95) this.limited *= 0.95 / over; else this.limited += (1 - this.limited) * 0.0002;
      y *= this.limited;
      x[i] = y;
      this.square += y * y;
      for (let b = 0; b < FM1_COUNT; b++) this.sums[b] += this.meter[b].run(y) ** 2;
      if (++this.count === this.every) this.report();
    }
  }
  report() {
    this.time += this.count / this.rate;
    if (this.time - this.heard < SILENT_AFTER) {
      const value = (/** @type {number} */ square) => Math.min(127, Math.max(0, Math.round(127 + 10 * Math.log10(square / this.count + 1e-13))));
      for (let b = 0; b < FM1_COUNT; b++) this.send(control(CC.BANDS + b, value(this.sums[b])));
      this.send(control(CC.LOUDNESS, value(this.square)));
      this.send(control(CC.LIMITER, Math.min(127, Math.round(-20 * Math.log10(this.limited) * 4))));
      if (this.frames++ % 4 === 0) {
        this.send(control(CC.BATTERY, 75));
        this.send(control(CC.CPU, 61));
        this.send(control(CC.BARS, this.position.bars));
        this.send(control(CC.NEXT, this.position.next));
      }
    } else if (this.eq.bypass) { // a phone that dies leaves the rig its EQ
      this.eq.bypass = false;
      this.setFilters();
    }
    this.sums.fill(0);
    this.square = 0;
    this.count = 0;
  }
}
