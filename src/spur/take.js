/**
 * The event track into its file as it comes, and, rendered behind it, into a WAV. The two are written by whoever calls (the worker:
 * into the phone's storage). If rendering fails the track is still kept, and can be rendered again.
 */
import { header } from '../audio/wav.js';
import { RATE } from './player.js';

/** @typedef {{ write: (data: Uint8Array | Int16Array, at: number) => number, flush: () => void, close: () => void }} Sink */

export class Wav {
  /** @param {Sink} file */
  constructor(file) {
    this.file = file;
    this.bytes = 0;
    this.full = false;
    file.write(header(RATE, 2, 0), 0);
  }
  /** @param {Int16Array} pcm */
  add(pcm) {
    if (this.full) return;
    const n = this.file.write(pcm, 44 + this.bytes);
    this.bytes += n;
    if (n < pcm.byteLength) this.full = true;
  }
  /** The sizes in the header: the file is whole. */
  end() {
    this.bytes -= this.bytes % 4;
    this.file.write(header(RATE, 2, this.bytes), 0);
    this.file.flush();
    this.file.close();
  }
}
