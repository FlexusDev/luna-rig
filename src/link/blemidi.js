/**
 * BLE-MIDI packets. A packet is a header (10hhhhhh, the upper six bits of a 13-bit millisecond clock) and messages, each after a
 * timestamp octet (1lllllll, the lower seven bits). When the lower bits step back, the upper ones have gone on by one.
 * A channel message of the same status as the one before may leave its status out (running status), and its timestamp too.
 */
const CLOCK = 0x2000;

/** Data octets after a status. @param {number} status */
function dataLength(status) {
  if (status < 0xf0) return (status & 0xe0) === 0xc0 ? 1 : 2; // program change and channel pressure have one
  return status === 0xf2 ? 2 : status === 0xf1 || status === 0xf3 ? 1 : 0;
}

/**
 * Short messages (no SysEx) into as few packets as fit.
 * @param {Uint8Array[]} messages @param {number} time ms @param {number} [size] octets a packet may have; 20 always gets through
 * @returns {Uint8Array[]}
 */
export function encode(messages, time, size = 20) {
  const t = Math.floor(time) % CLOCK, header = 0x80 | (t >> 7), stamp = 0x80 | (t & 0x7f);
  /** @type {Uint8Array[]} */ const packets = [];
  /** @type {number[]} */ let packet = [];
  let running = 0;
  const flush = () => { if (packet.length > 1) packets.push(Uint8Array.from(packet)); packet = [header]; running = 0; };
  flush();
  for (const m of messages) {
    if (m[0] === 0xf0 || m[0] < 0x80 || m.length !== 1 + (m[0] >= 0xf8 ? 0 : dataLength(m[0]))) throw new RangeError('not a short MIDI message');
    const body = () => (m[0] === running ? [stamp, ...m.subarray(1)] : [stamp, ...m]);
    if (packet.length + body().length > size) flush();
    packet.push(...body());
    if (m[0] < 0xf0) running = m[0]; else if (m[0] < 0xf8) running = 0; // real time leaves running status alone
  }
  flush();
  return packets;
}

/** @typedef {{ time: number, data: Uint8Array }} Timed time: the sender's 13-bit clock, ms */

/** Packets into messages. Keeps what a SysEx leaves open from one packet to the next. */
export class Decoder {
  constructor() { /** @type {number[] | null} */ this.sysex = null; }
  /** @param {Uint8Array} p one packet @returns {Timed[]} */
  decode(p) {
    /** @type {Timed[]} */ const out = [];
    if (p.length < 2 || (p[0] & 0xc0) !== 0x80) return out;
    let high = p[0] & 0x3f, low = -1, stamped = false, status = 0;
    /** @type {number[]} */ let data = [];
    const time = () => (high << 7) | Math.max(0, low);
    const emit = (/** @type {number[]} */ m) => out.push({ time: time(), data: Uint8Array.from(m) });
    for (let i = 1; i < p.length; i++) {
      const b = p[i];
      if (b < 0x80) {
        stamped = false;
        if (this.sysex) { this.sysex.push(b); continue; }
        if (!status) continue; // data without a status: nothing to be made of it
        data.push(b);
        if (data.length === dataLength(status)) {
          emit([status, ...data]);
          data = [];
          if (status >= 0xf0) status = 0;
        }
      } else if (!stamped) {
        const l = b & 0x7f;
        if (low >= 0 && l < low) high = (high + 1) & 0x3f;
        low = l;
        stamped = true;
      } else {
        stamped = false;
        if (b >= 0xf8) { emit([b]); continue; } // may stand in the middle of anything
        if (b === 0xf7) { if (this.sysex) emit([...this.sysex, 0xf7]); this.sysex = null; status = 0; continue; }
        this.sysex = b === 0xf0 ? [0xf0] : null;
        status = b === 0xf0 ? 0 : b;
        data = [];
        if (status && dataLength(status) === 0) { emit([status]); status = 0; }
      }
    }
    return out;
  }
}
