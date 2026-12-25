import { COUNT, FM1_COUNT, FM1_OCTAVES, fm1Hz, hzOf } from './bands.js';

/**
 * What the room does to each fine band, from what the microphone hears in fine bands and what the FM-1 played in 24 wide ones.
 *
 * The room turns the played power S(b) into the heard Y(b) = G(b) S(b). The FM-1 reports R(i) = sum of W(i,b) S(b). So
 *     R(i, t) = sum over b of W(i,b) Y(b, t) g(b),   g = 1 / G,
 * linear in g. One moment has 24 equations for 104 unknowns, but the notes move and the room does not: some twenty moments
 * settle it. A loud bass note is loud on both sides and leaves g alone; a room mode is loud on one side only.
 * Solved by multiplicative steps (g stays positive) with a little smoothing at each, which decides where the music never went.
 */
const STEPS = 150, STEPS_ON = 20, SMOOTH = 0.03, FLOOR_DB = -85, OUTLIER = 0.5;

/** The reach of the FM-1's bands: second-order band-passes a band apart. To be matched to its firmware. */
export const FM1_Q = 1 / (2 ** (FM1_OCTAVES / 2) - 2 ** (-FM1_OCTAVES / 2));
const REACH = Array.from({ length: FM1_COUNT }, (_, i) =>
  Float64Array.from({ length: COUNT }, (_, b) => { const x = hzOf(b) / fm1Hz(i); return 1 / (1 + FM1_Q ** 2 * (x - 1 / x) ** 2); }));

/** @typedef {{ fine: Float64Array, fm1: Float64Array }} Moment both in dB */

/** The FM-1 band nearest to a fine one. @param {number} b */
export const nearestFm1 = (b) => Math.min(FM1_COUNT - 2, Math.max(0, Math.round(Math.log2(hzOf(b) / fm1Hz(0)) / FM1_OCTAVES)));

/**
 * @param {Moment[]} moments
 * @param {Float64Array | null} before an earlier answer to go on from, or null
 * @returns {{ gain: Float64Array, share: Float64Array }} gain: the room, dB per fine band, its overall level meaningless;
 *   share: how much of what the FM-1 reported around a band this band explains, 0..1; near 0 the music never went there
 */
export function solveRoom(moments, before = null) {
  const top = new Float64Array(FM1_COUNT).fill(-999);
  for (const m of moments) for (let i = 0; i < FM1_COUNT; i++) top[i] = Math.max(top[i], m.fm1[i]);
  const rows = [];
  for (const { fine, fm1 } of moments) {
    const heard = Float64Array.from(fine, (y) => 10 ** (y / 10));
    // the last band lies half outside what the microphone is asked for
    for (let i = 0; i < FM1_COUNT - 1; i++) {
      if (fm1[i] < FLOOR_DB || fm1[i] < top[i] - 25) continue;
      const scale = 10 ** (-fm1[i] / 10), all = heard.map((y, b) => REACH[i][b] * y * scale);
      const sum = all.reduce((x, y) => x + y, 0), least = sum * 0.002, at = [], a = [];
      for (let b = 0; b < COUNT; b++) if (all[b] > least) { at.push(b); a.push(all[b]); }
      rows.push({ at: Uint8Array.from(at), a: Float64Array.from(a), i, sum, w: 10 ** ((fm1[i] - top[i]) / 20) });
    }
  }
  if (rows.length === 0) return { gain: new Float64Array(COUNT), share: new Float64Array(COUNT) };
  let log = before ? before.map((v) => (-v * Math.LN10) / 10) : outline(rows);
  const g = new Float64Array(COUNT), up = new Float64Array(COUNT), down = new Float64Array(COUNT);
  for (let step = before ? STEPS - STEPS_ON : 0; step < STEPS; step++) {
    for (let b = 0; b < COUNT; b++) g[b] = Math.exp(log[b]);
    up.fill(1e-9); down.fill(1e-9);
    for (const { at, a, w } of rows) {
      let y = 0;
      for (let j = 0; j < a.length; j++) y += a[j] * g[at[j]];
      // The error counts by its ratio, and one that is far out hardly counts: in a quiet moment the crowd is louder than the music.
      const far = Math.log(y) / OUTLIER, k = w / ((1 + far * far) * y * (1 + y));
      for (let j = 0; j < a.length; j++) { const u = a[j] * k; up[at[j]] += u; down[at[j]] += u * y; }
    }
    const next = log.map((v, b) => v + Math.log(up[b] / down[b]));
    log = next.map((v, b) => v * (1 - SMOOTH) + (SMOOTH * ((next[b - 1] ?? v) + (next[b + 1] ?? v))) / 2);
  }
  const share = new Float64Array(COUNT), all = new Float64Array(FM1_COUNT);
  for (const { i, w } of rows) all[i] += w;
  for (const { at, a, i, w } of rows) at.forEach((b, j) => { if (nearestFm1(b) === i) share[b] += (w * a[j] * Math.exp(log[b])) / all[i]; });
  return { gain: log.map((v) => (-10 * v) / Math.LN10), share };
}

/** To begin with: the wide bands' own ratios, drawn smoothly. @param {{ i: number, sum: number, w: number }[]} rows */
function outline(rows) {
  const up = new Float64Array(FM1_COUNT), all = new Float64Array(FM1_COUNT);
  for (const { i, sum, w } of rows) { up[i] -= Math.log(sum) * w; all[i] += w; }
  const ratio = up.map((v, i) => v / all[i]);
  for (let i = 1; i < FM1_COUNT; i++) if (Number.isNaN(ratio[i])) ratio[i] = ratio[i - 1];
  for (let i = FM1_COUNT - 2; i >= 0; i--) if (Number.isNaN(ratio[i])) ratio[i] = ratio[i + 1];
  return Float64Array.from({ length: COUNT }, (_, b) => {
    const x = Math.min(FM1_COUNT - 1.001, Math.max(0, Math.log2(hzOf(b) / fm1Hz(0)) / FM1_OCTAVES)), i = Math.floor(x);
    return ratio[i] * (1 - (x - i)) + ratio[i + 1] * (x - i);
  });
}
