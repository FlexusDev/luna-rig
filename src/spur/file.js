/**
 * The one file the phone needs for FUNK, made beside the firmware by its tools/mkfunk.py and picked by the player: the sound code
 * as WebAssembly and the set of songs, as that FM-1 has them. The page itself holds neither.
 * "LRIG", u16 version 1, u16 0, u32 firmware id, u32 set CRC-32, u32 set bytes, u32 code bytes; then the code, then the set.
 */
const HEAD = 24;

/** @param {Uint8Array} b */
export function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) {
    c ^= x;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * @typedef {{ code: number, crc: number, wasm: Uint8Array<ArrayBuffer>, pack: Uint8Array<ArrayBuffer>,
 *   sets: { name: string, songs: string[] }[] }} Funk
 */
/** @param {Uint8Array} file @returns {Funk | string} a string: why it is not usable, for the player */
export function readFunk(file) {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < HEAD || v.getUint32(0, false) !== 0x4c524947) return 'Das ist keine FUNK-Datei (luna-funk.lrig).';
  if (v.getUint16(4, true) !== 1) return 'Die FUNK-Datei ist für eine andere Version der App.';
  const code = v.getUint32(8, true), crc = v.getUint32(12, true), packBytes = v.getUint32(16, true), wasmBytes = v.getUint32(20, true);
  if (HEAD + wasmBytes + packBytes !== file.length) return 'Die FUNK-Datei ist nicht vollständig. Noch einmal übertragen.';
  const wasm = file.slice(HEAD, HEAD + wasmBytes), pack = file.slice(HEAD + wasmBytes);
  if (crc32(pack) !== crc || String.fromCharCode(...pack.subarray(0, 4)) !== 'SET2') return 'Die FUNK-Datei ist beschädigt. Noch einmal übertragen.';
  const songs = pack[4], text = (/** @type {number} */ at) => String.fromCharCode(...pack.subarray(at, at + 13)).replace(/\0.*/s, '');
  const sets = Array.from({ length: pack[5] }, (_, s) => {
    const at = 8 + songs * 28 + s * 16;
    return { name: text(at), songs: Array.from({ length: pack[at + 15] }, (_, i) => text(8 + (pack[at + 14] + i) * 28)) };
  });
  return { code, crc, wasm, pack, sets };
}
