import { calendarFormats, civilDay, historicalDates, sidereal } from "./calendars.js";
import { FIRST, jd, LAST } from "./clock.js";
import { facts } from "./observatory.js";
import { sky, solarTerms } from "./sky.js";
import { atomicTimes } from "./time-scales.js";

export function almanac(get, t, jump) {
  const names = {
    gregory: "calendar.gregory",
    dangi: "calendar.dangi",
    chinese: "calendar.chinese",
    "islamic-rgsa": "calendar.islamicRgsa",
    "islamic-tbla": "calendar.islamicTbla",
  };
  let formats = [],
    locale,
    zone,
    dates,
    seconds,
    lastDay,
    lastYear,
    lastSecond;
  function reset(language, timeZone) {
    locale = language;
    zone = timeZone;
    formats = calendarFormats(locale, zone);
    dates = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    seconds = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      dateStyle: "medium",
      timeStyle: "medium",
      hourCycle: "h23",
    });
    lastDay = null;
    lastYear = null;
    lastSecond = null;
    get("calendar-zone").textContent = t("calendarZone", { zone });
    get("term-zone").textContent = t("termZone", { zone });
  }
  function calendars(ms) {
    const second = Math.floor(ms / 1000);
    if (second === lastSecond) return;
    lastSecond = second;
    const day = civilDay(ms, zone);
    if (day !== lastDay) {
      const history = historicalDates(day);
      facts(get("calendar-dates"), [
        ...formats.map(({ id, label, format }) => [
          Object.hasOwn(names, id) ? t(names[id]) : label,
          format.format(ms),
        ]),
        [t("julianCalendar"), history.julian],
        [t("isoWeek"), history.week],
        [t("longCount"), history.longCount],
      ]);
      lastDay = day;
    }
    const { phase, phaseIndex, light } = sky(ms);
    const rx = Math.max(0.001, Math.abs(Math.cos((phase * Math.PI) / 180)) * 20);
    const outer = phase <= 180 ? 1 : 0,
      inner = phase > 90 && phase < 270 ? outer : 1 - outer;
    get("phase-lit").setAttribute(
      "d",
      `M0 -20 A20 20 0 0 ${outer} 0 20 A${rx} 20 0 0 ${inner} 0 -20 Z`,
    );
    get("phase-name").textContent = t(`phase.step${phaseIndex}`);
    get("phase-light").textContent = t("illumination", { n: Math.round(light * 100) });
    const julian = jd(ms),
      atomic = atomicTimes(Math.floor(ms));
    const unavailable = t("noLeaps");
    facts(get("clocks"), [
      [zone, seconds.format(ms)],
      ["UTC", new Date(ms).toISOString().slice(0, 19).replace("T", " ")],
      [t("gmst"), sidereal(ms)],
      ["JD (UTC)", julian.toFixed(5)],
      ["MJD (UTC)", (julian - 2400000.5).toFixed(5)],
      [t("unix"), String(second)],
      ["TAI", atomic?.tai ?? unavailable],
      ["TT", atomic?.tt ?? unavailable],
      ["GPS", atomic?.gps ?? (ms < Date.UTC(1980, 0, 6) ? t("beforeGps") : unavailable)],
    ]);
  }
  function terms(ms) {
    const year = new Date(civilDay(ms, zone)).getUTCFullYear();
    const { solar } = sky(ms);
    const index = Math.floor(solar / 15);
    get("longitude").textContent = `${solar.toFixed(2)}°`;
    get("term-title").textContent = t("termNow", { term: t(`term.step${index}`) });
    const list = get("term-list");
    if (year !== lastYear) {
      list.replaceChildren(
        ...solarTerms(year).map(({ index, time }) => {
          const btn = document.createElement("button");
          btn.className = "desk-row";
          btn.disabled = time < FIRST || time > LAST;
          btn.dataset.term = String(index);
          const label = document.createElement("span");
          label.textContent = t(`term.step${index}`);
          const date = document.createElement("time");
          date.dateTime = new Date(time).toISOString();
          date.textContent = dates.format(time);
          btn.append(label, date);
          btn.addEventListener("click", () => jump(time));
          return btn;
        }),
      );
      lastYear = year;
    }
    for (const el of list.children)
      el.setAttribute(
        "aria-current",
        String(Number(el.dataset.term) === index && Date.parse(el.lastChild.dateTime) <= ms),
      );
  }
  return { reset, calendars, terms };
}
