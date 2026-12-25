/**
 * The recording's file format, without page or worker: 16 bit WAV. While a recording runs the header's sizes stay 0; that is how an
 * unfinished one is known, and writing the two sizes is all it takes to mend it.
 */
export const HEAD = 44;
/** A WAV counts its bytes in 32 bits: a recording ends here, after 6 hours at 48000 Hz stereo. */
export const MOST = 4_294_000_000;
const CLIP = 32766 / 32768;

/** @param {number} rate @param {number} channels @param {number} bytes of sound; 0: not finished yet */
export function header(rate, channels, bytes) {
  const v = new DataView(new ArrayBuffer(HEAD));
  const tag = (/** @type {number} */ at, /** @type {string} */ s) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  tag(0, 'RIFF'); v.setUint32(4, bytes ? bytes + HEAD - 8 : 0, true); tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, bytes, true);
  return new Uint8Array(v.buffer);
}

/** @param {Uint8Array} head @returns {{ rate: number, channels: number, bytes: number } | null} */
export function readHeader(head) {
  if (head.length < HEAD) return null;
  const v = new DataView(head.buffer, head.byteOffset, HEAD);
  if (v.getUint32(0) !== 0x52494646 || v.getUint32(36) !== 0x64617461) return null;
  return { rate: v.getUint32(24, true), channels: v.getUint16(22, true), bytes: v.getUint32(40, true) };
}

/** Bytes of whole frames in a file of this size. @param {number} size @param {number} channels */
export const soundBytes = (size, channels) => Math.max(0, size - HEAD - ((size - HEAD) % (channels * 2)));

/**
 * @param {Float32Array} block left and right in turns @param {1 | 2} channels how many to keep
 * @returns {{ data: Int16Array, peak: [number, number], clipped: boolean, apart: number }} apart: the most left and right differ
 */
export function pcm(block, channels) {
  const frames = block.length / 2, data = new Int16Array(frames * channels);
  let left = 0, right = 0, apart = 0;
  for (let i = 0; i < frames; i++) {
    const l = block[2 * i], r = block[2 * i + 1];
    left = Math.max(left, Math.abs(l)); right = Math.max(right, Math.abs(r)); apart = Math.max(apart, Math.abs(l - r));
    for (let c = 0; c < channels; c++) data[i * channels + c] = Math.max(-32768, Math.min(32767, Math.round((c ? r : l) * 32768)));
  }
  return { data, peak: [left, right], clipped: left >= CLIP || right >= CLIP, apart };
}

/** Whether the two sides really differ: judged on sound only, silence is the same on both. */
export class Sides {
  constructor() { this.heard = 0; this.apart = 0; }
  /** @param {number} peak @param {number} apart @param {number} seconds @returns {'stereo' | 'mono' | null} null: not enough heard */
  hear(peak, apart, seconds) {
    if (peak > 0.003) this.heard += seconds;
    this.apart = Math.max(this.apart, apart);
    return this.apart > 2 / 32768 ? 'stereo' : this.heard >= 3 ? 'mono' : null;
  }
}
