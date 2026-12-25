import { PER_OCTAVE, bandOf } from './bands.js';

/** @typedef {{ hz: number, amount: number, sure: number }} Finding amount: dB; sure: 0..1, the share of such findings that were real in the bench */
/** @typedef {import('./evidence.js').Peak} Peak */

/** The evidence as numbers of about the same size. @param {Peak} p @param {boolean} withFm1 @returns {Record<string, number>} */
export function features(p, withFm1) {
  const common = { amount: Math.min(12, p.amount), steady: p.steady, spread: Math.min(8, p.spread), low: Math.max(0, Math.log2(250 / p.hz)) };
  const slower = Math.max(-1, Math.min(2, p.slower || 0));
  return withFm1
    ? { ...common, heard: Math.max(-3, Math.min(10, p.heard)), share: Math.min(1, p.share * 4), follow: Math.max(0, p.follow) }
    : { ...common, slower, both: Math.max(0, slower) * common.amount };
}

/** Fitted on the learning cases by bench/fit.js: how likely the room really adds 3 dB or more there, and how much it adds. */
const WITH_FM1 = {
  sure: { bias: -4.196, amount: 0.224, steady: 1.317, spread: -0.199, low: 0.259, heard: 0.252, share: 1.26, follow: -0.562 },
  amount: { bias: 0.427, amount: 0.406, steady: -0.1, spread: -0.052, low: -0.224, heard: 0.276, share: 1.809, follow: -0.51 },
  least: 0.6,
};
/**
 * The microphone alone cannot tell a loud note from a loud room. Weights fitted to its evidence did not carry over to music they had
 * not seen (35 % right); a clear peak that rings nearly twice as long as its neighbours did, and is right about every second time.
 */
const MIC_ALONE = {
  rings: 0.8, stands: 5, steady: 0.9, sure: 0.5,
  amount: { bias: 0.824, amount: 0.219, steady: 1.284, spread: -0.044, low: -0.006, slower: 0.565, both: -0.037 },
};
/** @param {Record<string, number>} weights @param {Record<string, number>} f */
const sum = (weights, f) => Object.entries(f).reduce((s, [name, v]) => s + (weights[name] ?? 0) * v, weights.bias);

const MOST = 3, APART = PER_OCTAVE / 4, LEAST_DB = 3;
/** A tone that hardly ever falls and stands out more than any room does is a hum in the wiring or a feedback, not a room: an EQ in the FM-1 cannot reach it. */
const isSteadyTone = (/** @type {Peak} */ p) => p.fall < 4 && p.slower > 2 && p.heard > 12;

const rings = (/** @type {Peak} */ p) => p.slower > MIC_ALONE.rings && p.amount > MIC_ALONE.stands && p.steady > MIC_ALONE.steady;

/** @param {Peak[]} peaks @param {boolean} withFm1 @returns {{ findings: Finding[], steadyTones: number[] }} the worst first */
export function judge(peaks, withFm1) {
  const steadyTones = peaks.filter(isSteadyTone).map((p) => p.hz);
  const all = peaks.filter((p) => !isSteadyTone(p) && (withFm1 || rings(p))).map((p) => {
    const f = features(p, withFm1);
    return {
      hz: p.hz, amount: Math.max(0, Math.min(15, sum(withFm1 ? WITH_FM1.amount : MIC_ALONE.amount, f))),
      sure: withFm1 ? 1 / (1 + Math.exp(-sum(WITH_FM1.sure, f))) : MIC_ALONE.sure,
    };
  }).filter((f) => f.amount >= LEAST_DB && (!withFm1 || f.sure >= WITH_FM1.least)).sort((a, b) => b.amount * b.sure - a.amount * a.sure);
  /** @type {Finding[]} */ const findings = [];
  for (const f of all) if (findings.length < MOST && findings.every((o) => Math.abs(bandOf(o.hz) - bandOf(f.hz)) >= APART)) findings.push(f);
  return { findings, steadyTones };
}
