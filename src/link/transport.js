/**
 * One way to an FM-1. Whoever uses it sees MIDI messages and nothing of what carries them.
 * @typedef {{
 *   name: string,
 *   open: (on: { message: (m: Uint8Array) => void, closed: () => void }) => Promise<void>,
 *   send: (messages: Uint8Array[]) => void,
 *   close: () => void }} Transport
 *   open: rejects with a Trouble if it does not come to a connection
 */

/** Something to tell the player, in words they can act on. */
export class Trouble extends Error {}
