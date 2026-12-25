/**
 * The renderer: the sound code and the set from the file the player picked (file.js). Fed with the event track in pieces of any size;
 * renders as far as that is known to be complete.
 */
export const RATE = 44100;
/** why the renderer stands */
export const STATUS = /** @type {const} */ (['waiting', 'ended', 'broken', 'other code', 'other set', 'broken']);

/** The imports a module without a screen needs. */
export const quiet = () => ({
  js_ms: () => 0, js_blit: () => {}, js_led: () => {}, js_midi_out: () => {}, js_log: () => {},
  js_bank_load: () => -1, js_bank_save: () => -1, js_set_load: () => -1, js_set_save: () => {},
});

export class Player {
  /** @param {any} x the wasm's exports */
  constructor(x) { this.x = x; }
  /** A fresh module: every render starts with one. @param {BufferSource} wasm @param {Uint8Array} pack */
  static async open(wasm, pack) {
    const x = /** @type {any} */ ((await WebAssembly.instantiate(wasm, { env: quiet() })).instance.exports);
    new Uint8Array(x.memory.buffer, x.rp_pack(), pack.length).set(pack);
    if (x.rp_boot(pack.length) !== 0) throw new Error('boot');
    return new Player(x);
  }
  get stat() {
    const [status, why, frames, , blocks, , , checks, differ, loudOff, sheds] = new Uint32Array(this.x.memory.buffer, this.x.rp_stat(), 13);
    return { status: STATUS[status], why, frames, blocks, checks, differ, loudOff, sheds };
  }
  /** @param {Uint8Array} bytes of the event track @param {(pcm: Int16Array) => void} out left and right in turns; a view, gone after the call */
  feed(bytes, out) {
    let at = 0;
    for (;;) {
      const room = this.x.rp_room(), n = Math.min(room, bytes.length - at);
      new Uint8Array(this.x.memory.buffer, this.x.rp_in(), n).set(bytes.subarray(at, at + n));
      this.x.rp_fed(n);
      at += n;
      let made = 0;
      for (let got; (got = this.x.rp_run(64)); made += got) out(new Int16Array(this.x.memory.buffer, this.x.rp_out(), got * this.stat.frames * 2));
      if (at >= bytes.length || (!n && !made)) return;
    }
  }
}
