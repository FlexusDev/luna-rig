/** The recordings kept on the phone, in the origin's private file system: nothing else on the phone and nobody outside sees them. */
import { HEAD, readHeader, soundBytes } from './wav.js';

export const FOLDER = 'sets';
/** @typedef {{ name: string, size: number, seconds: number, unfinished: boolean }} Kept */

export const shelfHere = () => !!navigator.storage?.getDirectory && typeof Worker === 'function' && typeof AudioWorkletNode === 'function';
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });
const two = (/** @type {number} */ v) => String(v).padStart(2, '0');

/** @param {Date} d local time */
export const nameFor = (d) => `LUNA ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}.wav`;
/** Date and time stay in front, the player's word follows; no word takes it off again. @param {string} name @param {string} word */
export function renamed(name, word) {
  const when = /^LUNA \d{4}-\d\d-\d\d \d\d-\d\d-\d\d/.exec(name)?.[0] ?? name.replace(/\.wav$/, '');
  const clean = word.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return `${when}${clean ? ` ${clean}` : ''}.wav`;
}

/** @returns {Promise<Kept[]>} the newest first */
export async function kept() {
  const dir = await folder();
  /** @type {Kept[]} */ const all = [];
  for await (const handle of /** @type {any} */ (dir).values()) {
    const file = await handle.getFile().catch(() => null); // one that cannot be read must not hide the others
    const h = file && readHeader(new Uint8Array(await file.slice(0, HEAD).arrayBuffer()));
    if (!file || !h) continue;
    const bytes = h.bytes || soundBytes(file.size, h.channels);
    all.push({ name: handle.name, size: file.size, seconds: bytes / (h.rate * h.channels * 2), unfinished: h.bytes === 0 });
  }
  return all.sort((a, b) => b.name.localeCompare(a.name));
}

/** @param {string} name @returns {Promise<File>} */
export async function fileOf(name) {
  const file = await (await (await folder()).getFileHandle(name)).getFile();
  return new File([file], name, { type: 'audio/wav' });
}
/** @param {string} name */
export const remove = async (name) => (await folder()).removeEntry(name);
/** @param {string} name @param {string} to */
export async function rename(name, to) {
  if (to === name) return;
  const dir = await folder();
  if (await dir.getFileHandle(to).then(() => true, () => false)) throw new Error('taken'); // moving would overwrite it
  await /** @type {any} */ (await dir.getFileHandle(name)).move(to);
}

/** @returns {Promise<number | undefined>} bytes the browser still grants this page, as far as it tells */
export async function room() {
  const e = await navigator.storage.estimate?.();
  return e?.quota === undefined ? undefined : Math.max(0, e.quota - (e.usage ?? 0));
}
/** Asks the browser never to clear this away by itself. */
export const keepForGood = async () => (await navigator.storage.persisted?.()) || (await navigator.storage.persist?.()) || false;
