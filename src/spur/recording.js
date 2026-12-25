/**
 * One recording as the phone sees it: asks the FM-1 to begin and to end, takes the event track, answers. No page, no storage, no
 * timer: the caller hands in the MIDI, the time and what to do with the bytes; `tick` a few times a second.
 */
import { DONE, Inbox, RECORD, Span, STOP, TAG, command } from './wire.js';

/**
 * asking: REC tapped, the FM-1 has not said yes; running; stopping: STOP tapped, the end is still on its way; over: nothing more
 * comes. `why`: 'refused' with `said`, 'end' (the whole track is there), 'lost' (the box's memory ran over: it is whole up to there),
 * 'left' (given up without the end).
 * @typedef {'asking' | 'running' | 'stopping' | 'over'} Phase
 */
export class Recording {
  /** @param {{ send: (m: Uint8Array) => void, bytes: (b: Uint8Array) => void }} on @param {number} now ms */
  constructor(on, now) {
    this.on = on;
    this.inbox = new Inbox();
    this.span = new Span();
    /** @type {Phase} */ this.phase = 'asking';
    /** @type {'refused' | 'end' | 'lost' | 'left' | ''} */ this.why = '';
    /** the box's last word */ this.said = 'off';
    this.askedAt = -Infinity;
    this.startedAt = now;
    /** when the last new piece of the track came */ this.heardAt = now;
    /** the track has begun: its first record is here */ this.started = false;
    this.now = now;
  }
  /** nothing new for this long although the box sends at least a mark a second */
  get silent() { return this.phase !== 'over' && this.now - this.heardAt > 3000; }
  get gap() { return this.inbox.ahead.size > 0 || this.silent; }

  stop() {
    if (this.phase === 'asking') return this.finish('left');
    if (this.phase === 'running') { this.phase = 'stopping'; this.askedAt = -Infinity; }
    this.tick(this.now);
  }
  /** @param {typeof Recording.prototype.why} why */
  finish(why) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.why = why;
    this.on.send(command(DONE));
  }
  /** @param {Uint8Array} m @param {number} now @returns {boolean} whether it was for the recording */
  take(m, now) {
    this.now = now;
    const got = this.inbox.take(m);
    if (!got) return false;
    if (this.phase === 'over') return true;
    if (got.state) {
      if (got.state === 'lost' && this.said !== 'lost') this.heardAt = now; // what the box still holds comes first
      this.said = got.state;
      if (this.phase === 'asking') {
        if (got.state === 'recording') this.phase = 'running';
        else if (got.state === 'playing' || got.state === 'edited' || got.state === 'saved') this.finish('refused');
      }
    }
    for (const b of got.bytes ?? []) {
      if (!this.started) {
        // what is left over from a recording before this one is not taken for the beginning of this one
        if (b[0] !== TAG.START) { this.inbox = new Inbox(); break; }
        this.started = true;
      }
      if (this.phase === 'asking') this.phase = 'running'; // its word was lost, its track was not
      this.heardAt = now;
      this.span.feed(b);
      this.on.bytes(b);
    }
    if (!this.started) this.inbox.ahead.clear();
    if (this.span.ended) this.finish('end');
    // answered as it comes, not by a timer: a phone with its screen off runs timers rarely, but it still hears the radio
    else if (got.bytes) for (const a of this.inbox.answer(now)) this.on.send(a);
    return true;
  }
  /** @param {number} now */
  tick(now) {
    this.now = now;
    if (this.phase === 'over') return;
    if (now - this.askedAt >= 1000) {
      // a tap can be lost on the way: said again until it shows. A second RECORD changes nothing on the box.
      if (this.phase === 'asking') { this.on.send(command(RECORD)); this.askedAt = now; }
      if (this.phase === 'stopping') { this.on.send(command(STOP)); this.askedAt = now; }
    }
    // the box keeps what it could not get rid of; once that stops coming there is nothing more
    if (this.said === 'lost' && now - this.heardAt > 4000) return this.finish('lost');
    if (this.phase !== 'asking') for (const m of this.inbox.answer(now)) this.on.send(m);
  }
}
