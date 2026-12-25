import { FM1_COUNT } from '../core/bands.js';

/** PROTOCOL.md, version 1: control changes on channel 16, both ways. */
export const VERSION = 1, CHANNEL = 15;
export const CC = {
  RING_HZ: 20, RING_CUT: 21, LOW: 22, MID: 23, HIGH: 24, LOW_CUT: 25, BYPASS: 26,
  BANDS: 40, LOUDNESS: 70, LIMITER: 71, BATTERY: 72, CPU: 73, BARS: 74, NEXT: 75, HELLO: 102,
};
export const HELLO_EVERY = 2000;

/**
 * The rig EQ in human units.
 * @typedef {{ ringHz: number, ringCut: number, low: number, mid: number, high: number, lowCut: number, bypass: boolean }} RigEq
 *   ringCut 0..18 dB of cut; low, mid, high -12..+6 dB; lowCut 0 (off) or 20..60 Hz
 */
/** @type {Readonly<RigEq>} */
export const FLAT = Object.freeze({ ringHz: 1000, ringCut: 0, low: 0, mid: 0, high: 0, lowCut: 0, bypass: false });

const clamp = (/** @type {number} */ v, lo = 0, hi = 127) => Math.min(hi, Math.max(lo, Math.round(v)));
const toZone = (/** @type {number} */ d) => clamp(d <= 0 ? 64 + (d * 64) / 12 : 64 + (d * 63) / 6);
const fromZone = (/** @type {number} */ v) => (v <= 64 ? ((v - 64) * 12) / 64 : ((v - 64) * 6) / 63);

/** @type {{ [K in keyof RigEq]: { cc: number, to: (x: RigEq[K]) => number, from: (v: number) => RigEq[K] } }} */
export const SETTINGS = {
  ringHz: { cc: CC.RING_HZ, to: (hz) => clamp((Math.log2(hz / 60) / 7.06) * 127), from: (v) => 60 * 2 ** ((v / 127) * 7.06) },
  ringCut: { cc: CC.RING_CUT, to: (d) => clamp((d / 18) * 127), from: (v) => (v / 127) * 18 },
  low: { cc: CC.LOW, to: toZone, from: fromZone },
  mid: { cc: CC.MID, to: toZone, from: fromZone },
  high: { cc: CC.HIGH, to: toZone, from: fromZone },
  lowCut: { cc: CC.LOW_CUT, to: (hz) => (hz < 20 ? 0 : clamp(1 + ((hz - 20) / 40) * 126, 1)), from: (v) => (v === 0 ? 0 : 20 + ((v - 1) / 126) * 40) },
  bypass: { cc: CC.BYPASS, to: (on) => (on ? 127 : 0), from: (v) => v >= 64 },
};
export const NAMES = /** @type {(keyof RigEq)[]} */ (Object.keys(SETTINGS));

/** @param {number} cc @param {number} value */
export const control = (cc, value) => Uint8Array.of(0xb0 | CHANNEL, cc, value);

/** Settings as messages; the frequency goes before the cut, so that a cut never lands on the old one. @param {Partial<RigEq>} eq */
export function settingsToMidi(eq) {
  return NAMES.filter((n) => eq[n] !== undefined).map((n) => control(SETTINGS[n].cc, /** @type {(x: any) => number} */ (SETTINGS[n].to)(eq[n])));
}

/**
 * @typedef {{ kind: 'hello', version: number }
 *   | { kind: 'setting', eq: Partial<RigEq> }
 *   | { kind: 'band', index: number, db: number }
 *   | { kind: 'status', name: 'loudness' | 'limiter' | 'battery' | 'cpu' | 'bars' | 'next', value: number }} Incoming
 */
/** @param {Uint8Array} m one MIDI message @returns {Incoming | null} null: not ours */
export function parse(m) {
  if (m.length !== 3 || m[0] !== (0xb0 | CHANNEL)) return null;
  const [, cc, v] = m;
  if (cc === CC.HELLO) return { kind: 'hello', version: v };
  if (cc >= CC.BANDS && cc < CC.BANDS + FM1_COUNT) return { kind: 'band', index: cc - CC.BANDS, db: v - 127 };
  const name = NAMES.find((n) => SETTINGS[n].cc === cc);
  if (name) return { kind: 'setting', eq: { [name]: SETTINGS[name].from(v) } };
  switch (cc) {
    case CC.LOUDNESS: return { kind: 'status', name: 'loudness', value: v - 127 };
    case CC.LIMITER: return { kind: 'status', name: 'limiter', value: v / 4 };
    case CC.BATTERY: return { kind: 'status', name: 'battery', value: v > 100 ? -1 : Math.round(v / 25) }; // it knows bars only: 5, 25, 50, 75, 95
    case CC.CPU: return { kind: 'status', name: 'cpu', value: v };
    case CC.BARS: return { kind: 'status', name: 'bars', value: v };
    case CC.NEXT: return { kind: 'status', name: 'next', value: v };
    default: return null;
  }
}
