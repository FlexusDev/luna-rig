import { CC, FLAT, HELLO_EVERY, NAMES, VERSION, control, parse, settingsToMidi } from './protocol.js';

/** @typedef {import('./protocol.js').RigEq} RigEq */
/** @typedef {{ loudness: number, limiter: number, battery: number, cpu: number, bars: number, next: number }} Status battery: 0..4 bars, -1 unknown */

const ANSWER_MS = 1500, SILENT_MS = 6500, DEAF_MS = 5000;

/**
 * The conversation with an FM-1: keeps it talking, knows its settings as the box itself reports them, and sends a change only
 * when asked to. What was sent counts as done only when the box has said it back.
 */
export class RigLink {
  /**
   * @param {import('./transport.js').Transport} transport
   * @param {{ band: (index: number, db: number) => void, change: () => void, closed: () => void, other?: (m: Uint8Array) => void }} on
   * @param {{ now: () => number }} [clock]
   */
  constructor(transport, on, clock = performance) {
    this.transport = transport;
    this.on = on;
    this.clock = clock;
    /** @type {RigEq} */ this.eq = { ...FLAT };
    /** @type {Set<keyof RigEq>} */ this.known = new Set();
    /** @type {Partial<Status>} */ this.status = {};
    /** @type {Map<keyof RigEq, number>} sent, when, and not yet said back */
    this.waiting = new Map();
    this.version = 0;
    this.heard = -Infinity;
    this.opened = Infinity;
    /** bars, until the message after it says of what */ this.bars = 127;
    /** @type {ReturnType<typeof setInterval> | undefined} */ this.timer = undefined;
  }
  async open() {
    await this.transport.open({ message: (m) => this.receive(m), closed: () => { this.stop(); this.on.closed(); } });
    this.opened = this.clock.now();
    this.hello();
    this.timer = setInterval(() => this.hello(), HELLO_EVERY);
  }
  close() { this.stop(); this.transport.close(); }
  stop() { clearInterval(this.timer); }
  hello() { this.transport.send([control(CC.HELLO, VERSION)]); }

  /** The box answers and has told all its settings. */
  get ready() { return this.known.size === NAMES.length && this.clock.now() - this.heard < SILENT_MS; }
  /** The link stands, and yet no hello comes back: most likely the FM-1 listens to one MIDI channel only. */
  get deaf() { return this.clock.now() - Math.max(this.opened, this.heard) >= DEAF_MS; }
  /** Something was sent and the box did not take it. */
  get unanswered() { return [...this.waiting.values()].some((at) => this.clock.now() - at > ANSWER_MS); }

  /** The only way anything about the sound leaves the phone. @param {Partial<RigEq>} eq */
  set(eq) {
    for (const name of NAMES) if (eq[name] !== undefined) this.waiting.set(name, this.clock.now());
    this.transport.send(settingsToMidi(eq));
  }
  /** @param {Uint8Array} m */
  receive(m) {
    const p = parse(m);
    if (!p) return this.on.other?.(m);
    this.heard = this.clock.now();
    if (p.kind === 'band') return this.on.band(p.index, p.db);
    if (p.kind === 'hello') this.version = p.version;
    if (p.kind === 'status') {
      // bars and what they lead to belong together: half of the pair would count down to the wrong thing
      if (p.name === 'bars') { this.bars = p.value; return; }
      if (p.name === 'next') this.status.bars = this.bars;
      this.status[p.name] = p.value;
    }
    if (p.kind === 'setting') {
      Object.assign(this.eq, p.eq);
      for (const name of /** @type {(keyof RigEq)[]} */ (Object.keys(p.eq))) { this.known.add(name); this.waiting.delete(name); }
    }
    this.on.change();
  }
}
