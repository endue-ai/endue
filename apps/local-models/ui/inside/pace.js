// The pace of an answer, as Inside shows it: one pulse climbs the stack for each generated token,
// taking the token's own time to climb; above 30 tokens a second the pulses would blur, so they
// merge into a steady flow whose brightness follows the speed. Tokens come one at a time from an
// answer this window streams, or as a count over a sample's time from the server's own counter
// (LM-01's readings), spread over that time. Time is the injected clock's (ADR 0013).

/** Above this many tokens a second the pulses merge into a flow. */
export const FLOW_ABOVE = 30;
/** The speed the flow is at its brightest. */
const BRIGHTEST = 120;
/** Gaps the speed is the mean of. */
const GAPS = 8;
/** A pulse's longest climb, and the climb of a token whose pace is not known. */
const LONGEST_MS = 1000;
const FIRST_MS = 400;
/** After this long without a token the answer is over: the flow stops. */
const QUIET_MS = 1500;

/**
 * @typedef {{ at: number, ms: number }} Pulse A pulse that started at `at` and climbs for `ms`.
 * @typedef {{ now(): number }} Clock
 */

/**
 * @param {{ clock: Clock, reduced?: () => boolean, onPulse?: (pulse: Pulse) => void }} deps
 *   `onPulse` hears each pulse as it starts.
 */
export function createPace({ clock, reduced = () => false, onPulse }) {
  /** @type {number[]} */
  let gaps = [];
  /** @type {number | undefined} */
  let last;
  /** @type {Pulse[]} */
  let pulses = [];
  /** Pulses of a counted batch, due later. @type {Pulse[]} */
  let due = [];
  let started = 0;
  let total = 0;

  const speed = () => (gaps.length ? 1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0);
  const quiet = () => last === undefined || clock.now() - last > QUIET_MS;
  const flowing = () => !quiet() && speed() > FLOW_ABOVE;

  /** @param {number} at @param {number} ms */
  function start(at, ms) {
    if (reduced()) return;
    const pulse = { at, ms: Math.min(LONGEST_MS, ms) };
    pulses.push(pulse);
    started += 1;
    onPulse?.(pulse);
  }

  /** Start the pulses that are due, and forget the ones that reached the top. */
  function tick() {
    const now = clock.now();
    for (const p of due.filter((d) => d.at <= now)) if (!flowing()) start(p.at, p.ms);
    due = due.filter((d) => d.at > now);
    pulses = pulses.filter((p) => now - p.at < p.ms);
  }

  return {
    /** A token of an answer this window streams, now. */
    token() {
      const now = clock.now();
      if (last !== undefined && now - last <= QUIET_MS) gaps = [...gaps, now - last].slice(-GAPS);
      else gaps = [];
      last = now;
      total += 1;
      if (!flowing()) start(now, gaps.length ? gaps[gaps.length - 1] : FIRST_MS);
    },
    /**
     * `count` tokens a server counted over the `ms` before now: as many pulses, one each `ms / count`
     * from now, or the flow when that is faster than it shows.
     * @param {number} count @param {number} ms
     */
    counted(count, ms) {
      if (!(count > 0) || !(ms > 0)) return;
      const now = clock.now();
      const gap = ms / count;
      gaps = Array.from({ length: Math.min(GAPS, count) }, () => gap);
      last = now;
      total += count;
      due = [];
      if (!flowing()) for (let i = 0; i < count; i++) due.push({ at: now + i * gap, ms: gap });
      tick();
    },
    /** The answer ended. */
    end() {
      last = undefined;
      gaps = [];
      due = [];
    },
    tick,
    /** The pulses climbing now, each with how far up it is, 0 to 1. */
    climbing() {
      tick();
      const now = clock.now();
      return pulses.map((p) => Math.min(1, (now - p.at) / p.ms));
    },
    /** The flow's brightness, 0 when there is none. */
    flow() {
      if (reduced() || !flowing()) return 0;
      return Math.min(1, 0.3 + (0.7 * (speed() - FLOW_ABOVE)) / (BRIGHTEST - FLOW_ABOVE));
    },
    /** Whether a frame would show anything move. */
    moving() {
      tick();
      return !reduced() && (pulses.length > 0 || due.length > 0 || flowing());
    },
    speed,
    /** How many pulses have started, and how many tokens were seen. */
    get started() {
      return started;
    },
    get tokens() {
      return total;
    },
  };
}

/** @typedef {ReturnType<typeof createPace>} Pace */
