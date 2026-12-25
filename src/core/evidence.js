import { COUNT, FIRST, LAST, hzOf } from './bands.js';
import { nearestFm1 } from './solve.js';

/**
 * A peak and what speaks for it.
 * @typedef {{ hz: number, amount: number, heard: number, steady: number, spread: number, slower: number, fall: number,
 *   share: number, follow: number }} Peak
 *   amount: dB over its surroundings, in the room if the FM-1 is known, else in what the microphone hears; heard: always the latter;
 *   steady: share of the moments in which it stands out; spread: how much that moves, dB; slower: how many times slower it falls
 *   than its neighbours, as log2; fall: its quickest fall, dB; share, follow: see solve.js and reference.js, NaN without the FM-1
 */
const NEAR = 3, FAR = 9;

/** What stands `NEAR`..`FAR` bands away on both sides, as a straight line through it. @param {ArrayLike<number>} v @param {number} b */
export function surroundings(v, b) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let d = -FAR; d <= FAR; d++) {
    if (Math.abs(d) < NEAR) continue;
    const y = v[b + d];
    if (y === undefined || Number.isNaN(y)) continue;
    n++; sx += d; sy += y; sxx += d * d; sxy += d * y;
  }
  if (n < 4) return NaN;
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return (sy - slope * sx) / n;
}
/** A curve against its surroundings. @param {Float64Array} v */
export const standsOut = (v) => v.map((y, b) => y - surroundings(v, b));

/** @param {number[]} list */
const median = (list) => {
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length === 0 ? NaN : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * @param {{ moments: { fine: Float64Array }[], quickest: Float64Array, room?: { gain: Float64Array, share: Float64Array }, follow?: Float64Array }} known
 * @returns {{ curve: Float64Array, peaks: Peak[] }} curve: per band, how far it stands out
 */
export function weigh({ moments, quickest, room, follow }) {
  const each = moments.map((m) => standsOut(m.fine));
  const heard = Float64Array.from({ length: COUNT }, (_, b) => median(each.map((o) => o[b])));
  const curve = room ? standsOut(room.gain) : heard;
  const slow = quickest.map((q) => -Math.log2(Math.max(0.5, q)));
  /** @type {Peak[]} */
  const peaks = [];
  for (let b = FIRST; b <= LAST; b++) {
    const y = curve[b];
    if (!(y > 2) || y < curve[b - 1] || y < curve[b + 1]) continue;
    const bend = curve[b - 1] - 2 * y + curve[b + 1];
    const at = b + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (curve[b - 1] - curve[b + 1]) / (2 * bend))) : 0);
    const here = each.map((o) => Math.max(o[b - 1], o[b], o[b + 1])).sort((p, q) => p - q);
    peaks.push({
      hz: hzOf(at), amount: y, heard: Math.max(heard[b - 1], heard[b], heard[b + 1]),
      steady: here.filter((v) => v > 1.5).length / here.length,
      spread: here[Math.floor(here.length * 0.8)] - here[Math.floor(here.length * 0.2)],
      slower: Math.max(slow[b - 1], slow[b], slow[b + 1]) - surroundings(slow, b),
      fall: quickest[b],
      share: room ? Math.max(room.share[b - 1], room.share[b], room.share[b + 1]) : NaN,
      follow: follow ? follow[nearestFm1(b)] : NaN,
    });
  }
  return { curve, peaks };
}
