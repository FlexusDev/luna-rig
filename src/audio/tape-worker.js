/**
 * The only place that writes recordings: straight into the file as the sound comes, flushed every second, so that a closed tab or an
 * empty battery costs seconds. It runs beside the page, which may stall without losing sound.
 */
import { FOLDER } from './shelf.js';
import { HEAD, MOST, header, pcm, readHeader, soundBytes } from './wav.js';

/** @typedef {{ file: any, name: string, rate: number, channels: 1 | 2, bytes: number, flushed: number }} Take */
/** @type {Take | null} */ let take = null;
const say = (/** @type {object} */ m) => postMessage(m);
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });
/** @param {string} name */
const openFile = async (name) => /** @type {any} */ (await (await folder()).getFileHandle(name, { create: true })).createSyncAccessHandle();

/** @param {{ name: string, rate: number, channels: 1 | 2 }} asked */
async function start({ name, rate, channels }) {
  try {
    const file = await openFile(name);
    file.truncate(0);
    if (file.write(header(rate, channels, 0), { at: 0 }) < HEAD) throw new Error('full');
    file.flush();
    take = { file, name, rate, channels, bytes: 0, flushed: performance.now() };
    say({ kind: 'started', name });
  } catch { say({ kind: 'failed' }); }
}

/** @param {'full' | 'long' | 'asked'} why */
function end(why) {
  if (!take) return;
  const { file, name, rate, channels } = take, bytes = soundBytes(file.getSize(), channels);
  take = null;
  try { file.truncate(HEAD + bytes); file.write(header(rate, channels, bytes), { at: 0 }); file.flush(); } catch { /* left unfinished: mended at the next start */ }
  file.close();
  say({ kind: 'stopped', name, bytes, why });
}

/** @param {Float32Array} block */
function hear(block) {
  const { data, peak, clipped, apart } = pcm(block, take?.channels ?? 2);
  if (take) {
    let written = 0;
    try { written = take.file.write(data, { at: HEAD + take.bytes }); } catch { /* no room */ }
    take.bytes += written;
    if (performance.now() - take.flushed > 1000) { take.flushed = performance.now(); try { take.file.flush(); } catch { written = 0; } }
    if (written < data.byteLength) end('full'); else if (take.bytes >= MOST) end('long');
  }
  say({ kind: 'level', peak, clipped, apart, frames: block.length / 2, bytes: take?.bytes ?? 0 });
}

/** Gives every recording that was cut off its sizes. One that another window is writing is locked and left alone. */
async function mend() {
  const dir = await folder(), mended = [];
  for await (const name of /** @type {any} */ (dir).keys()) {
    let file;
    try {
      file = await openFile(name);
      const head = new Uint8Array(HEAD);
      file.read(head, { at: 0 });
      const h = readHeader(head), bytes = h ? soundBytes(file.getSize(), h.channels) : 0;
      if (h && h.bytes === 0 && bytes > 0) {
        file.truncate(HEAD + bytes); file.write(header(h.rate, h.channels, bytes), { at: 0 }); file.flush();
        mended.push(name);
      }
      const empty = bytes === 0;
      file.close(); file = undefined;
      if (empty) await dir.removeEntry(name); // cut off before the first sound: nothing in it
    } catch { file?.close(); }
  }
  say({ kind: 'mended', names: mended });
}

onmessage = (e) => {
  const m = e.data;
  if (m.kind === 'input') m.port.onmessage = (/** @type {MessageEvent} */ b) => hear(b.data);
  else if (m.kind === 'start') void start(m);
  else if (m.kind === 'stop') end('asked');
  else if (m.kind === 'mend') void mend();
};
