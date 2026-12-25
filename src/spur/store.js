/** What FUNK keeps on the phone beside the recordings: its file, the key that opens the page's copy, and every recording's event track. */
export const TRACKS = 'spur';
const FILE = 'funk.lrig', KEY = 'funk.key';
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(TRACKS, { create: true });

/** @param {string} name @returns {Promise<Uint8Array | null>} */
async function kept(name) {
  try { return new Uint8Array(await (await (await (await folder()).getFileHandle(name)).getFile()).arrayBuffer()); } catch { return null; }
}
/** @param {string} name @param {Uint8Array} bytes */
async function keep(name, bytes) {
  const w = await (await (await folder()).getFileHandle(name, { create: true })).createWritable();
  await w.write(/** @type {Uint8Array<ArrayBuffer>} */ (bytes));
  await w.close();
}
export const keptFile = () => kept(FILE);
export const keepFile = (/** @type {Uint8Array} */ bytes) => keep(FILE, bytes);
export const keptKey = async () => new TextDecoder().decode(await kept(KEY) ?? new Uint8Array());
export const keepKey = (/** @type {string} */ key) => keep(KEY, new TextEncoder().encode(key));
/** @returns {Promise<{ name: string, size: number }[]>} the newest first */
export async function tracks() {
  const all = [];
  for await (const handle of /** @type {any} */ (await folder()).values()) {
    if (handle.name.endsWith('.ev')) all.push({ name: handle.name.slice(0, -3), size: (await handle.getFile()).size });
  }
  return all.sort((a, b) => b.name.localeCompare(a.name));
}
/** @param {string} name */
export const dropTrack = async (name) => (await folder()).removeEntry(`${name}.ev`);
