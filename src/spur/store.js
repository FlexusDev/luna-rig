/** What FUNK keeps on the phone beside the recordings: the file the player picked, and every recording's event track. */
export const TRACKS = 'spur';
const FILE = 'funk.lrig';
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(TRACKS, { create: true });

/** @returns {Promise<Uint8Array | null>} */
export async function keptFile() {
  try { return new Uint8Array(await (await (await (await folder()).getFileHandle(FILE)).getFile()).arrayBuffer()); } catch { return null; }
}
/** @param {Uint8Array} bytes */
export async function keepFile(bytes) {
  const w = await (await (await folder()).getFileHandle(FILE, { create: true })).createWritable();
  await w.write(/** @type {Uint8Array<ArrayBuffer>} */ (bytes));
  await w.close();
}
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
