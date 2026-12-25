import { Convolver } from './convolver.js';
import { Fm1 } from './fm1.js';
import { Groove } from './groove.js';
import { impulse } from './room.js';

const BLOCK = 1024;
export const SIM_RATE = 48000;

/**
 * A whole evening in one object: an FM-1 that plays, a room that rings, a microphone in it. Gives samples like a microphone and is
 * a transport like any other.
 */
export class SimRig {
  /** @param {{ seed?: number, modes?: import('./room.js').Mode[], t60?: number, show?: boolean }} [o] show: see Groove */
  constructor({ seed = 4, show = false, modes = [{ hz: 82, t60: 1.4, gain: 9 }], t60 = 0.9 } = {}) {
    this.groove = new Groove(SIM_RATE, { seed, show });
    this.room = new Convolver(impulse(SIM_RATE, { seed, t60, wet: -7, modes }), BLOCK);
    /** @type {((m: Uint8Array) => void) | null} */ this.toPhone = null;
    this.box = new Fm1(SIM_RATE, (m) => this.toPhone?.(m));
    /** @type {ReturnType<typeof setInterval> | undefined} */ this.timer = undefined;
  }
  /** The next 21 ms at the microphone. */
  block() {
    const x = Float32Array.from({ length: BLOCK }, () => this.groove.next());
    const { bars, next } = this.groove.position;
    this.box.position = { bars, next };
    this.box.run(x);
    return this.room.run(x).map((v) => v * 0.35 + (Math.random() - 0.5) * 4e-4);
  }
  /** Plays in real time, or `speed` times as fast. @param {(samples: Float32Array) => void} hear @param {number} [speed] */
  play(hear, speed = 1) {
    let due = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      if (now - due > 500) due = now - 500; // the page slept: do not catch up
      for (; due < now; due += (BLOCK / SIM_RATE) * 1000 / speed) hear(this.block());
    }, 30);
  }
  stop() { clearInterval(this.timer); }
  /** @returns {import('../link/transport.js').Transport} */
  transport() {
    return {
      name: 'PROBE',
      open: async (on) => { this.toPhone = on.message; },
      send: (messages) => { for (const m of messages) this.box.receive(m); },
      close: () => { this.toPhone = null; },
    };
  }
}
