// What Usage says, in the desk's language: numbers, times on a 24-hour clock in the computer's own
// time, lengths of time, the limit windows' names and each gauge's sentences. The page, the strip
// and the agents' commands read them here.

/** @typedef {import("./pace.js").Gauge} Gauge */
/** @typedef {{ t(id: string, params?: Record<string, string | number>): string, language(): string }} Messages */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const WEEK_MINUTES = 7 * 24 * 60;
/** In its last five minutes a countdown says seconds too. */
export const LAST_MS = 5 * MINUTE;

/** @param {Messages} messages */
export function createWords({ t, language }) {
  /** @type {Map<string, Intl.NumberFormat | Intl.DateTimeFormat>} */
  const formats = new Map();
  /** @template {Intl.NumberFormat | Intl.DateTimeFormat} F @param {string} key @param {() => F} make @returns {F} */
  const format = (key, make) => {
    const id = `${language()} ${key}`;
    const found = /** @type {F | undefined} */ (formats.get(id)) ?? make();
    formats.set(id, found);
    return found;
  };

  /** A plain number, with at most one decimal. @param {number} value */
  const number = (value) =>
    format("number", () => new Intl.NumberFormat(language(), { maximumFractionDigits: 1 })).format(
      value,
    );

  /** A number of tokens, short: 12K, 3.4M. @param {number} value */
  const tokens = (value) =>
    format(
      "compact",
      () => new Intl.NumberFormat(language(), { notation: "compact", maximumFractionDigits: 1 }),
    ).format(value);

  /** A percent: 72%, 23.5%. @param {number} value from 0 to 100 */
  const percent = (value) =>
    format(
      "percent",
      () => new Intl.NumberFormat(language(), { style: "percent", maximumFractionDigits: 1 }),
    ).format(value / 100);

  /** A time of day in the computer's own time, on a 24-hour clock. @param {number} at */
  const time = (at) =>
    format(
      "time",
      () =>
        new Intl.DateTimeFormat(language(), {
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }),
    ).format(at);

  /** A day: Nov 4. @param {number | Date} at */
  const day = (at) =>
    format(
      "day",
      () => new Intl.DateTimeFormat(language(), { month: "short", day: "numeric" }),
    ).format(at);

  /** An hour of the day as a chart's axis says it: 6, 6시. @param {number} at */
  const hour = (at) =>
    format(
      "hour",
      () => new Intl.DateTimeFormat(language(), { hour: "numeric", hourCycle: "h23" }),
    ).format(at);

  /** @param {number} value @param {"day" | "hour" | "minute" | "second"} unit @param {"long" | "narrow"} display */
  const unit = (value, unit, display) =>
    format(
      `${unit} ${display}`,
      () => new Intl.NumberFormat(language(), { style: "unit", unit, unitDisplay: display }),
    ).format(value);

  /**
   * A length of time in hours and minutes, rounded up to a minute: "1 hour 10 minutes", or "1h 10m"
   * when `short`; in its last five minutes a short one says seconds: "4m 30s". From a day on, in
   * days and whole hours: "3 days 12 hours", "3d 12h", so a weekly window reads at a glance.
   * @param {number} ms
   * @param {boolean} [short]
   */
  function length(ms, short = false) {
    const display = short ? "narrow" : "long";
    if (short && ms < LAST_MS) {
      const seconds = Math.ceil(Math.max(0, ms) / 1000);
      const [m, s] = [Math.floor(seconds / 60), seconds % 60];
      if (m === 0) return unit(s, "second", display);
      return t("length.two", {
        first: unit(m, "minute", display),
        second: unit(s, "second", display),
      });
    }
    const minutes = Math.ceil(Math.max(0, ms) / MINUTE);
    const [h, m] = [Math.floor(minutes / 60), minutes % 60];
    if (h >= 24) {
      const [d, rest] = [Math.floor(h / 24), h % 24];
      if (rest === 0) return unit(d, "day", display);
      return t("length.two", {
        first: unit(d, "day", display),
        second: unit(rest, "hour", display),
      });
    }
    if (h === 0) return unit(m, "minute", display);
    if (m === 0) return unit(h, "hour", display);
    return t("length.two", { first: unit(h, "hour", display), second: unit(m, "minute", display) });
  }

  /** A window's length as its name: "Weekly limit", "5-hour limit". @param {number | undefined} minutes */
  function lengthName(minutes) {
    if (minutes === undefined) return t("window.any");
    if (minutes === WEEK_MINUTES) return t("window.week");
    if (minutes % 1440 === 0) return t("window.days", { count: minutes / 1440 });
    if (minutes % 60 === 0) return t("window.hours", { count: minutes / 60 });
    return t("window.minutes", { count: minutes });
  }

  /**
   * A limit window's name in the desk's language. The core gives a window its program left unnamed
   * an English name from its length (`named` in desk-core's limits/read.rs: "5-hour limit", "Weekly
   * limit", "Spend limit"); that name is said here in the desk's language, inside a name the program
   * gave too ("Spark (Weekly limit)"). The program's own wording stays as it wrote it.
   * @param {{ label: string, minutes?: number }} window
   */
  function windowName({ label, minutes }) {
    const english = englishName(minutes);
    if (label === english) return lengthName(minutes);
    if (label === "Spend limit") return t("window.spend");
    const tail = ` (${english})`;
    if (label.endsWith(tail) && label.length > tail.length)
      return t("window.named", { name: label.slice(0, -tail.length), window: lengthName(minutes) });
    return label;
  }

  /** The forecast's sentence. @param {Gauge} gauge */
  function forecast(gauge) {
    const ahead = gauge.forecast;
    if (!ahead) return "";
    if (ahead.state === "unknown") return t("forecast.unknown");
    if (ahead.state === "lasts") return t("forecast.lasts");
    const before = (gauge.reset ?? ahead.at) - ahead.at;
    return t("forecast.reached", { time: time(ahead.at), before: length(before) });
  }

  /** The forecast as a part of the gauge's sentence. @param {Gauge} gauge */
  function forecastPart(gauge) {
    const ahead = gauge.forecast;
    if (!ahead) return "";
    return ahead.state === "reached"
      ? t("forecastPart.reached", { time: time(ahead.at) })
      : t(`forecastPart.${ahead.state}`);
  }

  /** What a gauge is, read out as one sentence. @param {Gauge} gauge */
  function sentence(gauge) {
    if (gauge.percent === undefined) return t("stale.reset");
    const used = t("gauge.used", { percent: number(gauge.percent) });
    if (gauge.left === undefined) return used;
    return t("gauge.sentence", {
      used,
      left: length(gauge.left),
      forecast: forecastPart(gauge),
    });
  }

  /** Where a gauge's numbers come from, and when. @param {Gauge} gauge */
  const source = (gauge) => t(`source.${gauge.source}`, { time: time(gauge.asOf) });

  /** Why a window is drawn hollow. @param {Gauge} gauge */
  const stale = (gauge) =>
    gauge.stale === "reset" ? t("stale.reset") : t("stale.aged", { time: time(gauge.asOf) });

  /** A burn rate: "8.1% an hour". @param {number} rate */
  const burn = (rate) => t("burn", { rate: percent(rate) });

  /** A day of the week: Thursday. @param {number} at */
  const weekday = (at) =>
    format("weekday", () => new Intl.DateTimeFormat(language(), { weekday: "long" })).format(at);

  /** When, from `now`: a time today, else the weekday and the time. @param {number} at @param {number} now */
  const when = (at, now) =>
    new Date(at).toDateString() === new Date(now).toDateString()
      ? time(at)
      : format(
          "when",
          () =>
            new Intl.DateTimeFormat(language(), {
              weekday: "short",
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }),
        ).format(at);

  /** A program's name and its letters. @param {string} agent */
  const program = (agent) => t(`program.${agent}`);
  const mark = (/** @type {string} */ agent) => t(`mark.${agent}`);

  return {
    ...{
      t,
      language,
      number,
      tokens,
      percent,
      time,
      day,
      hour,
      weekday,
      when,
      length,
      forecast,
      sentence,
    },
    ...{ source, stale, burn, program, mark, window: windowName },
  };
}

/**
 * The English name the core gives a window of `minutes` its program left unnamed, as desk-core's
 * limits/read.rs `named` writes it.
 * @param {number | undefined} minutes
 */
export function englishName(minutes) {
  if (minutes === undefined) return "Limit";
  if (minutes === 300) return "5-hour limit";
  if (minutes === WEEK_MINUTES) return "Weekly limit";
  if (minutes % 1440 === 0) return `${minutes / 1440}-day limit`;
  if (minutes % 60 === 0) return `${minutes / 60}-hour limit`;
  return `${minutes}-minute limit`;
}

/** @typedef {ReturnType<typeof createWords>} Words */

export { HOUR, MINUTE };
