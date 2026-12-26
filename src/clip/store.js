/** The films on the phone: `<name>.raw` as the camera gave it, `<name>.mp4` with the FM-1's sound, `<name>.json` what is known of it. */
export const CLIPS = 'clips';
/**
 * lead: seconds of the sound at the film's beginning; rate: how much faster the FM-1's clock runs; by: how that was found;
 * laid: the sound is under it; guess, likeness: the radio's clock's word for lead, and how well the sound fitted where it was laid
 * @typedef {{ lead: number, rate?: number, seconds: number, by?: 'sound' | 'clock', laid?: boolean, guess?: number, likeness?: number }} About
 * @typedef {About & { name: string, size: number }} Clip
 */
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(CLIPS, { create: true });
const fileOf = async (/** @type {string} */ name) => (await (await folder()).getFileHandle(name)).getFile();

/** @param {string} name @returns {Promise<About | null>} */
export async function about(name) {
  try { return JSON.parse(await (await fileOf(`${name}.json`)).text()); } catch { return null; }
}
/** @param {string} name @param {About} what */
export async function tell(name, what) {
  const w = await (await (await folder()).getFileHandle(`${name}.json`, { create: true })).createWritable();
  await w.write(JSON.stringify(what));
  await w.close();
}
/** @returns {Promise<Clip[]>} the newest first */
export async function clips() {
  const all = [];
  for await (const h of /** @type {any} */ (await folder()).values()) {
    if (!/\.(mp4|raw)$/.test(h.name)) continue;
    const name = h.name.slice(0, -4), know = await about(name), file = await h.getFile().catch(() => null);
    if (know && file && (h.name.endsWith('.mp4')) === !!know.laid) all.push({ ...know, name, size: file.size });
  }
  return all.sort((a, b) => b.name.localeCompare(a.name));
}
/** @param {string} name */
export const clipFile = async (name) => new File([await fileOf(`${name}.mp4`)], `${name}.mp4`, { type: 'video/mp4' });
/** @param {string} name */
export async function dropClip(name) {
  const dir = await folder();
  for (const end of ['raw', 'mp4', 'json']) await dir.removeEntry(`${name}.${end}`).catch(() => {});
}
/** The recording a film belongs to: its date and time stay in front whatever word the player adds. @param {string} name @param {string[]} wavs */
export const wavFor = (name, wavs) => wavs.find((w) => w.startsWith(name.replace(/ FILM \d+$/, '')));
