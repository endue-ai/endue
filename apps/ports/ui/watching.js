// The watches at work: the list from the settings, what each sample changed for them, the one notice
// it gives, and the pace out of sight. Ports watches only while its page is loaded; the store keeps
// when a watch last looked, so the next load says since when nothing was watched.
import { createNews } from "./news.js";
import { createNotices } from "./notices.js";
import { createWatches } from "./watches.js";

/** The seconds between two samples out of sight, unless `endue.ports.watch-interval` says otherwise. */
const AWAY = 15;
/** How often the store is told that a watch looked. */
const NOTE_MS = 60_000;

/**
 * @param {{
 *   ctx: any,
 *   clock: import("./sampler.js").Clock,
 *   platform: string | undefined,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   narrow: (filters: import("./model.js").Filters) => void,
 *   show: () => void,
 *   log: (level: string, message: string, fields?: object) => void,
 *   tell: () => void,
 *   plan: () => void,
 * }} deps `plan` times the next sample again
 */
export function createWatching({ ctx, clock, platform, say, narrow, show, log, tell, plan }) {
  const changed = () => {
    plan();
    tell();
  };
  const watches = createWatches({ settings: ctx.settings, tell: changed, log });
  const news = createNews({ platform });
  const notices = createNotices({
    call: (method, params) => ctx.bridge.call(method, params),
    say,
    narrow,
    show,
    log,
  });
  let seconds = AWAY;
  let noted = Number.NEGATIVE_INFINITY;
  /** When nothing was watched, from the last look before this load to the load. @type {{ from: number, to: number } | null} */
  let gap = null;

  const kept = () => /** @type {{ watched?: number }} */ (ctx.state.get() ?? {});

  /** @param {unknown} value */
  function setPace(value) {
    const fits = Number.isInteger(value) && Number(value) >= 5 && Number(value) <= 300;
    seconds = fits ? Number(value) : AWAY;
    changed();
  }

  return {
    watches,
    notices,
    /** The pace out of sight, in milliseconds. */
    away: () => seconds * 1000,
    seconds: () => seconds,
    gap: () => gap,
    start() {
      const watched = kept().watched;
      const read = (/** @type {string} */ key) => Promise.resolve(ctx.settings.get(key));
      void read("watches").then(
        (value) => {
          watches.load(value);
          if (watches.on() && typeof watched === "number") gap = { from: watched, to: clock.now() };
          tell();
        },
        () => {},
      );
      void read("watch-interval").then(setPace, () => {});
    },
    /** A setting changed elsewhere. @param {string} key @param {unknown} value */
    setting(key, value) {
      if (key === "watches") watches.load(value);
      if (key === "watch-interval") setPace(value);
    },
    /** A sample came: tell what changed for the watches that are on. @param {import("./look.js").Sample} sample @param {import("./model.js").Row[]} rows */
    hear(sample, rows) {
      const now = clock.now();
      void notices.tell(news.of(watches.list(), rows, sample.answer.processes, now), now);
      if (!watches.on() || now - noted < NOTE_MS) return;
      noted = now;
      ctx.state.set({ ...kept(), watched: now });
    },
  };
}
