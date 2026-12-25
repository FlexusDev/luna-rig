/**
 * SPUR on the wire (PROTOCOL.md): the FM-1's event track comes as numbered packets of 12 bytes, each in 9 MIDI messages. Here they
 * are checked, put in order, acknowledged and asked for again. No page, no timer: the caller hands in the time.
 */
export const PACKET = 12, RING = 768, SEQ = 15360;
/** what the box says with CC 103 */
export const STATE = /** @type {const} */ (['off', 'recording', 'playing', 'edited', 'saved', 'lost', 'ended']);
const CC_STATE = 103, CC_AGAIN = 104;
export const RECORD = 1, STOP = 2, DONE = 3;

/** @param {number} v 1 record, 2 stop, 3 done */
export const command = (v) => Uint8Array.of(0xbf, CC_STATE, v);

/** CRC-16/CCITT @param {number} c @param {number} b */
export function crc16(c, b) {
  c ^= b << 8;
  for (let i = 0; i < 8; i++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1;
  return c & 0xffff;
}

export class Inbox {
  constructor() {
    /** packets taken in order, ever */ this.next = 0;
    /** @type {Map<number, Uint8Array>} ahead of a gap */ this.ahead = new Map();
    /** @type {number[] | null} values of the packet coming in */ this.coming = null;
    /** messages or packets thrown away */ this.bad = 0;
    this.acked = -1;
    this.ackedAt = -Infinity;
    this.askedAt = -Infinity;
  }
  /** @param {Uint8Array} m one MIDI message @returns {{ bytes?: Uint8Array[], state?: typeof STATE[number] } | null} null: not ours */
  take(m) {
    if (m.length !== 3) return null;
    if (m[0] === 0xbf) return m[1] === CC_STATE ? { state: STATE[m[2]] ?? 'off' } : null;
    if (m[0] === 0xaf) {
      if (this.coming) this.bad++;
      this.coming = [(m[1] << 7) | m[2]];
      return {};
    }
    if (m[0] !== 0xef) return null;
    if (!this.coming) { this.bad++; return {}; }
    this.coming.push(m[1], m[2]);
    if (this.coming.length < 17) return {};
    const [seq, ...values] = this.coming;
    this.coming = null;
    const data = new Uint8Array(PACKET + 2);
    let acc = 0, bits = 0, n = 0;
    for (const v of values) {
      acc |= v << bits; bits += 7;
      if (bits >= 8) { data[n++] = acc & 255; acc >>= 8; bits -= 8; }
    }
    let c = crc16(crc16(0xffff, seq & 255), seq >> 8);
    for (let i = 0; i < PACKET; i++) c = crc16(c, data[i]);
    if (c !== (data[PACKET] | (data[PACKET + 1] << 8))) { this.bad++; return {}; }
    const dist = (seq - (this.next % SEQ) + SEQ) % SEQ;
    if (dist < RING) this.ahead.set(this.next + dist, data.slice(0, PACKET));
    else this.acked = -1; // an old one again: the box has not heard where we are
    const bytes = [];
    for (let p; (p = this.ahead.get(this.next)); this.next++) { this.ahead.delete(this.next); bytes.push(p); }
    return { bytes };
  }
  /** What has to go back now. @param {number} now ms @returns {Uint8Array[]} */
  answer(now) {
    const out = [];
    if (this.next !== this.acked ? now - this.ackedAt >= 80 : now - this.ackedAt >= 500) {
      const v = this.next % SEQ;
      out.push(Uint8Array.of(0xef, v & 127, v >> 7));
      this.acked = this.next; this.ackedAt = now;
    }
    if (this.ahead.size && now - this.askedAt >= 150) {
      this.askedAt = now;
      let asked = 0;
      for (let p = this.next; asked < 4 && p < this.next + RING; p++) {
        if (this.ahead.has(p)) continue;
        if (p > Math.max(...this.ahead.keys())) break;
        const v = p % SEQ;
        out.push(Uint8Array.of(0xbf, CC_AGAIN, v >> 7), Uint8Array.of(0xbf, CC_AGAIN + 1, v & 127));
        asked++;
      }
    }
    return out;
  }
}

/** What stands after a record's tag and block count, in bytes; the tags are the index (spur.h). */
const LENGTHS = [0, 27, 4, 1, 0, 1, 1, 1, 0, 10, 0, 1];
export const TAG = { START: 1, CHECK: 9, MARK: 10, END: 11 };

/** Follows the event track without rendering it: how far in time it reaches, and whether it has ended. */
export class Span {
  constructor() {
    /** the block of the newest whole record */ this.blocks = 0;
    /** frames a block, from the start record */ this.frames = 256;
    /** @type {{ code: number, crc: number } | null} which firmware and set the box has, from the start record */ this.box = null;
    this.ended = false;
    /** @type {number[]} not yet a whole record */ this.rest = [];
  }
  get seconds() { return (this.blocks * this.frames) / 44100; }
  /** @param {Uint8Array} bytes */
  feed(bytes) {
    for (const b of bytes) this.rest.push(b);
    const r = this.rest;
    let at = 0;
    while (at < r.length && !this.ended) {
      let i = at;
      const tag = r[i++];
      if (!tag) { at = i; continue; }
      const number = () => { let v = 0, m = 1, x; do { x = r[i++]; v += (x & 127) * m; m *= 128; } while (x & 128); return v; };
      const delta = number();
      let length = LENGTHS[tag] ?? 0;
      if (tag & 0x80) { number(); length = tag & 0x40 ? 1 + r[i] : 1; }
      if (!(i + length <= r.length)) break; // (not all here yet: a number read past the end makes this NaN, too)
      if (tag === TAG.START) {
        const word = (/** @type {number} */ k) => (r[k] | (r[k + 1] << 8) | (r[k + 2] << 16) | (r[k + 3] << 24)) >>> 0;
        this.frames = r[i + 5] | (r[i + 6] << 8);
        this.box = { code: word(i + 1), crc: word(i + 19) };
      }
      this.blocks += delta;
      if (tag === TAG.END) this.ended = true;
      at = i + length;
    }
    r.splice(0, at);
  }
}
