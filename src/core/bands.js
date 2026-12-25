/** The two frequency grids: the fine one the phone measures in, the coarse one the FM-1 reports in. */

export const PER_OCTAVE = 12;
/** Findings lie between these; the grid goes on for half an octave either side so that the edges have neighbours. */
export const FIRST_HZ = 40, LAST_HZ = 8000;
const MARGIN = 6;
export const COUNT = Math.round(Math.log2(LAST_HZ / FIRST_HZ) * PER_OCTAVE) + 1 + 2 * MARGIN;
export const FIRST = MARGIN, LAST = COUNT - 1 - MARGIN;

/** @param {number} i band, fractions allowed */
export const hzOf = (i) => FIRST_HZ * 2 ** ((i - MARGIN) / PER_OCTAVE);
/** @param {number} hz @returns {number} band, with its fraction */
export const bandOf = (hz) => Math.log2(hz / FIRST_HZ) * PER_OCTAVE + MARGIN;

export const FM1_COUNT = 24, FM1_LOW = 30, FM1_HIGH = 12000;
export const FM1_OCTAVES = Math.log2(FM1_HIGH / FM1_LOW) / (FM1_COUNT - 1);
/** @param {number} i */
export const fm1Hz = (i) => FM1_LOW * 2 ** (i * FM1_OCTAVES);

/**
 * Power of a spectrum between two frequencies; a band narrower than a bin takes its share of it.
 * @param {Float64Array} power @param {number} binHz @param {number} lo @param {number} hi
 */
export function between(power, binHz, lo, hi) {
  const a = lo / binHz + 0.5, b = hi / binHz + 0.5;
  const i = Math.floor(a), j = Math.floor(b);
  if (i === j) return power[i] * (b - a);
  let sum = power[i] * (i + 1 - a) + (power[j] ?? 0) * (b - j);
  for (let k = i + 1; k < j; k++) sum += power[k] ?? 0;
  return sum;
}

export const db = (/** @type {number} */ p) => 10 * Math.log10(p + 1e-15);
