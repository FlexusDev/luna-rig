/**
 * The FUNK file as it lies beside the page: funk.enc, 12 bytes IV and then AES-256-GCM of the .lrig (tools/seal.js). The page is
 * public, the songs are not: the key is only in the link the player opens once, behind the #, which a browser sends to nobody.
 */
export const SEALED = 'funk.enc';

/** @param {string} hash of the page's address @returns {string} the key in it, or '' */
export const keyIn = (hash) => /^#k=([\w-]{43})$/.exec(hash)?.[1] ?? '';

/** @param {Uint8Array} sealed @param {string} key @returns {Promise<Uint8Array<ArrayBuffer> | null>} null: another key, or damaged */
export async function unseal(sealed, key) {
  try {
    const raw = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12) }, k, sealed.slice(12)));
  } catch { return null; }
}
