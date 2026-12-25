/**
 * Beside the page: keeps the event track, renders it into a WAV in the list of recordings. One job at a time.
 * The page sends: {kind: 'start', name, wasm, pack} then {kind: 'bytes', bytes} .. {kind: 'end'}; or {kind: 'again', name, wasm, pack}.
 * Back: {kind: 'progress', seconds, stat}, {kind: 'done', name, stat, full}, {kind: 'failed', what}.
 */
import { FOLDER } from '../audio/shelf.js';
import { Player, RATE } from './player.js';
import { Wav } from './take.js';
import { TRACKS } from './store.js';

const say = (/** @type {object} */ m) => postMessage(m);
/** @param {string} folder @param {string} name */
const openFile = async (folder, name) => {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  return /** @type {any} */ (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
};
/** @param {any} file @returns {import('./take.js').Sink} */
const sink = (file) => ({ write: (data, at) => file.write(data, { at }), flush: () => file.flush(), close: () => file.close() });

/** @typedef {{ name: string, player: Player, wav: Wav, events: any, length: number, told: number, flushed: number, broken: string }} Job */
/** @type {Job | null} */ let job = null;

/** @param {string} name @param {Uint8Array<ArrayBuffer>} wasm the code from the player's file @param {Uint8Array} pack its set */
async function open(name, wasm, pack) {
  const player = await Player.open(wasm, pack);
  const file = await openFile(FOLDER, `${name}.wav`);
  file.truncate(0);
  return { name, player, wav: new Wav(sink(file)), events: null, length: 0, told: 0, flushed: performance.now(), broken: '' };
}

const stat = (/** @type {Job} */ j) => {
  const s = j.player.stat;
  return { ...s, status: j.broken || s.status, seconds: (s.blocks * s.frames) / RATE };
};

/** @param {Uint8Array} bytes */
function render(bytes) {
  if (!job || job.broken) return;
  try {
    job.player.feed(bytes, (pcm) => job?.wav.add(pcm));
  } catch {
    job.broken = 'broken';
  }
  if (performance.now() - job.flushed > 2000) { job.flushed = performance.now(); job.wav.file.flush(); }
  if (performance.now() - job.told > 250) { job.told = performance.now(); say({ kind: 'progress', stat: stat(job) }); }
}

async function end() {
  if (!job) return;
  const j = job;
  job = null;
  j.events?.flush(); j.events?.close();
  const s = stat(j), bytes = j.wav.bytes;
  j.wav.end();
  // nothing rendered: no entry in the list, where an empty file would read as one still being written
  if (!bytes) await (await (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER)).removeEntry(`${j.name}.wav`).catch(() => {});
  say({ kind: 'done', name: j.name, stat: s, full: j.wav.full, empty: bytes === 0 });
}

/** one after the other, so that no piece overtakes the opening of the files */
let queue = Promise.resolve();
onmessage = (e) => {
  const m = e.data;
  queue = queue.then(async () => {
    if (m.kind === 'start') {
      const j = await open(m.name, m.wasm, m.pack);
      const events = await openFile(TRACKS, `${m.name}.ev`);
      events.truncate(0);
      j.events = events;
      job = j;
    } else if (m.kind === 'bytes' && job) {
      const n = job.events?.write(m.bytes, { at: job.length }) ?? 0;
      job.length += n;
      job.events?.flush(); // the track is what must not be lost
      if (n < m.bytes.length) say({ kind: 'failed' });
      render(m.bytes);
    } else if (m.kind === 'end') await end();
    else if (m.kind === 'again') {
      job = await open(m.name, m.wasm, m.pack);
      const events = await openFile(TRACKS, `${m.name}.ev`), size = events.getSize(), chunk = new Uint8Array(4096);
      for (let at = 0; at < size && job && !job.broken; at += chunk.length) render(chunk.subarray(0, events.read(chunk, { at })));
      events.close();
      await end();
    }
  }).catch(() => { say({ kind: 'failed' }); job = null; });
};
