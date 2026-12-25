/** @typedef {import('../link/protocol.js').RigEq} RigEq */
/** @typedef {import('./judge.js').Finding} Finding */
/**
 * What to do about a finding with the little the FM-1 has: one narrow cut, a low cut, three broad zones.
 * @typedef {{ use: 'ring' | 'lowCut' | 'low' | 'mid' | 'high', change: Partial<RigEq>, total: number, moves: boolean }} Proposal
 *   total: the cut it comes to, dB, or for lowCut its frequency; moves: RING leaves another place for this one
 */
export const FIRST_STEP = 3, MOST = 6;
const ENOUGH = 2.5, RING_LOWEST = 60, NEAR = 0.25, ZONE_STEP = 2, ZONE_MOST = 4;
/** The width of the FM-1's RING cut with its WIDTH knob in the middle, a third of an octave; the protocol does not tell the knob. */
export const RING_Q = 1 / 0.2316;

/** What the RING cut takes away at a frequency, dB >= 0 (peaking filter of the Audio EQ Cookbook). @param {RigEq} eq @param {number} hz */
export function ringAt(eq, hz) {
  if (eq.bypass || eq.ringCut <= 0) return 0;
  const A = 10 ** (-eq.ringCut / 40), x = hz / eq.ringHz, d = (1 - x * x) ** 2, y = (x / RING_Q) ** 2;
  return -10 * Math.log10((d + y * A * A) / (d + y / (A * A)));
}
const octaves = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(Math.log2(a / b));

/**
 * What of a finding is left. With the FM-1 the room is measured apart from the music, so a cut does not show and has to be
 * reckoned in; the microphone alone hears it already cut.
 * @param {Finding} f @param {RigEq} eq @param {boolean} withFm1
 */
export const left = (f, eq, withFm1) => f.amount - (withFm1 ? ringAt(eq, f.hz) : 0);

/**
 * The next step for the finding at `index`, or null: nothing (more) to be done from here.
 * @param {Finding[]} findings @param {number} index @param {RigEq} eq @param {boolean} withFm1 @returns {Proposal | null}
 */
export function propose(findings, index, eq, withFm1) {
  const f = findings[index], rest = left(f, eq, withFm1);
  if (rest < ENOUGH) return null;
  const step = Math.min(FIRST_STEP, Math.max(1, Math.round(rest)));
  const ringOn = eq.ringCut >= 0.5, here = ringOn && octaves(eq.ringHz, f.hz) <= NEAR;
  if (f.hz >= RING_LOWEST * 0.97) {
    if (here) {
      const total = Math.min(MOST, eq.ringCut + step);
      return total - eq.ringCut < 0.7 ? null : { use: 'ring', change: { ringCut: total }, total, moves: false };
    }
    // only the FM-1's own word tells that the old place is quiet by itself and not because of the cut
    const idle = ringOn && withFm1 && !findings.some((o) => octaves(o.hz, eq.ringHz) <= NEAR);
    if (!ringOn || idle) return { use: 'ring', change: { ringHz: f.hz, ringCut: FIRST_STEP }, total: FIRST_STEP, moves: idle };
  } else if (eq.lowCut < f.hz) {
    return { use: 'lowCut', change: { lowCut: f.hz }, total: f.hz, moves: false };
  }
  const zone = f.hz < 200 ? 'low' : f.hz < 3000 ? 'mid' : 'high';
  const total = Math.min(ZONE_MOST, ZONE_STEP - eq[zone]);
  return -eq[zone] >= ZONE_MOST - 0.5 ? null : { use: zone, change: { [zone]: -total }, total, moves: false };
}
