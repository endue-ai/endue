// What keeps the studio current: one `docker events` stream reloads the lists an event touches (a
// burst is one reload) and feeds the activity; one `docker stats` stream, while something on screen
// shows resource use, keeps a minute or two of samples per container and of their sum. Both rest
// while nobody sees the page (the core would keep them past it, ADR 0070 and 0179). While no engine
// answers, `docker version` is asked again every few seconds, only while the page is seen.

import { notable, event as parseEvent, sample, touches } from "./parse-live.js";

/**
 * @typedef {import("./parse-live.js").Sample} Sample
 * @typedef {{ cpu: number[], mem: number[], netIn: number[], netOut: number[], latest: Sample }} History
 */

export const POINTS = 90;
const ACTIVITY = 120;
/** Disk use takes the engine seconds to count: a run of events counts it this often at most. */
export const DISK_MS = 10_000;

/**
 * @param {{ runner: ReturnType<typeof import("./run.js").createRunner>,
 *   store: import("./store.js").Store, engine: ReturnType<typeof import("./engine.js").createEngine>,
 *   visible?(): boolean }} deps
 */
export function createLive({ runner, store, engine, visible = () => true }) {
  /** @type {Map<string, History>} */
  const history = new Map();
  /** Sums over every container, one point per tick. */
  const total = { cpu: /** @type {number[]} */ ([]), mem: /** @type {number[]} */ ([]) };
  let statsWanted = false;
  let resting = false;
  /** When the engine wrote the last event heard, in ms. */
  let last = 0;
  let diskAt = -Infinity;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let diskTimer;
  /** @type {Set<string>} */
  const dirty = new Set();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let reloadTimer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let retryTimer;
  /** Samples of the tick being read; a tick ends when a container shows up twice. */
  /** @type {Map<string, Sample>} */
  let tick = new Map();

  const push = (/** @type {number[]} */ list, /** @type {number} */ value) => {
    list.push(value);
    if (list.length > POINTS) list.shift();
  };

  const endTick = () => {
    if (tick.size === 0) return;
    let cpu = 0;
    let mem = 0;
    for (const s of tick.values()) {
      cpu += s.cpu;
      mem += s.mem;
      const h = history.get(s.id) ?? { cpu: [], mem: [], netIn: [], netOut: [], latest: s };
      push(h.cpu, s.cpu);
      push(h.mem, s.mem);
      push(h.netIn, s.netIn);
      push(h.netOut, s.netOut);
      h.latest = s;
      history.set(s.id, h);
    }
    push(total.cpu, cpu);
    push(total.mem, mem);
    tick = new Map();
    statsChanged();
  };

  /** @type {Set<() => void>} */
  const statsListeners = new Set();
  const statsChanged = () => {
    for (const fn of statsListeners) fn();
  };

  const reloadSoon = () => {
    if (reloadTimer !== undefined) return;
    reloadTimer = setTimeout(() => {
      reloadTimer = undefined;
      const names = [...dirty];
      dirty.clear();
      for (const name of names) void engine.load(/** @type {any} */ (name)).catch(() => {});
      diskSoon();
    }, 250);
  };

  const diskSoon = () => {
    diskTimer ??= setTimeout(
      () => {
        diskTimer = undefined;
        diskAt = Date.now();
        void engine.load("disk").catch(() => {});
      },
      Math.max(0, diskAt + DISK_MS - Date.now()),
    );
  };

  const heard = (/** @type {string} */ line) => {
    const e = parseEvent(line);
    if (!e) return;
    for (const name of touches(e)) dirty.add(name);
    if (e.type === "container" && e.attributes["com.docker.compose.project"]) dirty.add("projects");
    if (dirty.size > 0) reloadSoon();
    last = Math.max(last, e.time);
    if (!notable(e)) return;
    // Taken up again, the stream starts with the last second it told.
    const told = store.state.activity.some(
      (a) => a.time === e.time && a.id === e.id && a.action === e.action,
    );
    if (told) return;
    const detail =
      e.action === "die" && e.attributes.exitCode !== undefined
        ? `exit ${e.attributes.exitCode}`
        : e.action === "health_status"
          ? (e.attributes.health_status ?? "")
          : "";
    const activity = [
      { kind: e.type, action: e.action, name: e.name, id: e.id, time: e.time, detail },
      ...store.state.activity,
    ].slice(0, ACTIVITY);
    store.set({ activity });
  };

  /**
   * A stream of the page's own that runs once at most; a stop also ends one that is starting.
   * @param {() => string[]} args @param {(line: string) => void} onLine
   * @param {() => void} onEnd It ended by itself.
   */
  const once = (args, onLine, onEnd) => {
    /** @type {import("./run.js").StreamHandle | null} */
    let handle = null;
    let on = false;
    /** Counts starts and stops, so a stream that was let go is not heard any more. */
    let turn = 0;
    return {
      async start() {
        if (on) return;
        on = true;
        const mine = ++turn;
        try {
          const started = await runner.stream(args(), {
            own: true,
            onLine: (stream, line) => {
              if (mine === turn && stream === "stdout") onLine(line);
            },
            onExit: () => {
              if (mine !== turn) return;
              on = false;
              handle = null;
              onEnd();
            },
          });
          if (mine !== turn) await started.stop();
          else if (on) handle = started;
        } catch {
          if (mine === turn) on = false;
        }
      },
      async stop() {
        turn += 1;
        on = false;
        const running = handle;
        handle = null;
        await running?.stop();
      },
    };
  };

  const events = once(
    () => {
      // The last hour replays first, so the activity starts with what happened before the studio
      // opened; after a rest, what happened meanwhile does.
      const since = Math.floor(last > 0 ? last / 1000 : Date.now() / 1000 - 3600);
      return ["events", "--since", String(since), "--format", "{{json .}}"];
    },
    heard,
    () => {
      // The engine went away: say so and wait for it.
      if (store.state.engine.status === "up") void reconnect();
    },
  );

  const stats = once(
    () => ["stats", "--no-trunc", "--format", "{{json .}}"],
    (line) => {
      // Each tick starts by clearing the screen; a container seen twice also ends it.
      if (line.includes("\u001b[2J")) endTick();
      const s = sample(line);
      if (!s) return;
      if (tick.has(s.id)) endTick();
      tick.set(s.id, s);
    },
    () => {
      endTick();
      if (statsWanted) retryTimer = setTimeout(() => void follow(), 3000);
    },
  );

  /** Stream what the studio follows, while the engine answers and somebody sees the page. */
  const follow = () => {
    if (resting || !visible() || store.state.engine.status !== "up") return;
    void events.start();
    if (statsWanted) void stats.start();
  };

  /** Ask for the engine again until it answers, a few seconds apart, only while the page is seen. */
  const reconnect = async () => {
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    retryTimer = undefined;
    if (!visible()) {
      retryTimer = setTimeout(() => void reconnect(), 5000);
      return;
    }
    const up = await engine.loadAll();
    if (up) follow();
    else retryTimer = setTimeout(() => void reconnect(), 8000);
  };

  return {
    history,
    total,
    /** Connect, read everything, then follow the events. */
    start: () => reconnect(),
    /** Read everything again now (Refresh). */
    refresh: () => reconnect(),
    /** Stream resource use while something on screen shows it. */
    wantStats(/** @type {boolean} */ want) {
      statsWanted = want;
      if (want) follow();
      else void stats.stop();
    },
    /** Nobody sees the page: end what it streams. */
    async rest() {
      resting = true;
      await Promise.all([events.stop(), stats.stop()]);
    },
    /** The page shows again: stream on, the events from the last one heard. */
    wake() {
      resting = false;
      follow();
      // An engine that started again meanwhile tells none of what it did before.
      if (store.state.engine.status === "up") void engine.load("containers").catch(() => {});
    },
    /** Hear every tick of resource use; returns the unsubscribe. */
    onStats(/** @type {() => void} */ fn) {
      statsListeners.add(fn);
      return () => statsListeners.delete(fn);
    },
    /** Let go of this engine. */
    stop() {
      void events.stop();
      void stats.stop();
      last = 0;
      if (retryTimer !== undefined) clearTimeout(retryTimer);
      if (diskTimer !== undefined) clearTimeout(diskTimer);
      diskTimer = undefined;
    },
  };
}
